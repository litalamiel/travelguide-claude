// Limits how often one visitor can use the features that cost money, with a ceiling for everyone together.
// The counts are in Supabase (hit_limit in supabase/accounts.sql). Without it, or if it doesn't answer, nothing is blocked.
import { createHash } from 'node:crypto';
import { db } from './db.js';

const DAY = 86400;
/** Vercel sets x-real-ip itself. It's stored only as a scrambled code that changes daily. */
const visitor = (req) => {
  const ip = req.headers['x-real-ip'] || String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'unknown';
  return createHash('sha256').update(`${process.env.SUPABASE_SECRET_KEY || ''}|${new Date().toISOString().slice(0, 10)}|${ip}`).digest('hex').slice(0, 24);
};

/** True when the request may go on. Otherwise it has already been answered. */
export async function allow(req, res, name, { each, all }) {
  if (!db.enabled) return true;
  try {
    // One after the other, so a blocked visitor doesn't use up everyone's share.
    const ok = await db.rpc('hit_limit', { p_bucket: name, p_who: visitor(req), p_max: each, p_seconds: DAY })
      && await db.rpc('hit_limit', { p_bucket: name, p_who: '*', p_max: all, p_seconds: DAY });
    if (ok) return true;
  } catch (e) { console.error('limit', e.message); return true; }
  res.setHeader('Retry-After', '3600');
  res.status(429).json({ enabled: true, places: [], error: 'That’s a lot for one day. Try again tomorrow.' });
  return false;
}
