import { useEffect, useRef, useState } from 'react';
import { mapCover } from './Store';
import type { TripMap } from './types';

const PLUS = 'M12 5v14M5 12h14';
const Svg = ({ d, size = 20 }: { d: string; size?: number }) => <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>;

function Cover({ map }: { map: TripMap }) {
  const src = mapCover(map);
  return <span className="mapsw__cover">{src ? <img src={src} alt="" /> : <Svg d="M9 4L3 6.5v13L9 17l6 3 6-2.5v-13L15 7zM9 4v13M15 7v13" size={18} />}</span>;
}

export type MapMenuState = 'closed' | 'list' | 'new';

/** The open map's name, the list of maps to switch to, and + for a new one. */
export function MapMenu({ maps, current, open, onOpen, onSwitch, onCreate, onManage }: {
  maps: TripMap[]; current: TripMap; open: MapMenuState; onOpen: (s: MapMenuState) => void;
  onSwitch: (id: string) => void; onCreate: (name: string) => void; onManage: () => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const switcher = useRef<HTMLButtonElement>(null);
  const [name, setName] = useState('');

  useEffect(() => {
    if (open === 'closed') { setName(''); return; }
    const outside = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) onOpen('closed'); };
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') { onOpen('closed'); switcher.current?.focus(); } };
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('pointerdown', outside, true); document.removeEventListener('keydown', escape); };
  }, [open, onOpen]);

  return (
    <div className="mapsw" ref={root}>
      <button ref={switcher} className="mapsw__btn" aria-expanded={open === 'list'} onClick={() => onOpen(open === 'list' ? 'closed' : 'list')}>
        <Cover map={current} />
        <span className="mapsw__label"><small>Switch map</small><strong className="map-switch__name">{current.name || 'New map'}</strong></span>
        <Svg d="M6 9l6 6 6-6" size={18} />
      </button>
      <button className="mapsw__plus" aria-label="New map" title="New map" aria-expanded={open === 'new'} onClick={() => onOpen(open === 'new' ? 'closed' : 'new')}><Svg d={PLUS} size={22} /></button>
      {open === 'list' && (
        <div className="mapsw__menu">
          <p>Your maps</p>
          <ul>
            {maps.map((m) => (
              <li key={m.id}>
                <button className={'mapsw__item' + (m.id === current.id ? ' mapsw__item--on' : '')} aria-current={m.id === current.id || undefined} onClick={() => { onOpen('closed'); if (m.id !== current.id) onSwitch(m.id); }}>
                  <Cover map={m} />
                  <span><strong>{m.name || 'New map'}</strong><small>{m.places.length} {m.places.length === 1 ? 'place' : 'places'}</small></span>
                  {m.id === current.id && <Svg d="M5 12l5 5 9-10" />}
                </button>
              </li>
            ))}
          </ul>
          <div className="mapsw__foot">
            <button className="mapsw__item" onClick={() => onOpen('new')}><span className="mapsw__cover"><Svg d={PLUS} size={22} /></span><strong>New map</strong></button>
            <button className="mapsw__manage" onClick={() => { onOpen('closed'); onManage(); }}>Rename or delete maps</button>
          </div>
        </div>
      )}
      {open === 'new' && (
        <form className="mapsw__menu mapsw__new" onSubmit={(e) => { e.preventDefault(); if (name.trim()) { onOpen('closed'); onCreate(name.trim()); } }}>
          <label className="field">New map
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Rome" maxLength={60} autoFocus />
          </label>
          <button className="btn btn--primary" type="submit" disabled={!name.trim()}>Create map</button>
        </form>
      )}
    </div>
  );
}
