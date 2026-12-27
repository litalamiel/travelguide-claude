// How a creator gets paid. Stripe asks for their details on its own pages; we only keep the account's id.
//   GET  /api/payouts                     -> {on, live, direct, ready, started}
//   POST /api/payouts {country: "FR"}     -> {url}: Stripe's sign-up, or the rest of it
//   POST /api/payouts {dashboard: true}   -> {url}: their bank details and payouts at Stripe
import { authUser, db, readBody } from './_lib/db.js';
import { allow } from './_lib/limit.js';
import { live, site, stripe, stripeOn } from './_lib/stripe.js';

// Where a US account may pay creators: docs.stripe.com/connect/connect-cross-border-payouts
const COUNTRIES = 'AT AU BE BG CA CH CY CZ DE DK EE ES FI FR GB GR HR HU IE IT LI LT LU LV MT NL NO PL PT RO SE SG SI SK US'.split(' ');
const TRANSFERS = 'stripe_transfers';
const isReady = (a) => a.configuration?.recipient?.capabilities?.stripe_balance?.[TRANSFERS]?.status === 'active';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!stripeOn) return res.status(200).json({ on: false });
  try {
    const user = await authUser(req.headers.authorization);
    if (!user) return res.status(401).json({ error: 'Log in first.' });
    let p = (await db.rpc('get_payout', { p_user: user.id, p_live: live })) ?? {};

    if (req.method === 'GET') {
      // Asked from Stripe each time, so a problem with the account shows here and stops sales.
      if (p.account && !p.direct) {
        const a = await stripe.v2.core.accounts.retrieve(p.account, { include: ['configuration.recipient'] });
        if (isReady(a) !== p.ready) p = await db.rpc('set_payout', { p_user: user.id, p_live: live, p_account: p.account, p_ready: isReady(a) });
      }
      return res.status(200).json({ on: true, live, direct: !!p.direct, ready: !!(p.ready || p.direct), started: !!p.account });
    }
    if (req.method !== 'POST') return res.status(405).json({ error: 'GET or POST only' });
    if (p.direct) return res.status(200).json({ url: `https://dashboard.stripe.com/${live ? '' : 'test/'}settings/payouts` });

    const body = await readBody(req);
    if (body.dashboard) {
      if (!p.account) return res.status(409).json({ error: 'Set up payments first.' });
      return res.status(200).json({ url: (await stripe.accounts.createLoginLink(p.account)).url });
    }
    if (!(await allow(req, res, 'payouts', { each: 30, all: 2000 }))) return;
    if (!p.account) {
      const country = String(body.country || '').toUpperCase();
      if (!COUNTRIES.includes(country)) return res.status(400).json({ error: 'Stripe can’t pay out to this country yet.' });
      if (!user.email) return res.status(400).json({ error: 'Your login has no email address, and Stripe needs one.' });
      const a = await stripe.v2.core.accounts.create({
        contact_email: user.email,
        dashboard: 'express',
        defaults: { responsibilities: { fees_collector: 'application', losses_collector: 'application' } },
        identity: { country: country.toLowerCase() },
        configuration: { recipient: { capabilities: { stripe_balance: { [TRANSFERS]: { requested: true } } } } },
        metadata: { user: user.id },
      }, { idempotencyKey: `payout-${live}-${user.id}-${country}` });
      p = await db.rpc('set_payout', { p_user: user.id, p_live: live, p_account: a.id, p_ready: false });
    }
    const back = `${site(req)}/?payouts=1`;
    const link = await stripe.v2.core.accountLinks.create({
      account: p.account,
      use_case: { type: 'account_onboarding', account_onboarding: { collection_options: { fields: 'eventually_due' }, refresh_url: back, return_url: back } },
    });
    return res.status(200).json({ url: link.url });
  } catch (e) {
    console.error('payouts', e);
    // Stripe says this until Travel Maps itself has finished signing up for Connect. Trying again wouldn't help the creator.
    if (/signed up for Connect|platform.profile|responsibilities/i.test(e?.message || '')) return res.status(503).json({ error: 'Getting paid isn’t open to creators yet.' });
    return res.status(502).json({ error: 'Stripe didn’t open. Try again in a moment.' });
  }
}
