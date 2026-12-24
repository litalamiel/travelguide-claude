import React, { Suspense, lazy, useState } from 'react';
import { createRoot } from 'react-dom/client';
import 'maplibre-gl/dist/maplibre-gl.css';
import './styles.css';
import Landing, { type Entry } from './Landing';
import { saveMode } from './account';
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
  const enter = (how: Entry) => {
    // Maps already saved in this browser are always kept.
    const saved = hasSavedMaps() ? loadMaps() : [];
    if (how === 'creator') {
      saveMode('creator');
      setOpenStore(true);
      if (!saved.some((m) => m.creator)) saveMaps([...saved, { ...newMap('My first map'), creator: true }]);
    } else if (!saved.length) {
      saveMode('traveler');
      if (how === 'new') saveMaps([newMap('My map')]);
    }
    history.replaceState(null, '', window.location.pathname + window.location.search);
    setLanding(false);
  };
  return landing ? <Landing onEnter={enter} /> : <Suspense fallback={null}><App openStore={openStore} /></Suspense>;
}

createRoot(document.getElementById('root')!).render(<React.StrictMode><Root /></React.StrictMode>);
