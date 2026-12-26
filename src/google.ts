import type { SearchResult } from './geocode';
import type { CategoryId, Place, TripMap } from './types';
import { guessCategory } from './categories';

// Google Maps: the map and the place search switch together, because Google's terms
// don't allow its place results on another company's map. Setup is in GOOGLE.md.
const KEY = ((import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined) ?? '').trim();

/** The look everyone gets. 'off' keeps the free map until a look is picked. */
const LIVE: 'off' | GoogleLook = 'off';

/** 'soft' = the site's own map colors, without Google's business icons. 'classic' = Google's usual colors. */
export type GoogleLook = 'soft' | 'classic';

/** Try it before it's live: ?google=soft or ?google=classic at the end of the site's address. */
function chosenLook(): GoogleLook | undefined {
  if (!KEY) return undefined;
  const asked = new URLSearchParams(window.location.search).get('google');
  if (asked === 'soft' || asked === 'classic') return asked;
  return LIVE === 'off' ? undefined : LIVE;
}
export const GOOGLE_LOOK = chosenLook();
export const googleOn = !!GOOGLE_LOOK;
/** Google charges per search, so wait a little longer for the typing to stop. */
export const SEARCH_WAIT = googleOn ? 600 : 350;

let loading: Promise<void> | undefined;
let refused = false;
const refusedListeners = new Set<() => void>();
/** Google turned the key down (wrong key, website not allowed, billing off). Google only tells us through this global. */
export function onGoogleRefused(fn: () => void) {
  if (refused) fn();
  refusedListeners.add(fn);
  return () => { refusedListeners.delete(fn); };
}

export function loadGoogle(): Promise<void> {
  loading ??= new Promise<void>((ok, fail) => {
    const w = window as unknown as Record<string, unknown>;
    w.gm_authFailure = () => { refused = true; refusedListeners.forEach((fn) => fn()); };
    w.__googleMapsReady = () => ok();
    const s = document.createElement('script');
    s.src = `https://maps.googleapis.com/maps/api/js?${new URLSearchParams({ key: KEY, v: 'quarterly', loading: 'async', libraries: 'places', language: 'en', callback: '__googleMapsReady' })}`;
    s.async = true;
    s.onerror = () => { loading = undefined; s.remove(); fail(new Error('Google Maps did not load')); };
    document.head.append(s);
  });
  return loading;
}

// Google's place types, written as the OpenStreetMap kinds the reel matching already understands. First match wins.
const KINDS: [RegExp, string][] = [
  [/^(hotel|resort_hotel|lodging|motel|inn|extended_stay_hotel|japanese_inn|budget_japanese_inn)$/, 'tourism:hotel'],
  [/^(bed_and_breakfast|guest_house|private_guest_room|farmstay)$/, 'tourism:guest_house'],
  [/^hostel$/, 'tourism:hostel'],
  [/^(cottage|camping_cabin)$/, 'tourism:guest_house'],
  [/^(campground|rv_park|mobile_home_park)$/, 'tourism:camp_site'],
  [/^(cafe|coffee_shop|tea_house|cat_cafe|dog_cafe|ice_cream_shop|dessert_shop)$/, 'amenity:cafe'],
  [/^bakery$/, 'shop:bakery'],
  [/^(bar|wine_bar|cocktail_bar|bar_and_grill)$/, 'amenity:bar'],
  [/^(pub|brewery|beer_garden|brewpub)$/, 'amenity:pub'],
  [/^night_club$/, 'amenity:nightclub'],
  [/^(food_court|meal_takeaway|fast_food_restaurant)$/, 'amenity:fast_food'],
  [/(^|_)restaurant$|^(diner|steak_house|deli|sandwich_shop)$/, 'amenity:restaurant'],
  [/^beach$/, 'natural:beach'],
  [/^(observation_deck|scenic_spot)$/, 'tourism:viewpoint'],
  [/^(museum|history_museum|art_museum)$/, 'tourism:museum'],
  [/^art_gallery$/, 'tourism:gallery'],
  [/^zoo$|^wildlife_park$/, 'tourism:zoo'],
  [/^aquarium$/, 'tourism:aquarium'],
  [/^(amusement_park|roller_coaster|ferris_wheel|amusement_center)$/, 'tourism:theme_park'],
  [/^water_park$/, 'leisure:water_park'],
  [/^(playground|indoor_playground)$/, 'leisure:playground'],
  [/^ski_resort$/, 'landuse:winter_sports'],
  [/^(adventure_sports_center|sports_complex|sports_activity_location)$/, 'leisure:sports_centre'],
  [/^national_park$/, 'boundary:national_park'],
  [/^(mountain_peak)$/, 'natural:peak'],
  [/^(hiking_area|state_park|nature_preserve|woods)$/, 'leisure:nature_reserve'],
  [/^(park|garden|botanical_garden|city_park|picnic_ground)$/, 'leisure:park'],
  [/^(market|farmers_market|flea_market)$/, 'amenity:marketplace'],
  [/^shopping_mall$/, 'shop:mall'],
  [/(^|_)store$|^supermarket$|^gift_shop$/, 'shop:store'],
  [/^(castle|historical_landmark|historical_place|monument|cultural_landmark|sculpture)$/, 'historic:monument'],
  [/^(church|mosque|synagogue|hindu_temple|buddhist_temple|shinto_shrine|tourist_attraction)$/, 'tourism:attraction'],
  [/^(route|street_address|intersection)$/, 'highway:street'],
  [/^(country|administrative_area_level_\d)$/, 'boundary:administrative'],
  [/^(locality|sublocality.*|neighborhood|postal_town|postal_code|colloquial_area)$/, 'place:city'],
  [/^(natural_feature|lake|river|island)$/, 'natural:feature'],
  [/^(premise|subpremise)$/, 'building:yes'],
];
/** Kinds whose name alone would land in the wrong category. */
const CATEGORY: Record<string, CategoryId> = {
  'tourism:attraction': 'sights', 'tourism:theme_park': 'experiences', 'leisure:water_park': 'experiences', 'leisure:playground': 'experiences',
  'landuse:winter_sports': 'experiences', 'leisure:sports_centre': 'experiences',
};
export function kindOf(types: string[], primary?: string | null): string {
  for (const t of [...(primary ? [primary] : []), ...types]) {
    const hit = KINDS.find(([re]) => re.test(t));
    if (hit) return hit[1];
  }
  return 'amenity:place';
}

