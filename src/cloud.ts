// The connection to Supabase: login, saved work and files. Switched off until its two public settings are there,
// and then the app works as before, saving only in this browser.
// The rules about who may see what are in supabase/accounts.sql, not here.
import type { Session, SupabaseClient } from '@supabase/supabase-js';
import { publicRoute } from './route';

const API_BASE = (import.meta.env.VITE_API_BASE as string | undefined) ?? '';
const KEY = ((import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined) ?? '').trim();
export const CLOUD_URL = ((import.meta.env.VITE_SUPABASE_URL as string | undefined) ?? '').trim().replace(/\/+$/, '');
// A secret key must never reach a browser, so one pasted in the wrong place keeps accounts off.
export const cloudOn = Boolean(CLOUD_URL && KEY && !KEY.startsWith('sb_secret_'));

/** The version of the terms people agree to. Change it together with current_terms() in supabase/accounts.sql. */
export const TERMS_VERSION = '2026-12-26';

let made: Promise<SupabaseClient> | undefined;
/** Loaded only when it's needed, so the front page stays fast. */
export function cloud(): Promise<SupabaseClient> {
  if (!cloudOn) return Promise.reject(new Error('Accounts are off.'));
  made ??= import('@supabase/supabase-js').then(({ createClient }) => createClient(CLOUD_URL, KEY, { auth: { flowType: 'pkce', persistSession: true, detectSessionInUrl: true } }));
  return made;
}

export async function getSession(): Promise<Session | null> {
  if (!cloudOn) return null;
  const c = await cloud();
  const { data } = await c.auth.getSession();
  if (data.session) return data.session;
  // The test copy signs itself in. Vite removes this whole block from the live build.
  if (import.meta.env.DEV && import.meta.env.VITE_DEV_LOGIN_EMAIL) {
    const { data: d, error } = await c.auth.signInWithPassword({ email: import.meta.env.VITE_DEV_LOGIN_EMAIL, password: import.meta.env.VITE_DEV_LOGIN_PASSWORD });
    if (error) throw error;
    return d.session;
  }
  return null;
}

export type LoginWith = 'google' | 'facebook';
/** Leaves the page for Google's or Meta's own login and comes back signed in. The app never sees a password. */
export async function signIn(provider: LoginWith) {
  const { error } = await (await cloud()).auth.signInWithOAuth({ provider, options: { redirectTo: window.location.origin + (publicRoute(window.location.pathname) ? window.location.pathname : import.meta.env.BASE_URL) } });
  if (error) throw error;
}

export async function hasAgreed(): Promise<boolean> {
  const { data, error } = await (await cloud()).from('terms_acceptances').select('version').eq('version', TERMS_VERSION);
  if (error) throw error;
  return data.length > 0;
}
export async function agree() {
  const { error } = await (await cloud()).rpc('accept_terms', { p_version: TERMS_VERSION });
  if (error) throw error;
}

// ───────────── Photos and story videos ─────────────
// In the database a file is written as "media:<account>/<file>". On screen it's a signed link that stops working after a week.
const SIGNED = `${CLOUD_URL}/storage/v1/object/sign/media/`;
const PUBLIC = `${CLOUD_URL}/storage/v1/object/public/public-media/`;
const WEEK = 7 * 24 * 3600;
const LINKS_KEY = 'travelmaps.links.v1';
type Links = Record<string, { url: string; until: number }>;
// The same link is used again until it's nearly over, so the browser can keep the photo instead of loading it again.
let links: Links | undefined;
const loadLinks = (): Links => { try { return JSON.parse(localStorage.getItem(LINKS_KEY) ?? '{}'); } catch { return {}; } };

export const publicUrl = (path: string) => PUBLIC + path;
export const publicPath = (url: string) => (url.startsWith(PUBLIC) ? url.slice(PUBLIC.length) : undefined);
/** "media:…" for a signed link, or the text itself. */
export const toRef = (s: string) => (CLOUD_URL && s.startsWith(SIGNED) ? 'media:' + decodeURIComponent(s.slice(SIGNED.length).split('?')[0]) : s);

