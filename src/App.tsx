import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import MapView from './MapView';
import { CATEGORIES, KIDS, categoryById } from './categories';
import { SEARCH_WAIT, refreshSpots } from './google';
import { analyzeCaption, findCaptionPlace, googleRef, searchPlaces, type SearchResult } from './geocode';
import { daysFromTrip, planTrip, toTripDays, type PlanOptions } from './planner';
import { loadMaps, newMap, saveMaps } from './storage';
import { markMapDeleted, useSync } from './sync';
import { AccountButton } from './Account';
import { setAccount, useAccount } from './session';
import { cloudOn } from './cloud';
import type { AccountMode, CategoryId, Listing, PendingPlace, Place, SavedTrip, TripMap } from './types';
import { Itinerary, TripsPanel } from './Trips';
import { arrangeMeals } from './timeline';
import { CaptionBlock, Carousel, ConfirmPlace, CreatorHeader, PlaceDetail } from './Place';
import PlaceList from './PlaceList';
import { englishFor, keyFrames } from './reel';
import { shortcodeOf, smartGuess, teach, type LessonDraft } from './learn';
import { MapsPanel, SellPanel } from './Maps';
import { CreatorStats, LandingPage, LockedSheet, ModeSwitch, Studio, freeIds } from './Creator';
import HighlightImport from './Highlight';
import { STORE_HASH, hasStore, loadMode, loadStore, markStoreOpened, saveMode, saveStore } from './account';
import { StorePage, StoreSetup } from './Store';
import { MyMaps } from './MyMaps';
import { SalesPage } from './Sales';
import { mapPath, storeLink } from './route';
import { finishBuying, getMap, gotId, loadGot, myListings, saveGot, setInStore, setMapAddress, type MyListing } from './shop';
import { MapMenu, type MapMenuState } from './MapMenu';
import { Menu, MenuContext, type MenuProps } from './Menu';
import { BulkReview, CollectionImport, FindOnMap, batchFromHash, collectionFrom, teachBulk, toPlaces, useBulkReader, type BulkTarget, type ReelBatch } from './Bulk';

const uid = () => Math.random().toString(36).slice(2, 10);

function Icon({ d, size = 20 }: { d: string; size?: number }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <path d={d} />
    </svg>
  );
}

