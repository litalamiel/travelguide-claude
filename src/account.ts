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
