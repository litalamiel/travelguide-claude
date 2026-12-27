// Keeps the maps in this browser and in the account the same.
// The browser's copy always works on its own; this sends changes up and brings changes from other devices down.
// Two rules: nothing is overwritten without being noticed (both versions are kept), and nothing is removed from
// this browser before the account has it.
import { useEffect, useRef } from 'react';
import type { CreatorProfile, TripMap } from './types';
import { backupOnce, clearClips, getClip, setClipSource } from './clips';
import { agree, cloud, cloudOn, downloadClip, forgetLinks, getSession, hasAgreed, mapText, publicPath, publicUrl, signedUrls, toRef, uploadClip, uploadPhoto } from './cloud';
import { hasStore, loadMode, markStoreOpened, saveMode } from './account';
import { MAPS_KEY, newId, newMap } from './storage';
import { SAMPLE_PLACES } from './samples';
import { forgetTick, setAccount, tickedTerms, useAccount, work } from './session';

const META_KEY = 'travelmaps.cloud.v1';
interface Meta { uid: string; maps: Record<string, { rev: number; hash: string }>; clips: string[]; store?: string; settings?: string }

const DELETED_KEY = 'travelmaps.deleted.v1';
const loadDeleted = (): string[] => { try { return JSON.parse(localStorage.getItem(DELETED_KEY) ?? '[]'); } catch { return []; } };
/**
 * The person deleted this map. Only this removes it from the account: a map that is merely missing here
 * (a full or cleaned browser) comes back instead.
 */
export function markMapDeleted(id: string) {
  if (cloudOn) try { localStorage.setItem(DELETED_KEY, JSON.stringify([...loadDeleted(), id])); } catch { /* it will come back, which is the safe side */ }
}

export type SyncState =
  | { is: 'off' | 'signed-out' | 'terms' | 'saving' | 'saved' }
  | { is: 'error'; message: string; handleTaken?: boolean };

/** A short fingerprint, to notice changes. */
function print(s: string): string {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36) + s.length.toString(36);
}
/** Same text whatever order the fields come in (the database sorts them). */
const steady = (v: unknown): string => JSON.stringify(v, (_, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, x[k]])) : x));

/** The map as the account stores it, without uploading anything: used to see if it changed. */
const plain = (m: TripMap, uid: string): TripMap => {
  const t = mapText(m, toRef);
  return { ...t, places: t.places.map((p) => (p.stories ? { ...p, stories: p.stories.map((s) => s.replace(`media:${uid}/`, '')) } : p)) };
};
const mapPrint = (m: TripMap, uid: string) => print(steady(plain(m, uid)));
const sampleIds = SAMPLE_PLACES.map((p) => p.id).join();
/** The Paris example nobody touched. It isn't anyone's work, so it doesn't go into an account that has maps. */
const untouchedSample = (m: TripMap) => m.name === 'Paris' && !m.trips?.length && !m.listing && !m.creator
  && m.places.map((p) => p.id).join() === sampleIds && steady(m.places) === steady(SAMPLE_PLACES);
/** A map the app made by itself so the screen isn't empty. */
const filler = (m: TripMap) => untouchedSample(m) || (!m.places.length && !m.trips?.length && !m.listing);

const loadMeta = (): Meta | undefined => { try { const m = JSON.parse(localStorage.getItem(META_KEY) ?? 'null'); return m?.uid ? m : undefined; } catch { return undefined; } };
const saveMeta = (m: Meta) => localStorage.setItem(META_KEY, JSON.stringify(m));

/** Uploads what's new in the map and gives back the version for the account. */
async function upload(m: TripMap, uid: string, meta: Meta): Promise<{ doc: TripMap; tooBig: number }> {
  const doc = plain(m, uid);
  const photos = new Map<string, string>();
  mapText(doc, (s) => { if (s.startsWith('data:image/')) photos.set(s, ''); return s; });
  const todo = [...photos.keys()];
  await Promise.all([0, 1, 2, 3].map(async () => { for (let p = todo.pop(); p; p = todo.pop()) photos.set(p, 'media:' + await uploadPhoto(uid, p)); }));
  let tooBig = 0;
  const stories = new Map<string, string>();
  for (const id of new Set(doc.places.flatMap((p) => p.stories ?? []))) {
    if (!id.startsWith('clip_')) continue;
    if (!meta.clips.includes(id)) {
      const blob = await getClip(id, false).catch(() => undefined);
      // Not on this device: another one has it and will send it.
      if (!blob) continue;
      if (blob.size > 50 * 1024 * 1024) { tooBig++; continue; }
      await uploadClip(uid, id, blob);
      meta.clips.push(id);
    }
    stories.set(id, `media:${uid}/${id}`);
  }
  const out = mapText(doc, (s) => photos.get(s) || s);
  return { doc: { ...out, places: out.places.map((p) => (p.stories ? { ...p, stories: p.stories.map((s) => stories.get(s) ?? s) } : p)) }, tooBig };
}

