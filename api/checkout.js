// POST /api/checkout {map: <listing id>}  -> {url}: Stripe's payment page for this map
// POST /api/checkout {session: <id>}      -> {map} once paid, or {waiting: true}: asked when the buyer comes back
// Both need the person's own login token. The price comes from the database, never from the app.
import { authUser, db, readBody } from './_lib/db.js';
import { allow } from './_lib/limit.js';
import { FEE_PERCENT, live, settle, site, stripe, stripeOn } from './_lib/stripe.js';

const ABOUT = 'Travel Maps are interactive maps of places picked by travelers who have been there. You get the map in your account right after you pay.';
/** What Stripe's page says about the map: the creator's own short text, then what a Travel Map is. */
const describe = (text) => {
  const own = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 300);
  return own ? `${/[.!?…]$/.test(own) ? own : `${own}.`} ${ABOUT}` : ABOUT;
};
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  if (!stripeOn) return res.status(404).json({ error: 'Buying isn’t open yet.' });
  try {
    const user = await authUser(req.headers.authorization);
    if (!user) return res.status(401).json({ error: 'Log in first.' });
    const body = await readBody(req);

    if (body.session) {
      if (!/^cs_\w{5,200}$/.test(body.session)) return res.status(400).json({ error: 'This link isn’t complete.' });
      const s = await stripe.checkout.sessions.retrieve(body.session);
      if (s.metadata?.buyer !== user.id) return res.status(403).json({ error: 'This payment was made with another account. Log in with that one.' });
      const map = await settle(s);
      return res.status(200).json(map ? { map } : { waiting: true });
    }

    const id = String(body.map || '').toLowerCase();
    if (!UUID.test(id)) return res.status(400).json({ error: 'This link isn’t complete.' });
    if (!(await allow(req, res, 'checkout', { each: 60, all: 20000 }))) return;
    const info = await db.rpc('checkout_info', { p_listing: id, p_buyer: user.id, p_live: live });
    if (!info) return res.status(404).json({ error: 'This map isn’t in the store any more.' });
    if (info.has) return res.status(200).json({ has: true });
    if (!info.agreed) return res.status(403).json({ error: 'Agree to the terms first.', terms: true });
    // Pretend money must not open real maps for visitors.
    if (!live && !(await db.rpc('get_payout', { p_user: user.id, p_live: false }))?.direct) return res.status(403).json({ error: 'Buying isn’t open yet.' });
    if (!info.ready || !(info.amount > 0)) return res.status(409).json({ error: 'Buying isn’t open yet.' });

    // Payment pages left open in other tabs are closed, so nobody pays twice.
    for (const s of info.open) {
      const old = await stripe.checkout.sessions.expire(s).catch(() => stripe.checkout.sessions.retrieve(s));
      if (old.payment_status === 'paid' && (await settle(old))) return res.status(200).json({ has: true });
    }

    const fee = info.direct ? 0 : Math.round((info.amount * FEE_PERCENT) / 100);
    const home = site(req);
    const session = await stripe.checkout.sessions.create({
      mode: 'payment',
      line_items: [{ quantity: 1, price_data: { currency: info.currency, unit_amount: info.amount, product_data: { name: info.title.trim().slice(0, 200) || 'Travel map', description: describe(info.description) } } }],
      custom_text: { submit: { message: 'All purchases are final.' } },
      ...(user.email ? { customer_email: user.email } : {}),
      client_reference_id: user.id,
      metadata: { buyer: user.id, map: id },
      payment_intent_data: {
        metadata: { buyer: user.id, map: id },
        ...(info.direct ? {} : { application_fee_amount: fee, transfer_data: { destination: info.account } }),
      },
      success_url: `${home}/?paid={CHECKOUT_SESSION_ID}`,
      cancel_url: `${home}/map/${id}`,
    });
    // Written down before anyone can pay, so a payment always has a buyer and a map.
    await db.rpc('open_order', { p_session: session.id, p_listing: id, p_buyer: user.id, p_amount: info.amount, p_fee: fee, p_currency: info.currency, p_live: live });
    return res.status(200).json({ url: session.url });
  } catch (e) {
    console.error('checkout', e);
    return res.status(502).json({ error: 'The payment page didn’t open. Try again in a moment.' });
  }
}