/** `openTrips` and `openMaps` count the times My trips and My maps were chosen on the home page. */
export default function App({ openStore = false, openTrips = 0, openMaps = 0 }: { openStore?: boolean; openTrips?: number; openMaps?: number }) {
  const [maps, setMaps] = useState<TripMap[]>(loadMaps);
  // Design 1A: two accounts in one app. Each has its own maps; creator maps are the ones you sell.
  // Only people who opened a store can switch between the two; everyone else is a traveler.
  const [storeOwner, setStoreOwner] = useState(() => hasStore(maps));
  const [mode, setModeState] = useState<AccountMode>(() => {
    if (!storeOwner) saveMode('traveler');
    return loadMode();
  });
  const inMode = (m: TripMap, md: AccountMode = mode) => !!m.creator === (md === 'creator');
  const [mapId, setMapId] = useState<string>(() => (maps.find((m) => inMode(m)) ?? maps[0]).id);
  // Maps bought or got from creators. They live beside the person's own maps and are never saved as theirs.
  const [got, setGot] = useState<TripMap[]>([]);
  const current = maps.find((m) => m.id === mapId) ?? got.find((m) => m.id === mapId) ?? maps.find((m) => inMode(m)) ?? maps[0];
  const modeMaps = maps.filter((m) => inMode(m));
  const creator = mode === 'creator';
  const places = current.places;
  /** Changes one map, wherever it's kept. */
  const change = useCallback((id: string, fn: (m: TripMap) => TripMap) => {
    const one = (ms: TripMap[]) => ms.map((m) => (m.id === id ? fn(m) : m));
    if (id.startsWith(gotId(''))) { gotDirty.current.add(id); setGot(one); } else setMaps(one);
  }, []);
  const gotDirty = useRef(new Set<string>());
  const setPlaces = useCallback((fn: (ps: Place[]) => Place[]) => {
    // What someone adds to a creator's map is marked as their own.
    change(current.id, (m) => { const places = fn(m.places); return { ...m, places: m.got ? places.map((p) => (p.own || m.places.some((x) => x.id === p.id) ? p : { ...p, own: true })) : places }; });
  }, [change, current.id]);
  const [mapMenu, setMapMenu] = useState<MapMenuState>('closed');
  const [mapsOpen, setMapsOpen] = useState(false);
  const [sellOpen, setSellOpen] = useState(false);
  const [landingOpen, setLandingOpen] = useState(false);
  // The creator's store: who they are, plus the page people see.
  const [store, setStore] = useState(() => loadStore(maps));
  const [storeOpen, setStoreOpen] = useState<'none' | 'setup' | 'page' | 'sales'>(openStore || (window.location.hash === STORE_HASH && mode === 'creator') ? (!openStore && history.state?.page === 'sales' ? 'sales' : 'setup') : 'none');
  // The buyer's view of a map for sale: free places open, the rest are lock pins.
  const [buyerView, setBuyerView] = useState(false);
  const [lockedOpen, setLockedOpen] = useState(false);
  const [hlOpen, setHlOpen] = useState(false);
  const [fitKey, setFitKey] = useState(0);
  const fitAll = () => setTimeout(() => setFitKey(Date.now()), 50);
  // Several categories can be on at once; none selected means show everything.
  const [cats, setCats] = useState<CategoryId[]>([]);
  const toggleCat = (id: CategoryId) => setCats((cs) => (cs.includes(id) ? cs.filter((c) => c !== id) : [...cs, id]));
  const [selectedId, setSelectedId] = useState<string>();
  const [center, setCenter] = useState({ lat: 48.862, lng: 2.33 });
  const [flyTo, setFlyTo] = useState<{ lat: number; lng: number; key: number; keepZoom?: boolean }>();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [panel, setPanel] = useState<'none' | 'import' | 'plan'>('none');
  // Saved trips live on the map; the open one is turned into day plans from the current places.
  const [tripId, setTripId] = useState<string>();
  const [tripsOpen, setTripsOpen] = useState(false);
  useEffect(() => { if (openTrips) setTripsOpen(true); }, [openTrips]);
  const trips = current.trips ?? [];
  const trip = trips.find((t) => t.id === tripId);
  const plan = useMemo(() => (trip ? daysFromTrip(trip, places) : undefined), [trip, places]);
  const saveTrip = (t: SavedTrip) => change(current.id, (m) => ({ ...m, trips: (m.trips ?? []).some((x) => x.id === t.id) ? (m.trips ?? []).map((x) => (x.id === t.id ? t : x)) : [...(m.trips ?? []), t] }));
  // Places you add to a trip yourself (a stop or a night's hotel) also go on the bucket list.
  const editTrip = (t: SavedTrip) => {
    const ids = (x?: SavedTrip) => (x?.days ?? []).flatMap((d) => [...d.placeIds, ...(d.stayId ? [d.stayId] : [])]);
    const before = new Set(ids((current.trips ?? []).find((x) => x.id === t.id)));
    const added = new Set(ids(t).filter((id) => !before.has(id)));
    saveTrip(t);
    if (added.size) setPlaces((ps) => ps.map((p) => (added.has(p.id) && !p.bucket ? { ...p, bucket: true } : p)));
  };
  const deleteTrip = (id: string) => { change(current.id, (m) => ({ ...m, trips: (m.trips ?? []).filter((x) => x.id !== id) })); setTripId(undefined); setActiveDay(undefined); };
  const [activeDay, setActiveDay] = useState<number>();

  useEffect(() => setStorageWarning(!saveMaps(maps)), [maps]);
  // Spots found with Google are asked for again when they're about a month old.
  useEffect(() => {
    refreshSpots(maps).then((fresh) => {
      if (fresh.size) setMaps((ms) => ms.map((m) => ({ ...m, places: m.places.map((p) => (p.placeId && p.googleAt && fresh.has(p.placeId) ? { ...p, ...fresh.get(p.placeId) } : p)) })));
    }).catch(() => {});
    // Once per visit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const { person } = useAccount();
  // ── Maps this person got from creators ──
  const [myMapsOpen, setMyMapsOpen] = useState(false);
  useEffect(() => { if (openMaps) { setTripsOpen(false); setMyMapsOpen(true); } }, [openMaps]);
  const [gotNote, setGotNote] = useState('');
  useEffect(() => {
    if (!person) return;
    let gone = false;
    (async () => {
      const q = new URLSearchParams(window.location.search);
      const paid = q.get('paid');
      let open = q.get('map') ?? undefined;
      if (paid || open || q.has('payouts')) history.replaceState(null, '', window.location.pathname + window.location.hash);
      if (q.has('payouts')) { saveMode('creator'); setModeState('creator'); setStoreOpen('setup'); }
      if (paid) {
        // Stripe confirms a card within seconds. Some ways to pay take days, and then the map opens by itself later.
        for (let i = 0; i < 4 && !open && !gone; i++) {
          if (i) await new Promise((r) => setTimeout(r, 2000));
          try { open = await finishBuying(paid); } catch (e) { setGotNote((e as Error).message); break; }
        }
        if (!open) { setGotNote((n) => n || 'Your payment is on its way. The map shows here as soon as it arrives.'); saveMode('traveler'); setModeState('traveler'); setMyMapsOpen(true); }
      }
      const list = await loadGot();
      if (gone) return;
      setGot(list);
      const m = open && list.find((x) => x.got?.listing === open);
      if (m) { saveMode('traveler'); setModeState('traveler'); setMyMapsOpen(false); setMapId(m.id); setTimeout(() => setFitKey(Date.now()), 300); }
    })().catch(() => { if (!gone) setGotNote('The maps you got didn’t load. Reload the page to try again.'); });
    return () => { gone = true; };
  }, [person?.id]);
  // Their own notes, marks and trips on those maps are saved a moment after each change.
  const [gotFailed, setGotFailed] = useState(0);
  useEffect(() => {
    if (!gotDirty.current.size) return;
    const t = setTimeout(async () => {
      const ids = [...gotDirty.current]; gotDirty.current.clear();
      for (const id of ids) { const m = got.find((x) => x.id === id); if (m) try { await saveGot(m); setGotNote(''); } catch { gotDirty.current.add(id); } }
      if (gotDirty.current.size) { setGotNote('Your last changes aren’t saved yet. We’ll try again.'); setTimeout(() => setGotFailed((n) => n + 1), 8000); }
    }, 1200);
    return () => clearTimeout(t);
  }, [got, gotFailed]);

  // ── What's in the public store ──
  const [listings, setListings] = useState<MyListing[]>([]);
  const [storeBusy, setStoreBusy] = useState<string>();
  const [storeError, setStoreError] = useState('');
  const { sync } = useAccount();
  const refreshListings = useCallback(async () => {
    const ls = await myListings();
    setListings(ls);
    // "In store" on each map says what is really there.
    const live = new Set(ls.filter((l) => l.live).map((l) => l.map));
    setMaps((ms) => (ms.some((m) => m.listing && !!m.listing.published !== live.has(m.id)) ? ms.map((m) => (m.listing && !!m.listing.published !== live.has(m.id) ? { ...m, listing: { ...m.listing, published: live.has(m.id) } } : m)) : ms));
  }, []);
  useEffect(() => { if (person && storeOwner && sync.is === 'saved' && !storeBusy) refreshListings().catch(() => {}); }, [person, storeOwner, sync, storeBusy, refreshListings]);
  const toStore = async (id: string, on: boolean) => {
    if (!cloudOn) return;
    if (!person) { setAccount({ open: 'login' }); return; }
    setStoreBusy(id); setStoreError('');
    // Let a change that was just made reach the saved copy first.
    await new Promise((r) => setTimeout(r, 50));
    try { await setInStore(id, on); } catch (e) { setStoreError((e as Error).message); }
    await refreshListings().catch(() => {});
    setStoreBusy(undefined);
  };
  const changed = !!listings.find((l) => l.map === current.id && l.live && l.changed);
  // ── The address of the store and map pages ──
  // It's the public one, so copying it from the browser shares this store or this map. #store after it opens the creator's own editing page.
  const live = listings.find((l) => l.map === current.id && l.live);
  const [handle, setHandle] = useState<string>();
  // Only once it's saved: a name still being typed, or one that's taken, isn't theirs.
  useEffect(() => { if (sync.is === 'saved') setHandle(listings.some((l) => l.live) ? store.handle : undefined); }, [sync, listings]);
  const links: Record<string, string> = handle ? Object.fromEntries(listings.filter((l) => l.live).map((l) => [l.map, window.location.origin + mapPath(handle, l.slug)])) : {};
  const page = landingOpen ? 'map' : storeOpen;
  const pageUrl = page === 'map' && live && handle ? mapPath(handle, live.slug) : page === 'page' && handle ? `/${handle}` : (handle && (page === 'setup' || page === 'sales') ? `/${handle}` : import.meta.env.BASE_URL) + STORE_HASH;
  const leaving = useRef(false);
  const after = useRef<string>();
  // These pages are one step in the browser's history: back closes them, forward opens them again.
  // My sales is a step of its own on top of My store, so back returns there.
  useEffect(() => {
    const step = history.state as { page?: string; first?: boolean; over?: boolean } | null;
    const back = (n: number) => { if (!leaving.current) { leaving.current = true; history.go(-n); } };
    if (step?.over && page !== 'sales') {
      if (page === 'none' && !step.first) back(2); // Closed from My sales: over both steps.
      else { after.current = page; back(1); }
    } else if (page === 'sales' && step?.page && !step.over) history.pushState({ page, over: true, first: step.first }, '', pageUrl);
    else if (page === 'sales' && step?.over) history.replaceState(step, '', pageUrl);
    else if (page !== 'none') {
      if (step?.page || window.location.hash === STORE_HASH) history.replaceState({ page, map: current.id, first: step?.page ? step.first : true }, '', pageUrl);
      else history.pushState({ page, map: current.id }, '', pageUrl);
    } else if (step?.page && !step.first) back(1); // Closed with a button. Step back only over a step we added ourselves.
    else if (step?.page || window.location.hash === STORE_HASH) history.replaceState(null, '', import.meta.env.BASE_URL);
  }, [page, pageUrl, current.id]);
  useEffect(() => {
    const go = () => {
      leaving.current = false;
      // Back from My sales because another page was opened: that page stays, on the step below.
      if (after.current) {
        const page = after.current; after.current = undefined;
        if (page === 'none') history.replaceState(null, '', import.meta.env.BASE_URL);
        else history.replaceState({ ...history.state, page }, '', window.location.href);
        return;
      }
      const to = history.state as { page?: 'map' | 'page' | 'setup' | 'sales'; map?: string } | null;
      if (!to?.page && window.location.hash !== STORE_HASH) { setStoreOpen('none'); setLandingOpen(false); return; }
      if (loadMode() !== 'creator') return;
      if (to?.page === 'map') { if (to.map) setMapId(to.map); setLandingOpen(true); } else { const open = to?.page ?? 'setup'; setLandingOpen(false); setStoreOpen(open); }
    };
    window.addEventListener('popstate', go);
    return () => window.removeEventListener('popstate', go);
  }, []);
  // Creators can press Buy on their own map too, and see the payment page buyers see.
  const [buying, setBuying] = useState(false);
  const [buyNote, setBuyNote] = useState('');
  useEffect(() => setBuyNote(''), [current.id, landingOpen]);
  const tryBuying = async () => {
    setBuying(true); setBuyNote('');
    try { await getMap(live!.id, false); } catch (e) { setBuyNote((e as Error).message); }
    setBuying(false);
  };
  useEffect(() => { if (!saveStore(store)) setStorageWarning(true); }, [store]);
  // Saves to the account too, once accounts are switched on and someone is signed in.
  useSync(maps, setMaps, store, setStore);
  // A store that just arrived from the account brings the Traveler / Creator switch with it.
  useEffect(() => { if (!storeOwner && hasStore(maps)) setStoreOwner(true); }, [maps, store, storeOwner]);

  const switchMap = (id: string) => {
    setMapId(id); setTripId(undefined); setActiveDay(undefined); setSelectedId(undefined); setCats([]); setKidsOnly(false); setBucketOnly(false); setMapsOpen(false);
    const m = [...maps, ...got].find((x) => x.id === id);
    // Show the area with this map's pins.
    if (m?.places.length) fitAll();
  };
  const openStoreSetup = () => { markStoreOpened(); setStoreOwner(true); setMode('creator'); setStoreOpen('setup'); };
  const createMap = (name: string) => {
    // One map without an account. The next one needs a login.
    if (cloudOn && !person && maps.some((m) => m.places.length)) { setAccount({ open: 'login' }); return; }
    const m = { ...newMap(name), ...(creator ? { creator: true } : {}) }; setMaps((ms) => [...ms, m]); switchMap(m.id); };
  const setMode = (md: AccountMode) => {
    if (md === mode) return;
    saveMode(md); setModeState(md);
    setBuyerView(false); setLandingOpen(false); setStoreOpen('none'); setLockedOpen(false); setHlOpen(false); setPending(undefined); setSellOpen(false); setMapsOpen(false);
    const next = maps.find((m) => inMode(m, md));
    if (next) switchMap(next.id);
    else {
      const m = { ...newMap(md === 'creator' ? 'My first map' : 'My map'), ...(md === 'creator' ? { creator: true } : {}) };
      setMaps((ms) => [...ms, m]); setMapId(m.id); setTripId(undefined); setActiveDay(undefined); setSelectedId(undefined); setCats([]);
    }
  };
  // "Add a highlight" adds to the creator map you're on; "New map" in the map menu starts a fresh one.
  const [hlExisting, setHlExisting] = useState(false);
  const startHighlight = () => {
    const onMap = current.creator;
    if (!onMap) {
      const m = { ...newMap(''), creator: true };
      setMaps((ms) => [...ms, m]); setMapId(m.id);
    }
    setHlExisting(!!onMap && !!current.name.trim());
    setTripId(undefined); setActiveDay(undefined); setSelectedId(undefined); setCats([]);
    setBuyerView(false); setLandingOpen(false); setStoreOpen('none'); setPending(undefined); setHlOpen(true);
  };
  const addStories = (placeId: string, ids: string[], thumb?: string) => setPlaces((ps) => ps.map((p) => (p.id === placeId
    ? { ...p, stories: [...(p.stories ?? []), ...ids.filter((x) => !p.stories?.includes(x))], photos: p.photos?.length || !thumb ? p.photos : [thumb] }
    : p)));
  const free = useMemo(() => freeIds(current), [current]);
  const creatorName = store.name.trim() || current.listing?.creatorName || 'Creator';
  const badge = useMemo(() => ({ avatar: store.avatar, letter: creatorName.replace('@', '')[0]?.toUpperCase() ?? 'C' }), [creatorName, store.avatar]);
  const renameMap = (id: string, name: string) => setMaps((ms) => ms.map((m) => (m.id === id ? { ...m, name } : m)));
  const deleteMap = (id: string) => {
    markMapDeleted(id);
    const rest = maps.filter((m) => m.id !== id);
    const own = rest.filter((m) => inMode(m));
    const next = own.length ? rest : [...rest, { ...newMap(creator ? 'My first map' : 'My map'), ...(creator ? { creator: true } : {}) }];
    setMaps(next);
    if (id === current.id) switchMap(next.filter((m) => inMode(m))[0].id);
  };
  const saveListing = (l: Listing) => setMaps((ms) => ms.map((m) => (m.id === current.id ? { ...m, listing: l } : m)));
  const togglePublished = (id: string, on: boolean) => {
    if (cloudOn) { toStore(id, on); return; }
    setMaps((ms) => ms.map((m) => (m.id === id && m.listing ? { ...m, listing: { ...m.listing, published: on } } : m)));
  };

  // Debounced place search
  useEffect(() => {
    const q = query.trim();
    if (q.length < 3 || /instagram\.com/.test(q)) { setResults([]); return; }
    const t = setTimeout(async () => {
      setSearching(true); setSearchError('');
      try { setResults(await searchPlaces(q, center)); } catch { setSearchError('Search is unavailable right now.'); }
      setSearching(false);
    }, SEARCH_WAIT);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: places.length };
    places.forEach((p) => { c[p.category] = (c[p.category] ?? 0) + 1; });
    return c;
  }, [places]);

  const [kidsOnly, setKidsOnly] = useState(false);
  const [bucketOnly, setBucketOnly] = useState(false);
  const visible = places.filter((p) => (!cats.length || cats.includes(p.category)) && (!kidsOnly || p.kids) && (!bucketOnly || p.bucket));
  const bucketCount = places.filter((p) => p.bucket).length;
  const selected = places.find((p) => p.id === selectedId);
  const cardsRef = useRef<HTMLDivElement>(null);

  const select = useCallback((id: string) => {
    setSelectedId(id);
    const p = places.find((x) => x.id === id);
    // Keep the zoom so the other pins stay in view; only pan if the pin would be hidden.
    if (p) setFlyTo({ lat: p.lat, lng: p.lng, key: Date.now(), keepZoom: true });
    requestAnimationFrame(() => cardsRef.current?.querySelector(`[data-id="${id}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }));
  }, [places]);

  // Option A: a chosen result is previewed on the map first; it's saved only on "Add to map".
  const [pending, setPending] = useState<PendingPlace>();
  const [storageWarning, setStorageWarning] = useState(false);
  // The app's first guess for a reel pin, sent back as a lesson when the user confirms, fixes or turns it down.
  const lessonRef = useRef<LessonDraft>();
  // After "Not this one" on a reel pin, the next place added by search within 3 minutes is taken as the right answer.
  const correction = useRef<{ draft: LessonDraft; timer: number }>();
  const settleCorrection = (final?: PendingPlace) => {
    const c = correction.current;
    if (!c) return;
    clearTimeout(c.timer);
    correction.current = undefined;
    teach(c.draft, final);
  };
  useEffect(() => {
    const flush = () => settleCorrection();
    window.addEventListener('pagehide', flush);
    return () => window.removeEventListener('pagehide', flush);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const rejectReelPin = () => {
    const draft = lessonRef.current;
    lessonRef.current = undefined;
    if (!draft) return;
    settleCorrection();
    correction.current = { draft, timer: window.setTimeout(() => settleCorrection(), 180_000) };
  };
  const preview = (r: SearchResult, extra: Partial<PendingPlace> = {}) => {
    if (extra.source !== 'reel') lessonRef.current = undefined;
    setPending({ name: r.name, lat: r.lat, lng: r.lng, address: r.address, ...googleRef(r), category: r.category, source: 'search', photos: [], ...extra });
    setTripId(undefined); setSelectedId(undefined);
    setQuery(''); setResults([]);
    setFlyTo({ lat: r.lat, lng: r.lng, key: Date.now() });
  };
  const confirmPending = () => {
    if (!pending) return;
    const p: Place = { ...pending, id: uid() };
    if (lessonRef.current && pending.source === 'reel') teach(lessonRef.current, pending);
    else if (pending.source === 'search') settleCorrection(pending);
    lessonRef.current = undefined;
    setPlaces((ps) => [...ps, p]);
    setPending(undefined);
    setCats((cs) => (cs.length && !cs.includes(p.category) ? [...cs, p.category] : cs));
    setSelectedId(p.id);
  };

  // Many reels at once (a saved collection sent by the bookmark), reviewed on the map.
  const [batch, setBatch] = useState<ReelBatch>();
  const [sentElsewhere, setSentElsewhere] = useState(false);
  const [bulkFocus, setBulkFocus] = useState<string>();
  const bulkReader = useBulkReader(batch, center);
  useEffect(() => {
    const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('travel-maps-import') : undefined;
    // A tab that's waiting for the collection (Import reel is open) takes the reels.
    if (channel) channel.onmessage = (e) => {
      if (e.data?.type === 'batch' && (window as unknown as { __tmWaiting?: boolean }).__tmWaiting) {
        channel.postMessage({ type: 'taken', id: e.data.id });
        setPanel('none'); setPending(undefined); setTripId(undefined); setSelectedId(undefined);
        setBatch(e.data.batch);
      }
    };
    const take = () => {
      const b = batchFromHash(window.location.hash);
      if (!b) return;
      history.replaceState(null, '', window.location.pathname + window.location.search);
      if (!channel) { setBatch(b); return; }
      const id = Math.random().toString(36).slice(2);
      let taken = false;
      const listen = (e: MessageEvent) => { if (e.data?.type === 'taken' && e.data.id === id) taken = true; };
      channel.addEventListener('message', listen);
      channel.postMessage({ type: 'batch', id, batch: b });
      setTimeout(() => {
        channel.removeEventListener('message', listen);
        if (taken) { setSentElsewhere(true); window.close(); } else setBatch(b);
      }, 500);
    };
    take();
    window.addEventListener('hashchange', take);
    return () => { window.removeEventListener('hashchange', take); channel?.close(); };
  }, []);
  const bulkPins = useMemo(() => bulkReader.places.map((p) => {
    const m = p.matches[p.choice];
    return { key: p.key, lat: m.lat, lng: m.lng, category: p.category ?? m.category, sure: p.sure || p.matches.length === 1, keep: p.keep, name: m.name };
  }), [bulkReader.places]);
  // Where the reviewed places go. Starts on a map with the collection's name, or a new map named after it.
  const [bulkTarget, setBulkTarget] = useState<BulkTarget>({ newName: 'Imported reels' });
  useEffect(() => {
    if (!batch) return;
    const same = maps.find((m) => m.name.trim().toLowerCase() === batch.name.trim().toLowerCase());
    setBulkTarget(same ? { mapId: same.id } : { newName: batch.name });
    // Only when a new collection arrives, not on every map change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [batch]);
  // Fly to the reel's place when one is opened (also right after a place is added by hand).
  useEffect(() => {
    const p = bulkFocus ? bulkPins.find((x) => x.key === bulkFocus) : undefined;
    if (p) setFlyTo({ lat: p.lat, lng: p.lng, key: Date.now() });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bulkFocus]);
  const addBulk = () => {
    const add = toPlaces(bulkReader.places, bulkReader.reels, uid);
    teachBulk(bulkReader.places, bulkReader.reels);
    const t = bulkTarget;
    let id: string;
    if ('newName' in t) {
      const m = newMap(t.newName, add);
      id = m.id;
      setMaps((ms) => [...ms, m]);
    } else {
      id = t.mapId;
      setMaps((ms) => ms.map((m) => (m.id === id ? { ...m, places: [...m.places, ...add] } : m)));
    }
    setMapId(id); setTripId(undefined); setActiveDay(undefined); setSelectedId(undefined);
    setBatch(undefined); setBulkFocus(undefined); setCats([]);
    if (add[0]) setFlyTo({ lat: add[0].lat, lng: add[0].lng, key: Date.now() });
  };

  const update = (id: string, patch: Partial<Place>) => setPlaces((ps) => ps.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  const remove = (id: string) => { setPlaces((ps) => ps.filter((p) => p.id !== id)); setSelectedId(undefined); setTripId(undefined); };

  // Whenever the set of pins changes (open the app, switch map, filter, open or close a trip), zoom to fit them all.
  useEffect(() => { fitAll(); }, [mapId, cats, kidsOnly, bucketOnly, tripId, buyerView]);
  const mapPlaces = plan
    ? [...plan.flatMap((d) => d.places), ...plan.map((d) => d.stay).filter((h, i, a): h is Place => !!h && a.indexOf(h) === i)]
    : visible;

  const menu: MenuProps = {
    active: myMapsOpen ? 'map' : page !== 'none' || (!creator && (tripsOpen || !!plan)) ? 'mine' : 'map',
    creator,
    onMap: () => { setStoreOpen('none'); setLandingOpen(false); setTripsOpen(false); setMyMapsOpen(!creator); setTripId(undefined); setActiveDay(undefined); setSelectedId(undefined); setPanel('none'); },
    onMine: () => { if (creator) { setLandingOpen(false); setStoreOpen('setup'); } else { setPanel('none'); setMyMapsOpen(false); setTripsOpen(true); } },
  };

  return (
    <MenuContext.Provider value={menu}>
    <div className="app">
      <header className={'top' + (creator ? ' top--creator' : '')}>
        <div className="top__row">
          <a className="brand" href="#welcome">Travel Maps</a>
          <Menu place="top" {...menu} />
          {storeOwner && <ModeSwitch mode={mode} onChange={setMode} />}
          <MapMenu maps={modeMaps} current={current} open={mapMenu} onOpen={setMapMenu} onSwitch={switchMap} onCreate={createMap} onManage={() => setMapsOpen(true)} />
          <div className="search">
            <label htmlFor="q" className="sr-only">Search a place</label>
            <input
              id="q" value={query} onChange={(e) => setQuery(e.target.value)}
              placeholder="Search place to add" autoComplete="off"
            />
            {(results.length > 0 || searching || searchError) && (
              <ul className="results" role="listbox" aria-label="Search results">
                {searching && <li className="results__hint">Searching…</li>}
                {searchError && <li className="results__hint">{searchError}</li>}
                {results.map((r, i) => {
                  const c = categoryById(r.category);
                  return (
                    <li key={i}>
                      <button className="result" onClick={() => preview(r)}>
                        <span className="dot" style={{ background: c.color }} />
                        <span className="result__text"><strong>{r.name}</strong><small>{r.address || c.label}</small></span>
                        <span className="result__add">Show on map</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
          {creator ? (
            <button className="btn btn--primary" onClick={startHighlight}><span className="hide-sm">Add a highlight</span><span className="only-sm">Highlight</span></button>
          ) : <>
            <button className="btn" onClick={() => setPanel('import')}>Add a reel</button>
            <button className="btn btn--primary hide-sm" onClick={() => { setTripId(undefined); setPanel('plan'); }} disabled={!places.length}>Plan my trip</button>
          </>}
          <AccountButton storeOwner={storeOwner} onStore={openStoreSetup} />
        </div>
        {creator && <CreatorStats map={current} />}
        {places.length > 0 && <nav className="cats" aria-label="Categories">
          <button className={'cat cat--all' + (!cats.length && !kidsOnly && !bucketOnly ? ' cat--on' : '')} onClick={() => { setCats([]); setKidsOnly(false); setBucketOnly(false); }} aria-pressed={!cats.length && !kidsOnly && !bucketOnly}>
            All
          </button>
          {CATEGORIES.filter((c) => counts[c.id] || cats.includes(c.id)).map((c) => (
            <button key={c.id} className={'cat' + (cats.includes(c.id) ? ' cat--on' : '')} onClick={() => { toggleCat(c.id); setTripId(undefined); }} aria-pressed={cats.includes(c.id)}>
              <span className={'cat__icon cat__icon--solid' + (cats.length && !cats.includes(c.id) ? ' cat__icon--faded' : '')} style={{ background: c.color }}><Icon d={c.icon} /></span>
              {c.label}
            </button>
          ))}
          {(kidsOnly || places.some((p) => p.kids)) && <button className={'cat' + (kidsOnly ? ' cat--on' : '')} onClick={() => { setKidsOnly((k) => !k); setTripId(undefined); }} aria-pressed={kidsOnly}>
            <span className="cat__icon cat__icon--solid cat__icon--kids">{KIDS.text}</span>
            Kids friendly
          </button>}
          {(bucketOnly || bucketCount > 0) && <button className={'cat' + (bucketOnly ? ' cat--on' : '')} onClick={() => { setBucketOnly((k) => !k); setTripId(undefined); }} aria-pressed={bucketOnly}>
            <span className="cat__icon cat__icon--solid cat__icon--bucket"><Icon d="M6 3h12v18l-6-4-6 4z" /></span>
            Bucket list
          </button>}
        </nav>}
      </header>

      <main className={'stage' + (!plan && !pending && !batch && !hlOpen && (visible.length > 0 || creator) ? ' stage--list' : '') + (hlOpen ? ' stage--hl' : '')}>
        <MapView places={batch ? [] : buyerView ? places : mapPlaces}
          lockMode={buyerView ? 'preview' : creator && current.listing ? 'creator' : undefined} freeSet={buyerView || (creator && current.listing) ? free : undefined}
          onLocked={() => { setSelectedId(undefined); setLockedOpen(true); }} creatorBadge={buyerView ? badge : undefined} fitKey={fitKey} selectedId={selectedId} onSelect={select} onCenterChange={setCenter} plan={plan} activeDay={activeDay} flyTo={flyTo}
          preview={pending} onPreviewMove={(lat, lng) => setPending((p) => (p ? { ...p, lat, lng, googleAt: undefined } : p))}
          bulk={batch ? bulkPins : undefined} bulkFocus={bulkFocus} onBulkSelect={setBulkFocus}
          onBulkMove={(key, lat, lng) => bulkReader.setPlaces((ps) => ps.map((p) => {
            if (p.key !== key) return p;
            const m = p.matches[p.choice];
            const moved = { ...m, lat, lng, googleAt: undefined, address: m.address.replace(/ · pin moved$/, '') + ' · pin moved' };
            return { ...p, matches: p.matches.map((x, i) => (i === p.choice ? moved : x)), sure: true, keep: true, far: false, firstGuess: p.firstGuess ?? m };
          }))} />
        {sentElsewhere && <div className="toast" role="status">Sent the reels to your other Travel Maps tab. You can close this one.</div>}
        {batch && (
          <BulkReview batch={batch} reels={bulkReader.reels} places={bulkReader.places} setPlaces={bulkReader.setPlaces} setReels={bulkReader.setReels}
            focus={bulkFocus}
            onFocus={setBulkFocus} near={center}
            maps={maps.map((m) => ({ id: m.id, name: m.name, count: m.places.length }))} target={bulkTarget} onTarget={setBulkTarget}
            onAdd={addBulk} onClose={() => { setBatch(undefined); setBulkFocus(undefined); }} />
        )}
        {storageWarning && <div className="toast" role="status">This browser is full, so new changes may not be saved. Remove some photos.</div>}
        {pending && !hlOpen && <ConfirmPlace pending={pending} onChange={setPending} onCancel={() => { rejectReelPin(); setPending(undefined); }} onAdd={confirmPending} />}

        {buyerView && (
          <div className="buyerbar" role="status">
            <span><strong>Preview</strong><span className="hide-sm"> · what buyers see</span></span>
            <button className="btn btn--small" onClick={() => { setBuyerView(false); setLandingOpen(true); }}>Map page</button>
            <button className="btn btn--small btn--dark" onClick={() => { setBuyerView(false); setLockedOpen(false); }}>Exit preview</button>
          </div>
        )}
        {buyerView && lockedOpen && current.listing && <LockedSheet map={current} onUnlock={() => { setLockedOpen(false); setBuyerView(false); setLandingOpen(true); }} onClose={() => setLockedOpen(false)} />}
        {hlOpen && (
          <HighlightImport mapName={current.name} onRename={(n) => renameMap(current.id, n)} places={places} near={center}
            pending={pending} onPending={setPending}
            onPreview={(r) => { setPending({ name: r.name, lat: r.lat, lng: r.lng, address: r.address, ...googleRef(r), category: r.category, source: 'search', photos: [] }); setFlyTo({ lat: r.lat, lng: r.lng, key: Date.now() }); }}
            onAddPlace={(p) => { setPlaces((ps) => [...ps, { ...p, id: uid() }]); setPending(undefined); fitAll(); }}
            onAddStories={addStories} existing={hlExisting}
            onClose={() => { setHlOpen(false); fitAll(); if (!current.name.trim()) renameMap(current.id, 'Highlight map'); }} />
        )}

        {!plan && !pending && !batch && !buyerView && !hlOpen && !creator && (
          <div className="fabs">
            <button className="fab" onClick={() => setPanel('plan')} disabled={!places.length}>Plan my trip</button>
          </div>
        )}

        {!plan && !pending && !batch && !hlOpen && (visible.length > 0 || creator) && (
          <PlaceList mapId={current.id} title={current.name} onRename={buyerView || current.got ? undefined : (name) => renameMap(current.id, name)} places={buyerView ? visible.filter((p) => free.has(p.id)) : visible} selectedId={selectedId} onSelect={select} listRef={cardsRef}
            onBucket={buyerView || creator ? undefined : (id) => setPlaces((ps) => ps.map((p) => (p.id === id ? { ...p, bucket: !p.bucket } : p)))}
            lockedCount={buyerView ? visible.filter((p) => !free.has(p.id)).length : 0} onLocked={() => { setSelectedId(undefined); setLockedOpen(true); }}
            header={creator && !buyerView ? (
              <Studio maps={modeMaps} currentId={current.id} onOpen={switchMap}
                update={changed || (storeError && current.creator) ? (
                  <div className="studio__update">
                    <span>{storeError ? <span role="alert">{storeError}</span> : <><strong>You changed this map</strong><small>Buyers still see the old one.</small></>}</span>
                    <button className="btn btn--small btn--primary" disabled={!!storeBusy} onClick={() => toStore(current.id, true)}>{storeBusy ? 'Publishing…' : 'Publish update'}</button>
                  </div>
                ) : undefined} onSell={() => setSellOpen(true)} onLanding={() => setLandingOpen(true)} onPreview={() => { setBuyerView(true); setSelectedId(undefined); fitAll(); }} />
            ) : undefined} />
        )}
        {!plan && visible.length === 0 && !creator && <div className="empty">{kidsOnly && !cats.length ? 'No kids friendly places yet.' : cats.length ? `No ${cats.map((c) => categoryById(c).label.toLowerCase()).join(' or ')} places yet.` : bucketOnly ? 'Your bucket list is empty.' : 'No places yet. Search for one or add a reel.'}</div>}


        {panel === 'plan' && !plan && (
          <PlanForm
            places={places}
            onCancel={() => setPanel('none')}
            onPlan={(o, fromBucket) => {
              // Bucket list: plan from those places, and keep saved hotels available for the nights.
              const pool = fromBucket ? places.filter((p) => p.bucket || p.category === 'stay') : places;
              const r0 = planTrip(pool, o);
              const r = { ...r0, days: r0.days.map((d) => ({ ...d, places: arrangeMeals(d.places) })) };
              const t: SavedTrip = {
                id: uid(), createdAt: new Date().toISOString(), maxDriveHours: o.maxDriveHours,
                name: `Trip ${trips.length + 1} · ${o.nights} ${o.nights === 1 ? 'night' : 'nights'}`,
                days: toTripDays(r.days, places, o.nights + 1),
              };
              saveTrip(t); setTripId(t.id); setActiveDay(1); setPanel('none'); setSelectedId(undefined);
            }}
          />
        )}

        {plan && trip && (
          <Itinerary
            key={trip.id}
            trip={trip} days={plan} places={places}
            activeDay={activeDay} onActiveDay={setActiveDay}
            onChange={editTrip}
            onClose={() => { setTripId(undefined); setActiveDay(undefined); }}
            onDelete={() => deleteTrip(trip.id)}
            onSelectPlace={select}
            onAddHotel={(h) => {
              const id = uid();
              setPlaces((ps) => [...ps, { id, name: h.name, lat: h.lat, lng: h.lng, address: h.address, ...googleRef(h), category: 'stay', source: 'search', photos: [] }]);
              return id;
            }}
          />
        )}
        {/* The place card opens from the map or the list, and also over an open itinerary (pin or stop clicked). */}
        {selected && !pending && (
          <PlaceDetail key={selected.id} place={selected} readOnly={buyerView || (!!current.got && !selected.own)} got={!!current.got && !selected.own} selling={creator && !buyerView} creatorName={current.creator ? creatorName : selected.own ? undefined : current.got?.by} onUpdate={(patch) => update(selected.id, patch)} onRemove={() => remove(selected.id)} onClose={() => setSelectedId(undefined)} />
        )}
        {tripsOpen && (
          <TripsPanel
            trips={trips}
            onOpen={(id) => { setTripId(id); setActiveDay(1); setTripsOpen(false); setSelectedId(undefined); }}
            onNew={() => { setTripsOpen(false); setPanel('plan'); }}
            onClose={() => setTripsOpen(false)}
          />
        )}

        {mapsOpen && (
          <MapsPanel
            maps={modeMaps} currentId={current.id} creator={creator}
            onSwitch={switchMap} onCreate={createMap} onRename={renameMap} onDelete={deleteMap}
            onSell={() => { setMapsOpen(false); if (creator) setSellOpen(true); else openStoreSetup(); }}
            onClose={() => setMapsOpen(false)}
          />
        )}
        {myMapsOpen && !creator && <MyMaps maps={modeMaps} got={got} note={gotNote} onOpen={(id) => { setMyMapsOpen(false); switchMap(id); }} bar={<AccountButton storeOwner={storeOwner} onStore={openStoreSetup} />} />}
        {!myMapsOpen && gotNote && <div className="toast" role="status">{gotNote}</div>}
        {storeOpen === 'setup' && (
          <StoreSetup store={store} maps={modeMaps} onChange={setStore} busy={storeBusy} error={storeError} link={handle && storeLink(handle)} mapLinks={links}
            onEditMap={(id) => {
              switchMap(id);
              if ((maps.find((m) => m.id === id)?.places.length ?? 0) < 3) setStoreOpen('none'); else setSellOpen(true);
            }}
            onToggle={togglePublished} onNewMap={() => { setStoreOpen('none'); setMapMenu('new'); }}
            onSee={() => setStoreOpen('page')} onSales={() => setStoreOpen('sales')}
            onAddress={async (id, end) => { const slug = await setMapAddress(id, end); setListings((ls) => ls.map((l) => (l.map === id ? { ...l, slug } : l))); }} />
        )}
        {storeOpen === 'sales' && <SalesPage maps={maps} />}
        {storeOpen === 'page' && (
          <StorePage store={store} maps={modeMaps} link={handle && storeLink(handle)} onOpen={(id) => { switchMap(id); setLandingOpen(true); }}
            onEdit={() => setStoreOpen('setup')} />
        )}
        {sellOpen && (
          <SellPanel
            key={current.id} map={current} storeName={store.name.trim()}
            onSave={(l, open) => { saveListing(l); if (l.price > 0) setPlaces((ps) => ps.map((p) => (!!p.free === open.has(p.id) ? p : { ...p, free: open.has(p.id) || undefined }))); if (!store.name.trim()) setStore((s) => ({ ...s, name: l.creatorName }));
              // The page is saved: put it in the store, take it out, or show buyers the new price and text.
              if (cloudOn && l.published !== undefined && (l.published || current.listing?.published)) toStore(current.id, l.published); }}
            onPreview={() => { setSellOpen(false); setLandingOpen(true); }}
            onClose={() => setSellOpen(false)}
          />
        )}
        {landingOpen && current.listing && (
          <LandingPage map={current} profile={{ ...store, name: creatorName }}
            onPreview={() => { setLandingOpen(false); setStoreOpen('none'); setBuyerView(true); setSelectedId(undefined); setPending(undefined); fitAll(); }}
            onEdit={creator ? () => { setLandingOpen(false); setSellOpen(true); } : undefined}
            link={links[current.id]} onGet={live && current.listing.price > 0 ? tryBuying : undefined} busy={buying}
            note={buyNote || (!cloudOn ? undefined : !live ? 'Turn this map on in My store so people can get it.' : current.listing.price > 0 ? undefined : 'This works for visitors. The map is already yours.')}
            onClose={() => setLandingOpen(false)} />
        )}

        {panel === 'import' && (
          <ImportReel
            near={center}
            onClose={() => setPanel('none')}
            onAdd={(r, url, reel, photos, note, later, lesson) => {
              setPanel('none');
              lessonRef.current = lesson;
              preview(r, { source: 'reel', reelUrl: url, reel, photos, note: note || undefined });
              // Key frames keep arriving after the pin is shown: add them to the card if it's still open.
              later?.then((f) => f.length && setPending((p) => (p && p.reelUrl === url ? { ...p, photos: [...(p.photos ?? []), ...f.filter((x) => !p.photos?.includes(x))].slice(0, 10) } : p))).catch(() => {});
            }}
          />
        )}
      </main>
      <Menu place="bottom" {...menu} />
    </div>
    </MenuContext.Provider>
  );
}

function PlanForm({ places, onPlan, onCancel }: { places: Place[]; onPlan: (o: PlanOptions, fromBucket: boolean) => void; onCancel: () => void }) {
  const bucket = places.filter((p) => p.bucket);
  const [fromBucket, setFromBucket] = useState(bucket.length > 0);
  const [nights, setNights] = useState(3);
  const [drive, setDrive] = useState(2);
  const [pace, setPace] = useState<PlanOptions['pace']>('balanced');
  const [onlyMustSee, setOnlyMustSee] = useState(false);
  return (
    <div className="sheet" role="dialog" aria-label="Plan a trip">
      <h2>Plan my trip</h2>
      {bucket.length > 0 ? (
        <>
          <div className="bucket__from" role="radiogroup" aria-label="Plan from">
            <label><input type="radio" checked={fromBucket} onChange={() => setFromBucket(true)} /> Bucket list ({bucket.length})</label>
            <label><input type="radio" checked={!fromBucket} onChange={() => setFromBucket(false)} /> All places ({places.length})</label>
          </div>
          {fromBucket && (
            <div className="bucket">
              {bucket.map((p) => {
                const c = categoryById(p.category);
                return (
                  <div key={p.id} className="bucket__row">
                    <span className="bucket__dot" style={{ background: c.color }}><Icon d={c.icon} /></span>
                    {p.name}
                    <span className={'bucket__tag' + (p.mustSee ? ' bucket__tag--must' : '')}>{p.category === 'stay' ? 'Hotel' : p.mustSee ? 'Must do' : p.ifTime ? 'If you have time' : c.label}</span>
                  </div>
                );
              })}
            </div>
          )}
        </>
      ) : null}
      <div className="grid2">
        <label className="field">Nights
          <input type="number" min={0} max={30} value={nights} onChange={(e) => setNights(Math.max(0, Number(e.target.value)))} />
        </label>
        <label className="field">Driving per day: up to {drive} h
          <input type="range" min={0.5} max={6} step={0.5} value={drive} onChange={(e) => setDrive(Number(e.target.value))} />
        </label>
      </div>
      <fieldset className="pace">
        <legend>Pace</legend>
        {(['relaxed', 'balanced', 'packed'] as const).map((p) => (
          <label key={p} className={'pill' + (pace === p ? ' pill--on' : '')}>
            <input type="radio" name="pace" value={p} checked={pace === p} onChange={() => setPace(p)} /> {p[0].toUpperCase() + p.slice(1)}
          </label>
        ))}
      </fieldset>
      <label className="check"><input type="checkbox" checked={onlyMustSee} onChange={(e) => setOnlyMustSee(e.target.checked)} /> Only must-do places</label>
      <div className="row">
        <button className="btn btn--ghost" onClick={onCancel}>Cancel</button>
        <button className="btn btn--primary" onClick={() => onPlan({ nights, maxDriveHours: drive, pace, onlyMustSee }, fromBucket && bucket.length > 0)}>Get my plan</button>
      </div>
    </div>
  );
}

const API_BASE = (import.meta.env.VITE_API_BASE as string | undefined) ?? '';
const isReelLink = (u: string) => /instagram\.com\/(?:[\w.]+\/)?(?:reels?|p|tv)\/[\w-]{5,}/i.test(u);

type ReelInfo = NonNullable<Place['reel']>;

function ImportReel({ near, onClose, onAdd }: { near: { lat: number; lng: number }; onClose: () => void; onAdd: (r: SearchResult, url: string, reel: ReelInfo, photos: string[], note: string, later?: Promise<string[]>, lesson?: LessonDraft) => void }) {
  const [url, setUrl] = useState('');
  const [reel, setReel] = useState<ReelInfo>({});
  const [images, setImages] = useState<string[]>([]);
  const [frames, setFrames] = useState<string[]>([]);
  const [framesState, setFramesState] = useState<'none' | 'loading' | 'done' | 'failed'>('none');
  const [note, setNote] = useState('');
  const [status, setStatus] = useState<'idle' | 'reading' | 'read' | 'failed'>('idle');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [found, setFound] = useState<{ phrase: string; matches: SearchResult[] }[]>();
  const [added, setAdded] = useState<Set<string>>(new Set());
  // What a pick from the list is compared with: the first suggestion and how it was found.
  const lessonBase = useRef<LessonDraft>();
  const caption = reel.caption ?? '';
  const collection = collectionFrom(url);
  // While a collection link is showing, this tab takes the reels the bookmark sends back.
  useEffect(() => {
    const w = window as unknown as { __tmWaiting?: boolean };
    w.__tmWaiting = !!collection;
    return () => { w.__tmWaiting = false; };
  }, [!!collection]);

  const framesRef = useRef<Promise<string[]>>();
  const infoRef = useRef<{ reel: ReelInfo; images: string[]; note: string }>({ reel: {}, images: [], note: '' });
  infoRef.current = { reel, images, note };

  const findPlaces = async (text: string, auto = false) => {
    setBusy(true);
    const out: { phrase: string; matches: SearchResult[] }[] = [];
    const how: { sure: boolean; weak: boolean }[] = [];
    // The learned guess (shared memory, then Claude) runs alongside the caption rules.
    const code = shortcodeOf(url.trim());
    const start = infoRef.current;
    const smartP = code
      ? smartGuess({ code, caption: text, author: start.reel.author, images: start.images }, near).catch(() => undefined)
      : Promise.resolve(undefined);
    const english = await englishFor(text);
    for (const p of analyzeCaption(text, english)) {
      const phrase = p.from === 'pin' ? `📍 ${p.query}${p.area ? `, ${p.area}` : ''}` : p.query;
      // One confident match (right kind of place) is shown alone; otherwise the top 3.
      try {
        const f = await findCaptionPlace(p, near);
        how.push({ sure: f.confident, weak: p.from === 'name' || p.from === 'hashtag' });
        out.push({ phrase, matches: f.results.slice(0, f.confident ? 1 : 3) });
      } catch { how.push({ sure: false, weak: true }); out.push({ phrase, matches: [] }); }
    }
    // The reel is about one place and we're sure which: put it on the map right away (with its key frames).
    // With a pin or "at X": that one place, if it's the only one. With only loose guesses (names in a caption
    // written in another script): the first one that matched clearly; the caption names its subject first.
    const strong = out.filter((_, i) => !how[i].weak);
    const sureOne = strong.length
      ? (strong.length === 1 && how[out.indexOf(strong[0])].sure ? strong[0] : undefined)
      : out.find((_, i) => how[i].sure);
    const smart = await smartP;
    const draft = (method: LessonDraft['method'], guess?: SearchResult): LessonDraft | undefined => code ? {
      shortcode: code, author: infoRef.current.reel.author, caption: text, captionEn: english,
      cover: infoRef.current.images[0], method, guess, ai: smart?.ai,
    } : undefined;
    // A reel people already confirmed, or one Claude is sure about, goes on the map right away.
    if (auto && smart?.sure && smart.results[0]) {
      const info = infoRef.current;
      setBusy(false);
      onAdd(smart.results[0], url.trim(), info.reel, info.images.slice(0, 10), info.note, framesRef.current, draft(smart.method, smart.results[0]));
      return;
    }
    if (auto && sureOne) {
      // Show the pin right away; the key frames join the card as soon as they're ready.
      const info = infoRef.current;
      setBusy(false);
      onAdd(sureOne.matches[0], url.trim(), info.reel, info.images.slice(0, 10), info.note, framesRef.current, draft('rules', sureOne.matches[0]));
      return;
    }
    // Otherwise the list, with the learned guess first when there is one.
    if (smart?.results.length && !out.some((f) => f.matches.some((m) => m.lat === smart.results[0].lat && m.lng === smart.results[0].lng))) {
      out.unshift({ phrase: smart.results[0].name, matches: smart.results });
    }
    const first = out.find((f) => f.matches.length);
    lessonBase.current = draft(first && smart?.results.includes(first.matches[0]) ? smart.method : first ? 'rules' : 'none', first?.matches[0]);
    setFound(out);
    setBusy(false);
  };

  // Read the reel automatically as soon as a link is pasted: caption, creator, cover, key frames.
  useEffect(() => {
    const link = url.trim();
    setFound(undefined); setFrames([]); setFramesState('none');
    if (!isReelLink(link)) { setStatus('idle'); setError(''); return; }
    let cancelled = false;
    const t = setTimeout(async () => {
      setStatus('reading'); setError('');
      try {
        const r = await fetch(`${API_BASE}/api/reel?url=${encodeURIComponent(link)}`);
        const data = await r.json().catch(() => ({}));
        if (cancelled) return;
        if (!r.ok || !data.caption) throw new Error(data.error || 'Couldn’t read this reel automatically.');
        setReel({ caption: data.caption, author: data.author, authorName: data.authorName, avatar: data.avatar });
        setImages(Array.isArray(data.images) ? data.images : []);
        setStatus('read');
        framesRef.current = undefined;
        if (data.video) {
          setFramesState('loading');
          framesRef.current = keyFrames(data.video, 8);
          framesRef.current.then((f) => { if (!cancelled) { setFrames(f); setFramesState(f.length ? 'done' : 'failed'); } })
            .catch(() => { if (!cancelled) setFramesState('failed'); });
        }
        infoRef.current = { reel: { caption: data.caption, author: data.author, authorName: data.authorName, avatar: data.avatar }, images: Array.isArray(data.images) ? data.images : [], note: '' };
        findPlaces(data.caption, true);
      } catch (e) {
        if (cancelled) return;
        setStatus('failed');
        setError(e instanceof Error && !/Unexpected|JSON|fetch/i.test(e.message) ? e.message : 'Couldn’t read this reel automatically.');
      }
    }, 300);
    return () => { cancelled = true; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url]);

  const gallery = [...images, ...frames];

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" role="dialog" aria-label="Add a reel" onClick={(e) => e.stopPropagation()}>
        <div className="modal__head">
          <h2>Add a reel</h2>
          <button className="icon-btn" aria-label="Close" onClick={onClose}><Icon d="M6 6l12 12M18 6L6 18" /></button>
        </div>
        <label className="field">Paste a link to a reel or a saved collection
          <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://www.instagram.com/reel/…" autoFocus />
        </label>
        {collection && <CollectionImport link={collection} />}
        {url.trim() && !collection && !isReelLink(url.trim()) && <p className="warn small">This isn’t a link to a reel or a saved collection.</p>}
        {status === 'reading' && <p className="muted small">Reading the reel…</p>}
        {status === 'read' && (
          <div className="caption-box">
            <CreatorHeader reel={reel} reelUrl={url.trim()} />
            {gallery.length > 0 && <Carousel photos={gallery} alt="Reel" />}
            {framesState === 'loading' && <p className="muted small">Getting photos from the video…</p>}
            {framesState === 'failed' && <p className="muted small">Only the cover photo is available.</p>}
            <CaptionBlock reel={reel} onSave={(patch) => { const next = { ...reel, ...patch }; setReel(next); findPlaces(`${next.caption ?? ''}\n${next.captionOriginal ?? ''}`); }} />
          </div>
        )}
        {status === 'failed' && (
          <>
            <p className="warn small">{error} Paste the caption instead.</p>
            <label className="field">Caption
              <textarea rows={4} value={caption} onChange={(e) => setReel({ ...reel, caption: e.target.value })} placeholder="📍 Les Deux Magots, Paris" />
            </label>
            <button className="btn btn--primary" onClick={() => findPlaces(caption)} disabled={busy || caption.trim().length < 3}>{busy ? 'Finding places…' : 'Find places'}</button>
          </>
        )}
        {(status === 'read' || status === 'failed') && (
          <label className="field">Notes
            <textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. go before sunset" />
          </label>
        )}
        {busy && status === 'read' && <p className="muted small">Finding places on the map…</p>}
        {found && (
          <div className="found">
            {found.length === 0 && <p className="muted">No places found in the caption.</p>}
            {found.map((f) => (
              <div key={f.phrase} className="found__item">
                <div className="muted small">Found “{f.phrase}”</div>
                {f.matches.length === 0 && <div className="muted small">No match on the map.</div>}
                {f.matches.map((m, i) => {
                  const key = `${m.lat},${m.lng}`;
                  return (
                    <div key={i} className="found__match">
                      <span className="dot" style={{ background: categoryById(m.category).color }} />
                      <span className="result__text"><strong>{m.name}</strong><small>{categoryById(m.category).label} · {m.address}</small></span>
                      <button className="btn btn--small" disabled={added.has(key)} onClick={() => { setAdded(new Set(added).add(key)); onAdd(m, url.trim(), reel, gallery.slice(0, 10), note, undefined, lessonBase.current); }}>Show on map</button>
                    </div>
                  );
                })}
              </div>
            ))}
            {!busy && (
              <FindOnMap near={near} open={found.every((f) => f.matches.length === 0)}
                onPick={(m) => onAdd(m, url.trim(), reel, gallery.slice(0, 10), note, undefined, lessonBase.current ? { ...lessonBase.current, method: 'none', guess: undefined } : undefined)} />
            )}
          </div>
        )}
      </div>
    </div>
  );
}