/** The account's version, ready to show here. */
async function show(doc: TripMap, uid: string): Promise<TripMap> {
  const flat = plain(doc, uid);
  const files: string[] = [];
  mapText(flat, (s) => { if (s.startsWith('media:')) files.push(s.slice(6)); return s; });
  const urls = await signedUrls(files);
  return mapText(flat, (s) => (s.startsWith('media:') ? urls.get(s.slice(6)) ?? s : s));
}

export interface MovingMap { id: string; name: string; places: number; trips: number; stories: number; cover?: string }
const card = (m: TripMap): MovingMap => ({
  id: m.id, name: m.name, places: m.places.length, trips: m.trips?.length ?? 0, stories: m.places.reduce((a, p) => a + (p.stories?.length ?? 0), 0),
  cover: m.listing?.cover ?? m.places.find((p) => p.photos?.length)?.photos?.[0],
});

export interface Local {
  maps: () => TripMap[];
  setMaps: (fn: (ms: TripMap[]) => TripMap[]) => void;
  store: () => CreatorProfile;
  setStore: (s: CreatorProfile) => void;
}

const fail = (e: { message?: string } | null) => { if (e) throw Object.assign(new Error(e.message ?? 'Couldn’t save.'), e); };
const TROUBLE: Record<string, string> = {
  map_too_big: 'One map is too big to save online. Split it into two.',
  too_many_maps: 'You have 300 maps, the most an account can hold.',
};

