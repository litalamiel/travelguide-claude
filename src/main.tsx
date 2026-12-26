import React, { Suspense, lazy, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import 'maplibre-gl/dist/maplibre-gl.css';
import './styles.css';
import Landing, { type Entry } from './Landing';
import { STORE_HASH, hasStore, loadMode, markStoreOpened, saveMode } from './account';
import { hasSavedMaps, loadMaps, newMap, saveMaps } from './storage';

// The map app is loaded only when it's needed, so the landing page opens fast.
const App = lazy(() => import('./App'));

/** New visitors see the landing page. Saved work or reels sent by the bookmark open the app; #welcome always shows the page. */
function startsOnLanding() {
  const { hash } = window.location;
  if (hash === '#welcome') return true;
  return !hasSavedMaps() && !hash.startsWith('#reels=');
}

function Root() {
  const [landing, setLanding] = useState(startsOnLanding);
  const [openStore, setOpenStore] = useState(false);
  const [openTrips, setOpenTrips] = useState(0);
  // Once opened, the app stays loaded behind the landing page, so going there and back loses nothing.
  const [app, setApp] = useState({ opened: !landing, key: 0 });
  useEffect(() => {
    // "Travel Maps" links to #welcome. The browser's back button leaves it again.
    const go = () => {
      const { hash } = window.location;
      if (hash === '#welcome') { setLanding(true); return; }
      if (hash && hash !== STORE_HASH && !hash.startsWith('#reels=')) return; // a link within the landing page
      const show = startsOnLanding();
      setLanding(show);
      if (!show) setApp((a) => ({ ...a, opened: true }));
    };
    window.addEventListener('hashchange', go);
    return () => window.removeEventListener('hashchange', go);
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
      {app.opened && <div className="app-root" hidden={landing}><Suspense fallback={null}><App key={app.key} openStore={openStore} openTrips={openTrips} /></Suspense></div>}
    </>
  );
}

createRoot(document.getElementById('root')!).render(<React.StrictMode><Root /></React.StrictMode>);
