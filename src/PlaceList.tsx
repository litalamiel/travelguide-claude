import { useEffect, useRef, useState, type MouseEvent, type ReactNode, type RefObject } from 'react';
import { KIDS, categoryById } from './categories';
import type { Place } from './types';

function Svg({ d, size = 12, w = 2.6 }: { d: string; size?: number; w?: number }) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={w} strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>;
}

const mapsUrl = (p: Place) => `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent([p.name, p.address].filter(Boolean).join(', '))}${p.placeId ? `&destination_place_id=${p.placeId}` : ''}`;
// No real booking yet: "Book" opens a web search for the place's booking page.
const bookUrl = (p: Place) => `https://www.google.com/search?q=${encodeURIComponent(`${p.name} ${p.address ?? ''} book`.trim())}`;
const canBook = (p: Place) => p.category === 'stay' || p.category === 'experiences';

const stop = (e: MouseEvent) => e.stopPropagation();

/** Card A: photo, bold name, pill tags, note or reel caption, and buttons. */
function PlaceCard({ p, on, onSelect, onBucket }: { p: Place; on: boolean; onSelect: () => void; onBucket?: () => void }) {
  const c = categoryById(p.category);
  return (
    <li>
      <div role="button" tabIndex={0} data-id={p.id} className={'pcard' + (on ? ' pcard--on' : '')} onClick={onSelect}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(); } }}>
        <span className="pcard__photo" style={{ background: p.photos?.length ? undefined : c.tint, color: c.color }}>
          {p.photos?.length ? <img src={p.photos[0]} alt="" /> : <Svg d={c.icon} size={30} w={2.2} />}
          {p.source === 'reel' && <span className="pcard__reel">▶ reel</span>}
          {!!p.stories?.length && <span className="pcard__reel">▶ {p.stories.length} {p.stories.length === 1 ? 'story' : 'stories'}</span>}
        </span>
        <span className="pcard__body">
          <span className="pcard__name">{p.name}</span>
          <span className="pcard__tags">
            <span className="ptag__ic" style={{ background: c.color }}><Svg d={c.icon} /></span>
            <span>{[c.label, p.mustSee ? 'Must do' : p.ifTime ? 'If you have time' : '', p.visited ? 'Visited' : ''].filter(Boolean).join(' · ')}</span>
            {p.kids && <span className="kids-badge">{KIDS.text}</span>}
          </span>
          {p.note && <span className="pcard__text">{p.note}</span>}
          <span className="pcard__btns">
            {p.reelUrl && <a className="pbtn" href={p.reelUrl} target="_blank" rel="noreferrer" onClick={stop}>Watch reel</a>}
            {canBook(p) && <a className="pbtn pbtn--dark" href={bookUrl(p)} target="_blank" rel="noreferrer" onClick={stop}>Book</a>}
            <a className="pbtn" href={mapsUrl(p)} target="_blank" rel="noreferrer" onClick={stop}>Directions</a>
            {onBucket && <button type="button" className={'pbtn ' + (p.bucket ? 'pbtn--bucket-on' : 'pbtn--bucket')} aria-pressed={!!p.bucket}
              onClick={(e) => { stop(e); onBucket(); }}>{p.bucket ? 'On bucket list ✓' : 'Add to bucket list'}</button>}
          </span>
        </span>
      </div>
    </li>
  );
}

/** The map's name with a pencil to change it, and how many places it has. */
function MapTitle({ title, count, onRename }: { title: string; count: string; onRename?: (name: string) => void }) {
  const [name, setName] = useState<string>();
  const pencil = useRef<HTMLButtonElement>(null);
  const wasEditing = useRef(false);
  const editing = name !== undefined;
  // Keyboard users land back on the pencil after saving or leaving.
  useEffect(() => { if (wasEditing.current && !editing) pencil.current?.focus(); wasEditing.current = editing; }, [editing]);
  if (editing && onRename) {
    const next = name.trim();
    return (
      <form className="plist__edit" onClick={stop} onSubmit={(e) => { e.preventDefault(); if (!next) return; if (next !== title) onRename(next); setName(undefined); }}>
        <input className="input" dir="auto" aria-label="Map name" value={name} maxLength={60} autoFocus onFocus={(e) => e.target.select()}
          onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setName(undefined); } }} />
        <button className="btn btn--primary" type="submit" disabled={!next}>Save</button>
      </form>
    );
  }
  return (
    <span className="plist__count">
      <strong>{title || 'New map'}</strong>
      {onRename && <button ref={pencil} type="button" className="plist__pencil" aria-label="Edit map name" title="Edit map name" onClick={(e) => { stop(e); setName(title); }}><Svg d="M4 20h4L19 9l-4-4L4 16zM13 7l4 4" size={17} w={2} /></button>}
      <span>{count}</span>
    </span>
  );
}

/** Option A: places list beside the map on desktop; a sheet under the map on phones. */
export default function PlaceList({ mapId, title, onRename, places, selectedId, onSelect, listRef, header, lockedCount = 0, onLocked, onBucket }: {
  mapId?: string; title: string; onRename?: (name: string) => void; places: Place[]; selectedId?: string; onSelect: (id: string) => void; listRef: RefObject<HTMLDivElement>;
  /** Creator view: the Studio card above the places. */
  header?: ReactNode;
  /** Buyer's preview: how many places are locked (shown as one row under the free ones). */
  lockedCount?: number; onLocked?: () => void;
  /** Add to or remove from the itinerary bucket list. */
  onBucket?: (id: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const total = places.length + lockedCount;
  return (
    <aside className={'plist' + (expanded ? ' plist--open' : '')} aria-label="Places" ref={listRef}>
      <div className="plist__handle" onClick={() => setExpanded((x) => !x)}>
        <span className="plist__grab" aria-hidden="true" />
        <MapTitle key={mapId} title={title} onRename={onRename} count={`${total} ${total === 1 ? 'place' : 'places'}${lockedCount ? ` · ${lockedCount} locked` : ''}`} />
        <button type="button" className="plist__more" aria-expanded={expanded} onClick={(e) => { stop(e); setExpanded((x) => !x); }}>{expanded ? 'Show map' : 'Show list'}</button>
      </div>
      {header}
      <ul className="plist__ul">
        {places.map((p) => <PlaceCard key={p.id} p={p} on={p.id === selectedId} onSelect={() => { onSelect(p.id); setExpanded(false); }} onBucket={onBucket && (() => onBucket(p.id))} />)}
        {lockedCount > 0 && (
          <li><button className="plocked" onClick={onLocked}>
            <span className="plocked__ic"><Svg d="M5 11h14v10H5zM8 11V8a4 4 0 0 1 8 0v3" size={18} w={2.4} /></span>
            <span><strong>{lockedCount} more places locked</strong><small>They open with the map</small></span>
          </button></li>
        )}
        {!places.length && !lockedCount && <li className="muted small plist__empty">No places yet. Search for one or add a highlight.</li>}
      </ul>
    </aside>
  );
}