/** One round: send what changed here, bring what changed elsewhere. */
export async function syncOnce(uid: string, local: Local): Promise<{ handleTaken: boolean; tooBig: number }> {
  const c = await cloud();
  let meta = loadMeta();
  if (meta && meta.uid !== uid) {
    // Somebody else was signed in here and didn't sign out. Their saved maps are safe in their account and must not land in this one.
    const theirs = meta;
    local.setMaps((ms) => { const mine = ms.filter((m) => !theirs.maps[m.id]); return mine.length ? mine : [newMap('My map')]; });
    local.setStore({ name: '' });
    forgetLinks();
    await new Promise((r) => setTimeout(r));
    meta = undefined;
  }
  const moving = meta ? [] : local.maps().filter((x) => !filler(x));
  let moved = 0;
  if (moving.length) setAccount({ moving: { maps: moving.map(card), done: 0 } });
  if (!meta) {
    // First time on this device: keep a full copy of the work as it was, before anything moves.
    await backupOnce({ at: new Date().toISOString(), maps: local.maps(), store: local.store() }).catch(() => undefined);
    meta = { uid, maps: {}, clips: [] };
  }
  const m = meta;
  let tooBig = 0;

  const listed = await c.from('maps').select('id,rev,deleted_at').eq('owner', uid);
  fail(listed.error);
  const remote = new Map((listed.data ?? []).map((r) => [r.id as string, { rev: r.rev as number, gone: !!r.deleted_at }]));
  const anyRemote = [...remote.values()].some((r) => !r.gone);

  const put = async (map: TripMap, base: number, as: TripMap = map) => {
    const up = await upload(as, uid, m);
    tooBig += up.tooBig;
    const { data, error } = await c.rpc('save_map', { p_id: as.id, p_name: as.name, p_doc: up.doc, p_base: base });
    fail(error);
    if (!data.ok) return data as { ok: false; rev: number; doc: TripMap; deleted: boolean };
    // Photos now come from the account, which frees this browser's small storage. Skipped if the map changed meanwhile.
    const shown = await show(up.doc, uid);
    m.maps[as.id] = { rev: data.rev, hash: mapPrint(up.doc, uid) };
    local.setMaps((ms) => ms.map((x) => (x === map ? shown : x)));
    saveMeta(m);
    return undefined;
  };
  const get = async (id: string): Promise<{ map: TripMap; rev: number } | undefined> => {
    const { data, error } = await c.from('maps').select('doc,rev').eq('owner', uid).eq('id', id).maybeSingle();
    fail(error);
    return data ? { map: { ...(await show(data.doc as TripMap, uid)), id }, rev: data.rev } : undefined;
  };
  /** The same map changed here and on another device: the account's version stays, and this one becomes a second map. */
  const keepBoth = async (mine: TripMap, theirs: TripMap, rev: number) => {
    const copy = { ...mine, id: newId(), name: `${mine.name} (this device)`, listing: mine.listing && { ...mine.listing, published: false } };
    m.maps[mine.id] = { rev, hash: mapPrint(theirs, uid) };
    local.setMaps((ms) => ms.flatMap((x) => (x.id === mine.id ? [theirs, copy] : [x])));
    await new Promise((r) => setTimeout(r));
    const now = local.maps().find((x) => x.id === copy.id);
    if (now) await put(now, 0);
  };

  // The maps shown in the window go first and in that order, so its count is true.
  for (const map of [...moving, ...local.maps().filter((x) => !moving.includes(x))]) {
    if (moving.length && moved < moving.length) { setAccount({ moving: { maps: moving.map(card), done: moving.indexOf(map) < 0 ? moving.length : moving.indexOf(map) } }); moved++; }
    const known = m.maps[map.id], there = remote.get(map.id);
    const changed = !known || known.hash !== mapPrint(map, uid);
    if (!known && anyRemote && filler(map)) continue;
    if (there?.gone && known && !changed) {
      // Deleted on another device.
      delete m.maps[map.id];
      local.setMaps((ms) => { const left = ms.filter((x) => x !== map); return left.length ? left : [newMap('My map')]; });
      continue;
    }
    if (there && !there.gone && (!known || there.rev !== known.rev)) {
      const got = await get(map.id);
      if (got) {
        if (!changed || mapPrint(got.map, uid) === mapPrint(map, uid)) {
          m.maps[map.id] = { rev: got.rev, hash: mapPrint(got.map, uid) };
          local.setMaps((ms) => ms.map((x) => (x === map ? got.map : x)));
        } else await keepBoth(map, got.map, got.rev);
        saveMeta(m);
        continue;
      }
    }
    if (changed) {
      const clash = await put(map, there?.rev ?? 0);
      if (clash) await keepBoth(map, await show({ ...clash.doc, id: map.id }, uid), clash.rev);
    }
  }

  if (moving.length) setAccount({ moving: { maps: moving.map(card), done: moving.length } });
  const deleted = loadDeleted();
  const here = new Set(local.maps().map((x) => x.id));
  for (const [id, r] of remote) {
    if (r.gone || here.has(id)) continue;
    if (deleted.includes(id) && m.maps[id]?.rev === r.rev) {
      // The account keeps it, marked as deleted. If another device changed it meanwhile, it comes back instead.
      const { error } = await c.rpc('delete_map', { p_id: id });
      fail(error);
      delete m.maps[id];
    } else {
      const got = await get(id);
      if (!got) continue;
      m.maps[id] = { rev: got.rev, hash: mapPrint(got.map, uid) };
      local.setMaps((ms) => (ms.some((x) => x.id === id) ? ms : [...ms, got.map]));
    }
    saveMeta(m);
  }
  // Once the account's own maps are here, the ones the app made to fill the screen can go.
  if (anyRemote) local.setMaps((ms) => { const left = ms.filter((x) => m.maps[x.id] || !filler(x) || !ms.some((y) => m.maps[y.id] && !!y.creator === !!x.creator)); return left.length === ms.length ? ms : left; });
  if (deleted.length) localStorage.setItem(DELETED_KEY, JSON.stringify(loadDeleted().filter((id) => !deleted.includes(id))));

  const handleTaken = await syncStore(uid, local, m);

  // Links to photos end after a week, so renew them in time.
  for (const map of [...local.maps()]) {
    const fresh = await show(map, uid);
    if (JSON.stringify(fresh) !== JSON.stringify(map) && mapPrint(fresh, uid) === mapPrint(map, uid)) local.setMaps((ms) => ms.map((x) => (x === map ? fresh : x)));
  }
  saveMeta(m);
  if (moving.length) setAccount({ moving: { maps: moving.map(card), done: moving.length, finished: true } });
  return { handleTaken, tooBig };
}