/** Runs every text inside a value through `fn`, keeping the shape. */
export function mapText<T>(v: T, fn: (s: string) => string): T {
  if (typeof v === 'string') return fn(v) as T;
  if (Array.isArray(v)) return v.map((x) => mapText(x, fn)) as T;
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, mapText(x, fn)])) as T;
  return v;
}

/** Signed links for these files. A file that is gone is left out. */
export async function signedUrls(paths: string[]): Promise<Map<string, string>> {
  links ??= loadLinks();
  const soon = Date.now() + 24 * 3600 * 1000;
  const need = [...new Set(paths)].filter((p) => !(links![p]?.until > soon));
  const c = need.length ? await cloud() : undefined;
  for (let i = 0; i < need.length; i += 200) {
    const { data, error } = await c!.storage.from('media').createSignedUrls(need.slice(i, i + 200), WEEK);
    if (error) throw error;
    for (const d of data) if (d.path && d.signedUrl) links[d.path] = { url: d.signedUrl, until: Date.now() + WEEK * 1000 };
  }
  if (need.length) {
    for (const p of Object.keys(links)) if (links[p].until < Date.now()) delete links[p];
    try { localStorage.setItem(LINKS_KEY, JSON.stringify(links)); } catch { /* only a cache */ }
  }
  return new Map(paths.filter((p) => links![p]).map((p) => [p, links![p].url]));
}
export function forgetLinks() { links = {}; try { localStorage.removeItem(LINKS_KEY); } catch { /* only a cache */ } }

const EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
async function asJpeg(blob: Blob): Promise<Blob> {
  const img = await createImageBitmap(blob);
  const c = document.createElement('canvas');
  c.width = img.width; c.height = img.height;
  c.getContext('2d')!.drawImage(img, 0, 0);
  return new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('This photo can’t be read.'))), 'image/jpeg', 0.85));
}
const alreadyThere = (e: { message?: string; statusCode?: string }) => e.statusCode === '409' || /exists|duplicate/i.test(e.message ?? '');

/** Saves a photo and returns its path. The name comes from its contents, so the same photo is stored once. */
export async function uploadPhoto(uid: string, dataUrl: string, bucket: 'media' | 'public-media' = 'media'): Promise<string> {
  // Not fetch(dataUrl): the page's security rules don't allow it.
  const m = dataUrl.match(/^data:([^;,]+)(?:;[^,]*)?;base64,(.*)$/s);
  if (!m) throw new Error('This photo can’t be read.');
  let blob = new Blob([Uint8Array.from(atob(m[2]), (ch) => ch.charCodeAt(0))], { type: m[1] });
  if (!EXT[blob.type]) blob = await asJpeg(blob);
  const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()))].map((b) => b.toString(16).padStart(2, '0')).join('');
  const path = `${uid}/${hash}.${EXT[blob.type]}`;
  const { error } = await (await cloud()).storage.from(bucket).upload(path, blob, { contentType: blob.type, cacheControl: '31536000' });
  if (error && !alreadyThere(error)) throw error;
  return path;
}

const VIDEO = ['video/mp4', 'video/quicktime', 'video/webm'];
export async function uploadClip(uid: string, id: string, blob: Blob): Promise<string> {
  const path = `${uid}/${id}`;
  const { error } = await (await cloud()).storage.from('media').upload(path, blob, { contentType: VIDEO.includes(blob.type) ? blob.type : 'video/mp4', cacheControl: '31536000' });
  if (error && !alreadyThere(error)) throw error;
  return path;
}
export async function downloadClip(path: string): Promise<Blob | undefined> {
  const url = (await signedUrls([path])).get(path);
  if (!url) return undefined;
  const r = await fetch(url);
  return r.ok ? r.blob() : undefined;
}

// ───────────── Publishing, public pages and maps people got ─────────────
/**
 * Puts the saved map in the store, or sends an update to everyone who has it. Save it first.
 * Then copies the files of the open places where everyone can load them, and takes away the ones no longer shown.
 */
