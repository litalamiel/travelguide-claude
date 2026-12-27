// What anyone may see without logging in.
//   GET /api/public?store=<handle>   -> the creator's profile and every map in their store
//   GET /api/public?map=<listing id> -> one map's page: open places in full, locked places only as rough spots
// Locked names, notes, photos and exact spots are never sent. See publish_map in supabase/accounts.sql.
// Vercel keeps each answer for a minute, so a busy page doesn't reach the database for every visitor.
import { db, dbUrl } from './_lib/db.js';
import { live, stripeOn } from './_lib/stripe.js';

const HANDLE = /^[a-z0-9-]{2,30}$/;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

/** Turns "media:…" into the address of the public copy. */
export const withUrls = (v) => JSON.parse(JSON.stringify(v).replace(/"media:([\w/.-]+)"/g, (_, f) => JSON.stringify(`${dbUrl}/storage/v1/object/public/public-media/${f}`)));

export default async function handler(req, res) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'GET only' });
  if (!db.enabled) return res.status(404).json({ error: 'Stores aren’t open yet.' });
  const q = new URL(req.url, 'http://x').searchParams;
  const store = (q.get('store') || '').toLowerCase(), map = (q.get('map') || '').toLowerCase();
  if (!HANDLE.test(store) && !UUID.test(map)) return res.status(400).json({ error: 'This link isn’t complete.' });
  try {
    const out = store ? await db.rpc('public_store', { p_handle: store }) : await db.rpc('public_map', { p_listing: map });
    res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=60, stale-while-revalidate=600');
    if (!out) return res.status(404).json({ error: store ? 'There’s no store at this address.' : 'This map isn’t in the store any more.' });
    // Whether the Buy button works: the creator can be paid, and it's real money.
    if (map && !store) out.canBuy = out.price <= 0 || (stripeOn && live && (await db.rpc('can_sell', { p_listing: map, p_live: true })));
    if (out.avatar) out.avatar = `media:${out.avatar}`;
    if (out.store?.avatar) out.store.avatar = `media:${out.store.avatar}`;
    return res.status(200).json(withUrls(out));
  } catch (e) {
    console.error(e);
    res.setHeader('Cache-Control', 'no-store');
    return res.status(502).json({ error: 'The page didn’t load. Try again in a moment.' });
  }
}