async function syncStore(uid: string, local: Local, m: Meta): Promise<boolean> {
  const c = await cloud();
  const [row, prof] = await Promise.all([c.from('stores').select('*').eq('user_id', uid).maybeSingle(), c.from('profiles').select('settings').eq('user_id', uid).maybeSingle()]);
  fail(row.error); fail(prof.error);
  const mine = local.store();
  const there: CreatorProfile | undefined = row.data ? {
    name: row.data.name, handle: row.data.handle ?? undefined, bio: row.data.bio || undefined, instagram: row.data.instagram || undefined,
    avatar: row.data.avatar ? publicUrl(row.data.avatar) : undefined,
  } : undefined;
  const clean = (s: CreatorProfile) => print(steady({ name: s.name, handle: s.handle || undefined, bio: s.bio || undefined, instagram: s.instagram || undefined, avatar: s.avatar }));
  const blank = clean({ name: '' });
  let taken = false;
  const changedHere = m.store ? clean(mine) !== m.store : !there && clean(mine) !== blank;
  if (changedHere) {
    const avatar = mine.avatar?.startsWith('data:') ? await uploadPhoto(uid, mine.avatar, 'public-media') : mine.avatar && publicPath(mine.avatar);
    const values = { user_id: uid, name: mine.name.slice(0, 80), handle: mine.handle || null, bio: (mine.bio ?? '').slice(0, 200), instagram: (mine.instagram ?? '').slice(0, 120), avatar: avatar ?? null, updated_at: new Date().toISOString() };
    let { error } = await c.from('stores').upsert(values);
    // The address belongs to someone else, or isn't allowed: save the rest and say so.
    if (error?.code === '23505' || error?.code === '23514') { taken = true; ({ error } = await c.from('stores').upsert({ ...values, handle: there?.handle ?? null })); }
    fail(error);
    const next = { ...mine, avatar: avatar ? publicUrl(avatar) : undefined };
    if (clean(local.store()) === clean(mine)) local.setStore(next);
    // While the address is refused the store still counts as unsaved, so it's tried again after an edit.
    m.store = taken ? 'taken' : clean(next);
  } else if (there) {
    if (clean(there) !== clean(mine)) local.setStore(there);
    m.store = clean(there);
  }
  const s = (prof.data?.settings ?? {}) as { store?: boolean; mode?: 'creator' | 'traveler' };
  if (s.store && !hasStore(local.maps())) { markStoreOpened(); if (s.mode) saveMode(s.mode); }
  const settings = { ...s, store: s.store || hasStore(local.maps()), mode: loadMode() };
  if (steady(settings) !== steady(s)) fail((await c.from('profiles').upsert({ user_id: uid, settings, updated_at: new Date().toISOString() })).error);
  return taken;
}

let running: Promise<SyncState> | undefined;
/** Only one tab at a time talks to the account. */
export function syncNow(local: Local): Promise<SyncState> {
  running ??= (async (): Promise<SyncState> => {
    try {
      const s = await getSession();
      if (!s) return { is: 'signed-out' };
      const uid = s.user.id;
      if (!(await hasAgreed())) {
        if (!tickedTerms()) return { is: 'terms' };
        await agree();
      }
      forgetTick();
      const go = () => syncOnce(uid, local);
      const r = navigator.locks ? await navigator.locks.request('travelmaps-sync', go) : await go();
      if (r.handleTaken) return { is: 'error', handleTaken: true, message: 'That store address is taken. Choose another one.' };
      if (r.tooBig) return { is: 'error', message: r.tooBig === 1 ? 'One story video is over 50 MB, so it’s saved only on this device.' : `${r.tooBig} story videos are over 50 MB, so they’re saved only on this device.` };
      return { is: 'saved' };
    } catch (e) {
      const msg = (e as Error).message ?? '';
      if (msg.includes('terms_needed')) return { is: 'terms' };
      console.warn('Saving to the account failed', e);
      return { is: 'error', message: Object.entries(TROUBLE).find(([k]) => msg.includes(k))?.[1] ?? 'Not saved online yet. Your work is safe on this device and we’ll try again.' };
    } finally { running = undefined; }
  })();
  return running;
}

