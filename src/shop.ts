// The store side: public pages, buying, getting paid, and the maps a person got.
import { agree, claimFreeMap, cloud, cloudOn, getSession, hasAgreed, mapText, publicUrl, publishMap, safeForeign, signedUrls, toRef, unpublishMap, uploadPhoto } from './cloud';
import { mapPath } from './route';
import { saveNow } from './sync';
import { getAccount, setAccount, tickedTerms } from './session';
import type { CreatorProfile, Listing, Place, SavedTrip, TripMap } from './types';

const API = (import.meta.env.VITE_API_BASE as string | undefined) ?? '';

async function call<T>(path: string, body?: unknown): Promise<T> {
  const s = await getSession();
  const r = await fetch(`${API}/api/${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(s ? { authorization: `Bearer ${s.access_token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  }).catch(() => { throw new Error('No connection. Try again.'); });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(data.error ?? 'That didn’t work. Try again.'), data);
  return data as T;
}

// ───────────── Pages anyone can open ─────────────
interface StoreMap { id: string; slug: string; title: string; price: number; currency: Listing['currency']; description?: string; cover?: string; discount?: Listing['discount']; placeCount: number }
export interface PublicStore { handle: string; name: string; bio?: string; instagram?: string; avatar?: string; maps: StoreMap[] }
interface PublicMap extends StoreMap {
  about?: string; inside?: string[]; storyCount?: number; counts?: Record<string, number>; canBuy: boolean;
  places?: Place[]; locked?: { id: string; lat: number; lng: number }[]; store: { handle: string; name: string; avatar?: string };
}
export const loadPublicStore = (handle: string) => call<PublicStore>(`public?store=${encodeURIComponent(handle)}`);

const listing = (m: StoreMap, by: string): Listing => ({ published: true, creatorName: by, description: m.description ?? '', price: Number(m.price), currency: m.currency, previewCount: 0, cover: m.cover, discount: m.discount });
/** What the store and sale pages need to know about a map whose places aren't all here. */
export interface Totals { places: number; stories: number; counts: Record<string, number> }

