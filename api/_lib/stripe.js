// Stripe, for buying maps and paying creators. Off until STRIPE_SECRET_KEY is in Vercel.
// A key that starts with sk_test_ or rk_test_ takes pretend payments only, and only the site's owner can use it on the live site.
import Stripe from 'stripe';
import { db } from './db.js';

const KEY = (process.env.STRIPE_SECRET_KEY || '').trim();
export const live = /^(sk|rk)_live_/.test(KEY);
/** What Travel Maps keeps of each sale. Stripe's card fees are paid out of it. */
export const FEE_PERCENT = 10;
export const stripeOn = Boolean(KEY && db.enabled);
// STRIPE_API_BASE is only for tests against a stand-in.
const base = process.env.STRIPE_API_BASE ? new URL(process.env.STRIPE_API_BASE) : undefined;
export const stripe = KEY ? new Stripe(KEY, base ? { host: base.hostname, port: base.port, protocol: base.protocol.replace(':', '') } : {}) : undefined;

const SITES = ['https://mytravelmaps.app', 'https://travelguide-claude.vercel.app'];
/** Where Stripe sends people back to: the address they came from, if it's ours. */
export const site = (req) => {
  const o = req.headers.origin;
  if (SITES.includes(o)) return o;
  return !process.env.VERCEL && /^http:\/\/localhost:\d+$/.test(o || '') ? o : SITES[0];
};

/** Gives the buyer the map if this payment went through. Safe to call again for the same one. */
export async function settle(session) {
  if (session.payment_status !== 'paid') return undefined;
  const payment = typeof session.payment_intent === 'string' ? session.payment_intent : session.payment_intent?.id;
  return (await db.rpc('pay_order', { p_session: session.id, p_payment: payment ?? null })) ?? undefined;
}
