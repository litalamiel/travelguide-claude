// Stripe tells us here about payments and refunds, even when the buyer closed the page.
// Only messages signed with STRIPE_WEBHOOK_SECRET are believed. An error answer makes Stripe send the message again.
// Events to turn on: checkout.session.completed, checkout.session.async_payment_succeeded, charge.refunded, charge.dispute.closed
import { db } from './_lib/db.js';
import { live, settle, stripe, stripeOn } from './_lib/stripe.js';

const idOf = (x) => (typeof x === 'string' ? x : x?.id);

export async function POST(request) {
  const secret = (process.env.STRIPE_WEBHOOK_SECRET || '').trim();
  if (!stripeOn || !secret) return Response.json({ error: 'off' }, { status: 503 });
  let event;
  // The signature covers the exact text, so it's read before anything parses it.
  try { event = await stripe.webhooks.constructEventAsync(await request.text(), request.headers.get('stripe-signature') || '', secret); } catch { return Response.json({ error: 'signature' }, { status: 400 }); }
  if (event.livemode !== live) return Response.json({ ignored: true });
  const o = event.data.object;
  try {
    if (event.type === 'checkout.session.completed' || event.type === 'checkout.session.async_payment_succeeded') await settle(o);
    // Part of the money back keeps the map open; all of it closes the map.
    else if ((event.type === 'charge.refunded' && o.refunded) || (event.type === 'charge.dispute.closed' && o.status === 'lost')) {
      const payment = idOf(o.payment_intent);
      if (payment) await db.rpc('refund_order', { p_payment: payment });
    }
    return Response.json({ ok: true });
  } catch (e) {
    console.error('webhook', event.type, e);
    return Response.json({ error: 'try again' }, { status: 500 });
  }
}
