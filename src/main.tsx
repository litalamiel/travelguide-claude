import React, { Suspense, lazy, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import 'maplibre-gl/dist/maplibre-gl.css';
import './styles.css';
import Landing, { type Entry } from './Landing';
import AccountWindows from './Account';
import { comesSignedIn, useAccount, watchAccount } from './session';
import { publicRoute } from './route';
import { STORE_HASH, hasStore, loadMode, loadStore, markStoreOpened, saveMode } from './account';
import { hasSavedMaps, loadMaps, newMap, saveMaps } from './storage';

// The map app is loaded only when it's needed, so the landing page opens fast.
const App = lazy(() => import('./App'));
// A creator's store or map, opened from a link by anyone.
const Public = lazy(() => import('./Public'));
const asked = publicRoute(window.location.pathname);
// The creator's own store address with #store after it opens their editing page. Everyone else sees the store.
const mine = !!asked && 'store' in asked && !('name' in asked) && window.location.hash === STORE_HASH && loadMode() === 'creator' && loadStore([]).handle === asked.store;
const route = mine ? undefined : asked;

/** New visitors see the landing page. Saved work or reels sent by the bookmark open the app; #welcome always shows the page. */
function startsOnLanding() {
  const { hash } = window.location;
  if (['#welcome', '#terms', '#privacy'].includes(hash)) return true;
  if (comesSignedIn()) return false;
  return !hasSavedMaps() && !hash.startsWith('#reels=');
}

// Someone new who logs in starts with their own empty map, not the Paris example.
if (!route && comesSignedIn() && !hasSavedMaps()) saveMaps([newMap('My map')]);

function Root() {
  const [landing, setLanding] = useState(startsOnLanding);
  const [openStore, setOpenStore] = useState(false);
  const [openTrips, setOpenTrips] = useState(0);
  const [openMaps, setOpenMaps] = useState(0);
  // Once opened, the app stays loaded behind the landing page, so going there and back loses nothing.
  const [app, setApp] = useState({ opened: !landing, key: 0 });
  // Signed-in work is kept up to date even while the home page is on screen, so the app loads behind it.
  const { person } = useAccount();
  useEffect(() => { watchAccount(); }, []);
  useEffect(() => { if (person) setApp((a) => (a.opened ? a : { ...a, opened: true })); }, [person]);
  useEffect(() => {
    // "Travel Maps" links to #welcome. The browser's back button leaves it again.
    const go = () => {
      const { hash } = window.location;
      if (hash === '#welcome') {
        // From a store or map page the address still has its name in it.
        if (publicRoute(window.location.pathname)) history.replaceState(history.state, '', import.meta.env.BASE_URL + hash);
        setLanding(true); return;
      }
      if (hash && hash !== STORE_HASH && !hash.startsWith('#reels=')) return; // a link within the landing page
      const show = startsOnLanding();
      setLanding(show);
      if (!show) setApp((a) => ({ ...a, opened: true }));
    };
    // popstate too: hashchange stays quiet when more than the part after # changes, as with the store's address.
    window.addEventListener('hashchange', go); window.addEventListener('popstate', go);
    return () => { window.removeEventListener('hashchange', go); window.removeEventListener('popstate', go); };
  }, []);
  const enter = (how: Entry) => {
    // Maps already saved in this browser are always kept.
    const saved = hasSavedMaps() ? loadMaps() : [];
    if (how === 'creator') {
      saveMode('creator');
      markStoreOpened();
      setOpenStore(true);
      if (!saved.some((m) => m.creator)) saveMaps([...saved, { ...newMap('My first map'), creator: true }]);
    } else if (!saved.length) {
      saveMode('traveler');
      if (how === 'new') saveMaps([newMap('My map')]);
    }
    setOpenMaps((n) => (how === 'maps' ? n + 1 : 0));
    setOpenTrips((n) => (how === 'trips' ? n + 1 : 0));
    // Leave a step for the home page behind, so the browser's back button returns to it.
    const here = window.location.pathname + window.location.search;
    history.replaceState(null, '', here + '#welcome');
    history.pushState(null, '', here);
    setLanding(false);
    // Opening a store changes the saved maps, so the app starts again from them.
    setApp((a) => ({ opened: true, key: how === 'creator' ? a.key + 1 : a.key }));
  };
  return (
    <>
      {landing && <Landing hasMaps={hasSavedMaps()} creator={loadMode() === 'creator' && hasStore(loadMaps())} onEnter={enter} />}
      {app.opened && <div className="app-root" hidden={landing}><Suspense fallback={null}><App key={app.key} openStore={openStore} openTrips={openTrips} openMaps={openMaps} /></Suspense></div>}
      <AccountWindows />
    </>
  );
}

function PublicRoot() {
  useEffect(() => { watchAccount(); }, []);
  // Back to a step the app made before this page was reloaded: load what belongs there.
  useEffect(() => {
    // A map's page may correct its own address, so what counts is whether it's still a store or map page.
    const back = () => { if (!publicRoute(window.location.pathname) || window.location.hash === STORE_HASH) window.location.reload(); };
    window.addEventListener('popstate', back);
    return () => window.removeEventListener('popstate', back);
  }, []);
  return <><Suspense fallback={null}><Public route={route!} /></Suspense><AccountWindows /></>;
}

createRoot(document.getElementById('root')!).render(<React.StrictMode>{route ? <PublicRoot /> : <Root />}</React.StrictMode>);