export const storeMap = (m: StoreMap, by: string): TripMap => ({ id: m.id, name: m.title, createdAt: '', places: [], listing: listing(m, by) });
/** A map by its id, or by its store and the name in its address. */
export async function loadPublicMap(at: { map: string } | { store: string; name: string }): Promise<{ map: TripMap; path: string; totals: Totals; profile: CreatorProfile; canBuy: boolean }> {
  const m = await call<PublicMap>('map' in at ? `public?map=${at.map}` : `public?store=${at.store}&map=${encodeURIComponent(at.name)}`);
  const open = safePublic(m.places ?? []).map((p) => ({ ...p, free: true }));
  // A locked place is only a rough spot. The rest of it never leaves the server.
  const locked = (m.locked ?? []).map((p): Place => ({ id: p.id, name: '', lat: p.lat, lng: p.lng, category: 'sights', source: 'search' }));
  return {
    map: { id: m.id, name: m.title, createdAt: '', creator: true, places: [...open, ...locked], listing: { ...listing(m, m.store.name), about: m.about, inside: m.inside } },
    path: mapPath(m.store.handle, m.slug),
    totals: { places: m.placeCount, stories: m.storyCount ?? 0, counts: m.counts ?? {} },
    profile: { name: m.store.name, handle: m.store.handle, avatar: m.store.avatar },
    canBuy: m.canBuy,
  };
}
const instagram = (u?: string) => (/^https:\/\/(www\.)?instagram\.com\//.test(u ?? '') ? u : undefined);
const picture = (s?: string) => typeof s === 'string' && (s.startsWith(publicUrl('')) || /^\/photos\/[\w.-]+$/.test(s));
const safePublic = (ps: Place[]) => ps.map((p) => ({ ...p, stories: p.stories?.filter(picture), photos: p.photos?.filter(picture), reelUrl: instagram(p.reelUrl), reel: p.reel && { ...p.reel, avatar: picture(p.reel.avatar) ? p.reel.avatar : undefined } }));

// ───────────── Buying ─────────────
const WANT_KEY = 'travelmaps.want.v1';
const keep = (v?: string) => { try { if (v) localStorage.setItem(WANT_KEY, `${Date.now()}|${v}`); else localStorage.removeItem(WANT_KEY); } catch { /* they press the button again */ } };
/** The map they pressed Buy on before going to log in, within the last 15 minutes. */
export function wanted(): string | undefined {
  try { const [at, id] = (localStorage.getItem(WANT_KEY) ?? '').split('|'); return Date.now() - Number(at) < 15 * 60000 ? id : undefined; } catch { return undefined; }
}
export const forgetWanted = () => keep();

/** Opens a map the person has. */
export const openGot = (id: string) => window.location.assign(`/?map=${id}`);

/** Logs in and agrees to the terms first when needed; then a free map is theirs, and a paid one goes to Stripe's page. */
export async function getMap(id: string, free: boolean): Promise<void> {
  if (!getAccount().person) { keep(id); setAccount({ open: 'login' }); return; }
  if (!(await hasAgreed())) {
    if (!tickedTerms()) { keep(id); setAccount({ sync: { is: 'terms' } }); return; }
    await agree();
  }
  keep();
  if (free) {
    try { await claimFreeMap(id); } catch { throw new Error('That didn’t work. Try again.'); }
    openGot(id);
    return;
  }
  const r = await call<{ url?: string; has?: boolean }>('checkout', { map: id });
  if (r.has) openGot(id); else if (r.url) window.location.assign(r.url);
}
/** Back from Stripe: the map, or undefined while the payment is still on its way. */
export async function finishBuying(session: string): Promise<string | undefined> {
  return (await call<{ map?: string }>('checkout', { session })).map;
}

// ───────────── Getting paid ─────────────
export interface Payouts { on: boolean; live?: boolean; direct?: boolean; ready?: boolean; started?: boolean }
export const loadPayouts = () => call<Payouts>('payouts');
export async function openPayouts(body: { country?: string; dashboard?: boolean }) { window.location.assign((await call<{ url: string }>('payouts', { ...body, go: true })).url); }

// ───────────── What a creator sold ─────────────
/** Amounts are in cents. */
export interface Sales {
  currency: Listing['currency']; sold: number; paid: number; earned: number;
  months: { month: string; sold: number; paid: number }[];
  maps: { map: string | null; title: string; sold: number; paid: number }[];
  latest: { at: string; title: string; paid: number }[];
}
export async function mySales(): Promise<{ direct: boolean; sales: Sales[] }> {
  const { data, error } = await (await cloud()).rpc('my_sales', { p_tz: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC' });
  if (error) throw error;
  return data;
}

// ───────────── Publishing ─────────────
export interface MyListing { id: string; slug: string; map: string; live: boolean; version: number; changed: boolean }
export async function myListings(): Promise<MyListing[]> {
  const { data, error } = await (await cloud()).rpc('my_listings');
  if (error) throw error;
  return data;
}
const WHY: Record<string, string> = {
  store_needed: 'Add your name and store link first.',
  three_places_needed: 'Add at least 3 places first.',
  price_needed: 'Set a price first. 0 is free.',
  photos_not_uploaded: 'Your photos are still being saved. Try again in a moment.',
  videos_not_uploaded: 'Your story videos are still being saved. Keep this page open and try again in a minute.',
  terms_needed: 'Agree to the terms first.',
  address_empty: 'Use a few letters or numbers.',
  address_taken: 'Another map of yours uses this address. Try a different one.',
};
/** Changes the end of a map's address. The address comes back the way it was saved. */
export async function setMapAddress(mapId: string, slug: string): Promise<string> {
  const { data, error } = await (await cloud()).rpc('set_map_address', { p_map: mapId, p_slug: slug });
  if (error) throw new Error(WHY[error.message] ?? 'The address wasn’t saved. Try again.');
  return data;
}
/** Saves everything, then puts the map in the store, sends its changes to buyers, or takes it out. */
export async function setInStore(mapId: string, on: boolean): Promise<void> {
  const s = await saveNow();
  if (s.is === 'signed-out') { setAccount({ open: 'login' }); throw new Error('Log in first.'); }
  if (s.is === 'terms') throw new Error(WHY.terms_needed);
  if (s.is === 'error') throw new Error(s.message);
  const uid = getAccount().person?.id;
  if (!uid) throw new Error('Log in first.');
  try {
    if (on) {
      // A story that isn't in the account yet would reach buyers as a name with no video behind it.
      const { data, error } = await (await cloud()).from('maps').select('doc').eq('owner', uid).eq('id', mapId).maybeSingle();
      if (error) throw error;
      const stories = ((data?.doc as TripMap | undefined)?.places ?? []).flatMap((p) => p.stories ?? []);
      if (stories.some((s) => !s.startsWith('media:'))) throw new Error('videos_not_uploaded');
      await publishMap(uid, mapId);
    } else await unpublishMap(uid, mapId);
  } catch (e) {
    const msg = (e as Error).message ?? '';
    console.warn('Store', e);
    throw new Error(Object.entries(WHY).find(([k]) => msg.includes(k))?.[1] ?? 'That didn’t work. Try again.');
  }
}

// ───────────── Maps a person got ─────────────
/** What the person changed on someone else's map. The creator can't see it. */
interface Mine { places?: Record<string, Pick<Place, 'visited' | 'bucket' | 'myNote'>>; added?: Place[]; trips?: SavedTrip[] }
export const gotId = (listingId: string) => `got-${listingId}`;

const pictures = (p: Place, fn: (s: string) => string): Place => ({ ...p, photos: p.photos?.map(fn), reel: p.reel && { ...p.reel, avatar: p.reel.avatar && fn(p.reel.avatar) } });

export async function loadGot(): Promise<TripMap[]> {
  const c = await cloud();
  const { data: list, error } = await c.rpc('my_got_maps');
  if (error) throw error;
  if (!list.length) return [];
  const ids = list.map((x: { id: string }) => x.id);
  const [content, mine] = await Promise.all([c.from('listing_content').select('listing_id,doc').in('listing_id', ids), c.from('buyer_data').select('listing_id,doc').in('listing_id', ids)]);
  if (content.error || mine.error) throw content.error ?? mine.error;
  const maps: TripMap[] = [];
  for (const g of list as { id: string; title: string; by: string; avatar?: string }[]) {
    const doc = content.data.find((x) => x.listing_id === g.id)?.doc as { places: Place[] } | undefined;
    if (!doc) continue;
    const my = (mine.data.find((x) => x.listing_id === g.id)?.doc ?? {}) as Mine;
    // `bucket`, `visited` and the rest are the buyer's. The creator's must-do marks and tips come with the map.
    const theirs = safeForeign(doc).places.map((p) => ({ ...p, free: undefined, own: undefined, ...my.places?.[p.id] }));
    maps.push({ id: gotId(g.id), name: g.title, createdAt: '', got: { listing: g.id, by: g.by, avatar: g.avatar ? publicUrl(g.avatar) : undefined },
      places: [...theirs, ...(my.added ?? []).map((p) => ({ ...p, own: true }))], trips: my.trips });
  }
  const files: string[] = [];
  for (const m of maps) for (const p of m.places) pictures(p, (s) => { if (s.startsWith('media:')) files.push(s.slice(6)); return s; });
  const urls = await signedUrls(files);
  return maps.map((m) => ({ ...m, places: m.places.map((p) => pictures(p, (s) => (s.startsWith('media:') ? urls.get(s.slice(6)) ?? '' : s))).map((p) => ({ ...p, photos: p.photos?.filter(Boolean) })) }));
}

export async function saveGot(m: TripMap): Promise<void> {
  const s = await getSession();
  if (!s || !m.got) return;
  const uid = s.user.id;
  const doc: Mine = { places: {}, added: [], trips: m.trips };
  for (const p of m.places) {
    if (p.own) doc.added!.push(mapText(p, toRef));
    else if (p.visited || p.bucket || p.myNote) doc.places![p.id] = { visited: p.visited || undefined, bucket: p.bucket || undefined, myNote: p.myNote || undefined };
  }
  const photos = new Map<string, string>();
  mapText(doc, (t) => { if (t.startsWith('data:image/')) photos.set(t, ''); return t; });
  for (const p of photos.keys()) photos.set(p, `media:${await uploadPhoto(uid, p)}`);
  const { error } = await (await cloud()).from('buyer_data').upsert({ listing_id: m.got.listing, user_id: uid, doc: mapText(doc, (t) => photos.get(t) || t), updated_at: new Date().toISOString() });
  if (error) throw error;
}
export const shopOn = cloudOn;
