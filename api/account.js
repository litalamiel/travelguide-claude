// DELETE /api/account   (Authorization: Bearer <the person's own login token>)
// Deletes the account with its maps, photos and videos. Only the server key may delete a login, so it can't be done from the app.
import { authUser, db, storage } from './_lib/db.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'DELETE') return res.status(405).json({ error: 'DELETE only' });
  if (!db.enabled) return res.status(404).json({ error: 'Accounts are off.' });
  try {
    // Supabase itself checks the token and says whose it is. Nothing sent by the app is trusted here.
    const user = await authUser(req.headers.authorization);
    if (!user) return res.status(401).json({ error: 'Log in again first.' });
    // People who paid for a map must not lose it, so that needs a person to sort out.
    if (await db.rpc('has_buyers', { p_owner: user.id })) return res.status(409).json({ error: 'People have bought your maps, so write to us and we’ll close the account with you.' });
    // Files first: if this stops halfway, the account is still there and it can be done again.
    for (const bucket of ['media', 'public-media']) await storage.empty(bucket, user.id);
    await authUser.remove(user.id);
    return res.status(200).json({ ok: true });
  } catch (e) {
    console.error(e);
    return res.status(502).json({ error: 'The account couldn’t be deleted. Try again.' });
  }
}
