import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import 'maplibre-gl/dist/maplibre-gl.css';
import { AccountButton } from './Account';
import { markStoreOpened, saveMode } from './account';
import { LandingPage, LockedSheet, freeIds } from './Creator';
import MapView from './MapView';
import { PlaceDetail } from './Place';
import PlaceList from './PlaceList';
import { Page, StorePage } from './Store';
import { setClipSource } from './clips';
import { publicUrl } from './cloud';
import { mapPath, storeLink, type PublicRoute } from './route';
import { useAccount } from './session';
import { forgetWanted, getMap, loadPublicMap, loadPublicStore, storeMap, wanted, type PublicStore } from './shop';

const account = <AccountButton storeOwner={false} onStore={() => { markStoreOpened(); saveMode('creator'); window.location.assign('/#store'); }} />;
const nothing = () => {};

function Wait({ error }: { error?: string }) {
  return <Page label="Travel Maps" bar={account}>{error ? <><h1>{error}</h1><p style={{ marginTop: 20 }}><a className="btn btn--primary" href="/">Go to Travel Maps</a></p></> : <p className="muted" role="status">Loading…</p>}</Page>;
}

/** mytravelmaps.app/<store> */
function PublicStorePage({ handle }: { handle: string }) {
  const [s, setS] = useState<PublicStore>();
  const [err, setErr] = useState('');
  useEffect(() => { loadPublicStore(handle).then((x) => { setS(x); document.title = `${x.name} · Travel Maps`; }).catch((e) => setErr(e.message)); }, [handle]);
  if (!s) return <Wait error={err} />;
  return <StorePage store={s} maps={s.maps.map((m) => storeMap(m, s.name))} counts={Object.fromEntries(s.maps.map((m) => [m.id, m.placeCount]))}
    onOpen={(id) => window.location.assign(mapPath(s.handle, s.maps.find((m) => m.id === id)!.slug))} link={storeLink(s.handle)} bar={account} />;
}

/** mytravelmaps.app/<store>/<map name>: the sale page, the preview, and buying. */
function PublicMapPage({ at }: { at: Parameters<typeof loadPublicMap>[0] }) {
  const [data, setData] = useState<Awaited<ReturnType<typeof loadPublicMap>>>();
  const [err, setErr] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState(false);
  const [selected, setSelected] = useState<string>();
  const [lockedOpen, setLockedOpen] = useState(false);
  const [fit, setFit] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const { person, ready, sync } = useAccount();
  const id = data?.map.id ?? '';
  useEffect(() => { loadPublicMap(at).then((x) => {
    setData(x);
    // An older address of this map works, and turns into the one it has now.
    if (window.location.pathname !== x.path) history.replaceState(history.state, '', x.path + window.location.search + window.location.hash);
    document.title = `${x.map.name} · Travel Maps`; }).catch((e) => setErr(e.message)); }, [at]);
  // Story videos of open places play from their public copy.
  useEffect(() => { setClipSource(async (url) => { if (!url.startsWith(publicUrl(''))) return undefined; const r = await fetch(url); return r.ok ? r.blob() : undefined; }); return () => setClipSource(undefined); }, []);
  const free = useMemo(() => (data ? freeIds(data.map) : new Set<string>()), [data]);
  const badge = useMemo(() => ({ avatar: data?.profile.avatar, letter: data?.profile.name[0]?.toUpperCase() ?? 'C' }), [data]);
  const isFree = data?.map.listing?.price === 0;
  // The owner can try buying with Stripe's test cards by adding ?test to the address. The server lets nobody else do that.
  const canBuy = data?.canBuy || new URLSearchParams(window.location.search).has('test');
  const get = useCallback(async () => {
    setBusy(true); setNote('');
    try { await getMap(id, isFree); } catch (e) { setNote((e as Error).message); }
    setBusy(false);
  }, [id, isFree]);
  // Back from logging in or agreeing to the terms: carry on with what they pressed.
  const carried = useRef(false);
  useEffect(() => {
    if (!data || !ready || !person || sync.is === 'terms' || carried.current || wanted() !== id) return;
    if (!canBuy) { forgetWanted(); return; }
    carried.current = sync.is === 'saving'; // The terms were just agreed to; otherwise they may still be asked.
    get();
  }, [data, ready, person, sync.is, id, canBuy, get]);
  // The browser's back button closes the preview.
  useEffect(() => { const back = () => setPreview(false); window.addEventListener('popstate', back); return () => window.removeEventListener('popstate', back); }, []);
  if (!data) return <Wait error={err} />;
  const { map, totals, profile } = data;
  const place = map.places.find((p) => p.id === selected);
  const buy = () => { history.back(); setLockedOpen(false); get(); };
  if (!preview) return (
    <LandingPage map={map} profile={profile} totals={totals} busy={busy} onGet={canBuy ? get : undefined} note={note || (canBuy ? undefined : 'Buying isn’t open yet.')} bar={account} link={window.location.origin + data.path}
      onPreview={() => { history.pushState({ preview: true }, ''); setPreview(true); setTimeout(() => setFit(Date.now()), 150); }} />
  );
  return (
    <div className="app">
      <main className="stage stage--list">
        <MapView places={map.places} lockMode="preview" freeSet={free} creatorBadge={badge} fitKey={fit} selectedId={selected} onSelect={(x) => { setSelected(x); setLockedOpen(false); }} onLocked={() => { setSelected(undefined); setLockedOpen(true); }} onCenterChange={nothing} />
        <div className="buyerbar" role="status">
          <span><strong>Preview</strong></span>
          <button className="btn btn--small btn--dark" onClick={() => history.back()}>Map page</button>
        </div>
        <PlaceList title={map.name} places={map.places.filter((p) => free.has(p.id))} selectedId={selected} onSelect={setSelected} listRef={list} lockedCount={map.places.length - free.size} onLocked={() => { setSelected(undefined); setLockedOpen(true); }} />
        {lockedOpen && <LockedSheet map={map} onUnlock={canBuy ? buy : () => history.back()} onClose={() => setLockedOpen(false)} />}
        {place && <PlaceDetail key={place.id} place={place} readOnly creatorName={profile.name} onUpdate={nothing} onRemove={nothing} onClose={() => setSelected(undefined)} />}
      </main>
    </div>
  );
}

export default function Public({ route }: { route: PublicRoute }) {
  return 'store' in route && !('name' in route) ? <PublicStorePage handle={route.store} /> : <PublicMapPage at={route} />;
}