export async function publishMap(uid: string, mapId: string, whatsNew = ''): Promise<{ id: string; version: number }> {
  const c = await cloud();
  const { data, error } = await c.rpc('publish_map', { p_id: mapId, p_whats_new: whatsNew });
  if (error) throw error;
  for (const f of data.files as string[]) {
    const { error: e } = await c.storage.from('media').copy(f, f, { destinationBucket: 'public-media' });
    if (e && !alreadyThere(e)) throw e;
  }
  await tidyPublicFiles(uid);
  return { id: data.id, version: data.version };
}
export async function unpublishMap(uid: string, mapId: string) {
  const { error } = await (await cloud()).rpc('unpublish_map', { p_id: mapId });
  if (error) throw error;
  await tidyPublicFiles(uid);
}
/** Without this, a photo of a place that was open and is now locked would stay reachable. */
export async function tidyPublicFiles(uid: string) {
  const c = await cloud();
  const [live, store] = await Promise.all([c.from('listings').select('public').eq('owner', uid).eq('live', true), c.from('stores').select('avatar').eq('user_id', uid)]);
  if (live.error || store.error) throw live.error ?? store.error;
  const keep = new Set<string>(store.data.map((s) => s.avatar).filter(Boolean));
  for (const m of JSON.stringify(live.data).matchAll(/"media:([^"]+)"/g)) keep.add(m[1]);
  const gone: string[] = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await c.storage.from('public-media').list(uid, { limit: 1000, offset });
    if (error) throw error;
    gone.push(...data.map((f) => `${uid}/${f.name}`).filter((p) => !keep.has(p)));
    if (data.length < 1000) break;
  }
  if (gone.length) { const { error } = await c.storage.from('public-media').remove(gone); if (error) throw error; }
}

export async function claimFreeMap(listingId: string) {
  const { error } = await (await cloud()).rpc('claim_free_map', { p_listing: listingId });
  if (error) throw error;
}

/** Text from another person's map: only file links we made, Instagram links and pictures inside the map itself are kept. */
export function safeForeign<T extends { places: { photos?: string[]; reelUrl?: string; reel?: { avatar?: string } }[] }>(doc: T): T {
  const photo = (s: unknown): s is string => typeof s === 'string' && (/^media:[\w/.-]+$/.test(s) || /^\/photos\/[\w.-]+$/.test(s));
  return { ...doc, places: doc.places.map((p) => ({
    ...p,
    photos: p.photos?.filter(photo),
    reelUrl: /^https:\/\/(www\.)?instagram\.com\//.test(p.reelUrl ?? '') ? p.reelUrl : undefined,
    reel: p.reel && { ...p.reel, avatar: photo(p.reel.avatar) ? p.reel.avatar : undefined },
  })) };
}

/** Everything the server keeps for this account, as one file the person can download. */
export async function exportAccount(): Promise<Blob> {
  const c = await cloud();
  const tables = ['profiles', 'stores', 'terms_acceptances', 'maps', 'map_access', 'buyer_data'] as const;
  const rows = await Promise.all(tables.map((t) => c.from(t).select('*')));
  const bad = rows.find((r) => r.error);
  if (bad?.error) throw bad.error;
  const out = Object.fromEntries(tables.map((t, i) => [t, rows[i].data]));
  const files = [...new Set([...JSON.stringify(out).matchAll(/"media:([^"]+)"/g)].map((m) => m[1]))];
  const urls = await signedUrls(files);
  return new Blob([JSON.stringify({ ...out, files: files.map((f) => ({ file: f, link: urls.get(f) })) }, null, 2)], { type: 'application/json' });
}

/** Deletes the account with everything in it. Can't be undone. */
export async function deleteAccount() {
  const s = await getSession();
  const r = await fetch(`${API_BASE}/api/account`, { method: 'DELETE', headers: { authorization: `Bearer ${s?.access_token ?? ''}` } });
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? 'The account couldn’t be deleted. Try again.');
}