/** Google takes one kind per search, so only searches for a single clear kind are narrowed; the rest are filtered here. */
const typeFor = (tags: string[]): string | undefined => {
  if (!tags.length) return undefined;
  if (tags.every((t) => /^tourism:(hotel|guest_house|hostel|apartment|chalet|motel|camp_site)$|^leisure:resort$/.test(t))) return 'lodging';
  if (tags.includes('amenity:restaurant')) return 'restaurant';
  if (tags.includes('natural:beach')) return 'beach';
  return undefined;
};

const FIELDS = ['id', 'displayName', 'formattedAddress', 'location', 'types', 'primaryType', 'addressComponents'];
const cache = new Map<string, Promise<SearchResult[]>>();

/** Google place search, with the same answers as the free search. The same question is only asked once per visit. */
export function searchGoogle(query: string, near: { lat: number; lng: number } | undefined, tags: string[], limit: number): Promise<SearchResult[]> {
  const type = typeFor(tags);
  const key = JSON.stringify([query.trim().toLowerCase(), near && [near.lat.toFixed(1), near.lng.toFixed(1)], type]);
  let job = cache.get(key);
  if (!job) {
    job = ask(query, near, type);
    cache.set(key, job);
    job.catch(() => cache.delete(key));
  }
  return job.then((rs) => rs.filter((r) => !tags.length || tags.some((t) => r.osm === t || r.osm?.startsWith(`${t}:`))).slice(0, limit));
}

async function ask(query: string, near: { lat: number; lng: number } | undefined, type?: string): Promise<SearchResult[]> {
  await loadGoogle();
  if (refused) throw new Error('Google turned the key down');
  const { places } = await google.maps.places.Place.searchByText({
    textQuery: query, fields: FIELDS, language: 'en', maxResultCount: 20,
    ...(near ? { locationBias: { center: near, radius: 50_000 } } : {}),
    ...(type ? { includedType: type, useStrictTypeFiltering: true } : {}),
  });
  return places.flatMap((p) => {
    if (!p.location) return [];
    const osm = kindOf(p.types ?? [], p.primaryType);
    const [k, v] = osm.split(':');
    return [{
      name: p.displayName ?? query, address: p.formattedAddress ?? '',
      lat: p.location.lat(), lng: p.location.lng(),
      category: CATEGORY[osm] ?? guessCategory(k, v), osm,
      cc: p.addressComponents?.find((a) => a.types.includes('country'))?.shortText ?? undefined,
      placeId: p.id, googleAt: Date.now(),
    }];
  });
}

/** Google lets us keep a spot for 30 days, so spots are asked for again a little before that. */
const REFRESH_AFTER = 25 * 24 * 3600_000;
export const isStale = (p: Pick<Place, 'placeId' | 'googleAt'>, now = Date.now()) => !!p.placeId && !!p.googleAt && now - p.googleAt > REFRESH_AFTER;

/** New spots and addresses for every saved Google place that's due, by Google's place id. */
export async function refreshSpots(maps: TripMap[]): Promise<Map<string, Pick<Place, 'lat' | 'lng' | 'address' | 'googleAt'>>> {
  const out = new Map<string, Pick<Place, 'lat' | 'lng' | 'address' | 'googleAt'>>();
  const due = [...new Set(maps.flatMap((m) => m.places).filter((p) => isStale(p)).map((p) => p.placeId!))];
  if (!googleOn || !due.length) return out;
  await loadGoogle();
  for (const id of due) {
    try {
      const { place } = await new google.maps.places.Place({ id, requestedLanguage: 'en' }).fetchFields({ fields: ['location', 'formattedAddress'] });
      if (place.location) out.set(id, { lat: place.location.lat(), lng: place.location.lng(), address: place.formattedAddress ?? '', googleAt: Date.now() });
    } catch { /* tried again on the next visit */ }
  }
  return out;
}
