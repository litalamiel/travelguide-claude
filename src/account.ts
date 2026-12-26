import type { AccountMode, CreatorProfile, TripMap } from './types';

/** Address of the store and map pages, so the browser's back button closes them. */
export const STORE_HASH = '#store';

const MODE_KEY = 'travelmaps.mode.v1';
const STORE_KEY = 'travelmaps.store.v1';

export function loadMode(): AccountMode {
  try { return localStorage.getItem(MODE_KEY) === 'creator' ? 'creator' : 'traveler'; } catch { return 'traveler'; }
}
export function saveMode(m: AccountMode) { try { localStorage.setItem(MODE_KEY, m); } catch { /* storage unavailable */ } }

/** The creator's store details. Before stores existed the name was typed on each map, so start from that. */
export function loadStore(maps: TripMap[]): CreatorProfile {
  try {
    const s = JSON.parse(localStorage.getItem(STORE_KEY) ?? 'null');
    if (s && typeof s.name === 'string') return s;
  } catch { /* storage unavailable */ }
  return { name: maps.find((m) => m.listing?.creatorName)?.listing?.creatorName ?? '' };
}
/** Returns false when the browser refused to save (usually out of space). */
export function saveStore(s: CreatorProfile): boolean { try { localStorage.setItem(STORE_KEY, JSON.stringify(s)); return true; } catch { return false; } }

const HAS_STORE_KEY = 'travelmaps.hasStore.v1';
/** Remembers that this person opened a store. Only they see the Traveler / Creator switch. */
export function markStoreOpened() { try { localStorage.setItem(HAS_STORE_KEY, '1'); } catch { /* storage unavailable */ } }
/** Stores from before this was remembered count too: any filled-in store, or a creator map that isn't just the empty one made automatically. */
export function hasStore(maps: TripMap[]): boolean {
  try { if (localStorage.getItem(HAS_STORE_KEY)) return true; } catch { /* storage unavailable */ }
  const s = loadStore(maps);
  return (maps.length > 0 && maps.every((m) => m.creator)) || !!(s.name.trim() || s.handle || s.bio?.trim() || s.instagram?.trim() || s.avatar)
    || maps.some((m) => m.creator && (m.places.length > 0 || !!m.listing || !['', 'My first map'].includes(m.name.trim())));
}