/** Makes sure the account has the newest version of everything, before something that reads it there (publishing). */
export async function saveNow(): Promise<SyncState> {
  if (!work.local) return { is: 'error', message: 'Open your maps first.' };
  await running;
  return syncNow(work.local);
}

/** Signs out and removes the work from this browser, but only after the account has all of it, or the person chose to lose the rest. */
export async function signOut(local: Local, { everywhere = false, anyway = false } = {}): Promise<SyncState> {
  if (!anyway) {
    await running;
    const s = await syncNow(local);
    if (s.is !== 'saved' && s.is !== 'signed-out') return s;
  }
  const { error } = await (await cloud()).auth.signOut({ scope: everywhere ? 'global' : 'local' });
  if (error && everywhere) return { is: 'error', message: 'That didn’t work. Check your connection.' };
  await clearLocal();
  return { is: 'signed-out' };
}
export async function clearLocal() {
  // The login too: signing out without a connection would otherwise leave it here.
  try { for (const k of Object.keys(localStorage)) if (/^sb-.+-auth-token/.test(k)) localStorage.removeItem(k); } catch { /* storage unavailable */ }
  for (const k of Object.keys(localStorage)) if (k.startsWith('travelmaps.')) localStorage.removeItem(k);
  forgetLinks();
  await clearClips().catch(() => undefined);
}

/** Used by the app: saves a moment after each change, and looks for changes from other devices when you come back. */
export function useSync(maps: TripMap[], setMaps: Local['setMaps'], store: CreatorProfile, setStore: Local['setStore']) {
  const { person } = useAccount();
  const signedIn = !!person;
  const now = useRef({ maps, store });
  now.current = { maps, store };
  const local = useRef<Local>({
    maps: () => now.current.maps,
    // The ref is moved forward right away so the next step of a round sees the change.
    setMaps: (fn) => { now.current = { ...now.current, maps: fn(now.current.maps) }; setMaps(fn); },
    store: () => now.current.store,
    setStore: (s) => { now.current = { ...now.current, store: s }; setStore(s); },
  }).current;
  const wait = useRef(0);
  const tries = useRef(0);
  const run = useRef((delay: number) => {
    window.clearTimeout(wait.current);
    wait.current = window.setTimeout(async () => {
      const before = now.current;
      setAccount({ sync: { is: 'saving' } });
      const s = await syncNow(local);
      setAccount({ sync: s });
      if (s.is === 'error' && !s.handleTaken) { tries.current++; if (tries.current < 8) run(Math.min(300000, 5000 * 2 ** tries.current)); } else tries.current = 0;
      if (s.is === 'saved' && before.maps !== now.current.maps) run(1500);
    }, delay);
  }).current;
  useEffect(() => { if (signedIn) run(1500); }, [maps, store, signedIn, run]);
  useEffect(() => { work.local = local; work.sync = () => run(0); return () => { work.local = undefined; work.sync = undefined; }; }, [local, run]);
  useEffect(() => {
    if (!signedIn) return;
    setClipSource(async (id) => { const s = await getSession(); return s ? downloadClip(id.startsWith('media:') ? id.slice(6) : `${s.user.id}/${id}`) : undefined; });
    const back = () => { if (document.visibilityState === 'visible') run(300); };
    // Another tab changed the maps: follow it, so an old tab can't put old work back.
    const other = (e: StorageEvent) => { if (e.key === MAPS_KEY && e.newValue) { try { const ms = JSON.parse(e.newValue) as TripMap[]; if (ms.length) local.setMaps(() => ms); } catch { /* not ours */ } } };
    document.addEventListener('visibilitychange', back);
    window.addEventListener('online', back);
    window.addEventListener('storage', other);
    return () => { window.clearTimeout(wait.current); document.removeEventListener('visibilitychange', back); window.removeEventListener('online', back); window.removeEventListener('storage', other); };
  }, [local, run, signedIn]);
}
