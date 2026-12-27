import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { CATEGORIES } from './categories';
import { formatPrice } from './Maps';
import MapView from './MapView';
import { Page } from './Store';
import { ShareButton } from './Share';
import type { Totals } from './shop';
import type { AccountMode, CategoryId, CreatorProfile, Listing, TripMap } from './types';

const LOCK = 'M5 11h14v10H5zM8 11V8a4 4 0 0 1 8 0v3';
function Svg({ d, size = 18, w = 2.2 }: { d: string; size?: number; w?: number }) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={w} strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>;
}

/** Places open in the buyer's preview. Old listings had "the first N places" instead of picked ones. */
export function freeIds(map: TripMap): Set<string> {
  if (map.listing?.price === 0) return new Set(map.places.map((p) => p.id));
  const picked = map.places.filter((p) => p.free);
  if (picked.length) return new Set(picked.map((p) => p.id));
  return new Set(map.places.slice(0, map.listing?.previewCount ?? 0).map((p) => p.id));
}

export function discountLive(l?: Listing) {
  const d = l?.discount;
  return !!d && d.percent > 0 && (!d.endsAt || new Date(d.endsAt).getTime() > Date.now());
}
export function finalPrice(l: Listing): Listing {
  return discountLive(l) ? { ...l, price: Math.round(l.price * (100 - l.discount!.percent)) / 100 } : l;
}

export function Avatar({ profile, size = 32 }: { profile: CreatorProfile; size?: number }) {
  const letter = (profile.name || profile.handle || 'C').replace('@', '')[0]?.toUpperCase();
  return profile.avatar
    ? <img className="cavatar" src={profile.avatar} alt="" style={{ width: size, height: size }} />
    : <span className="cavatar cavatar--letter" style={{ width: size, height: size, fontSize: size * 0.42 }}>{letter}</span>;
}

/** Design 1A: Traveler | Creator switch in the top bar. */
export function ModeSwitch({ mode, onChange }: { mode: AccountMode; onChange: (m: AccountMode) => void }) {
  return (
    <div className="mode-wrap"><div className="mode" role="radiogroup" aria-label="Account">
      {(['traveler', 'creator'] as const).map((m) => (
        <button key={m} role="radio" aria-checked={mode === m} className={'mode__opt' + (mode === m ? ' mode__opt--on' : '')} onClick={() => onChange(m)}>
          {m === 'traveler' ? 'Traveler' : 'Creator'}
        </button>
      ))}
    </div></div>
  );
}

/** Creator view: one line about the open map. */
export function CreatorStats({ map }: { map: TripMap }) {
  const stories = map.places.reduce((s, p) => s + (p.stories?.length ?? 0), 0);
  const l = map.listing;
  return (
    <p className="cstats">
      {l?.published ? `In your store · ${formatPrice(finalPrice(l))}` : 'Not in your store'} · {map.places.length} {map.places.length === 1 ? 'place' : 'places'}
      {l && l.price > 0 && ` · ${freeIds(map).size} open in the preview`}{stories > 0 && ` · ${stories} ${stories === 1 ? 'story' : 'stories'}`}
    </p>
  );
}

/** Creator view: the maps you sell, at the top of the places list. */
export function Studio({ maps, currentId, onOpen, onSell, onLanding, onPreview, update }: {
  /** Set when the open map changed since buyers last got it. */
  update?: ReactNode;
  maps: TripMap[]; currentId: string; onOpen: (id: string) => void; onSell: () => void; onLanding: () => void; onPreview: () => void;
}) {
  return (
    <section className="studio" aria-label="Your maps for sale">
      <div className="studio__head"><strong>Your maps</strong></div>
      <ul className="studio__maps">
        {maps.map((m) => (
          <li key={m.id}>
            <button className={'studio__map' + (m.id === currentId ? ' studio__map--on' : '')} onClick={() => onOpen(m.id)}>
              <span className="studio__thumb" style={m.listing?.cover || m.places[0]?.photos?.[0] ? { backgroundImage: `url('${m.listing?.cover || m.places[0]?.photos?.[0]}')` } : undefined} />
              <span className="studio__txt"><strong>{m.name}</strong><small>{m.places.length} places{m.listing ? ` · ${formatPrice(finalPrice(m.listing))}` : ''}</small></span>
              <span className={'studio__state' + (m.listing?.published ? ' studio__state--live' : '')}>{m.listing?.published ? 'In store' : 'Draft'}</span>
            </button>
          </li>
        ))}
      </ul>
      <div className="studio__btns">
        <button className="btn btn--small" onClick={onSell}>Price and page</button>
        <button className="btn btn--small" onClick={onLanding} disabled={!maps.find((m) => m.id === currentId)?.listing}>See page</button>
        <button className="btn btn--small" onClick={onPreview} disabled={!maps.find((m) => m.id === currentId)?.listing}>Preview as buyer</button>
      </div>
      {update}
    </section>
  );
}

function Countdown({ to }: { to: string }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  const ms = Math.max(0, new Date(to).getTime() - now);
  const parts = [[Math.floor(ms / 86400000), 'days'], [Math.floor(ms / 3600000) % 24, 'hrs'], [Math.floor(ms / 60000) % 60, 'min'], [Math.floor(ms / 1000) % 60, 'sec']] as const;
  return <span className="countdown">{parts.map(([n, l]) => <span key={l}><b>{String(n).padStart(2, '0')}</b><small>{l}</small></span>)}</span>;
}

const ONE: Partial<Record<CategoryId, [string, string]>> = {
  eat: ['restaurant', 'restaurants'], coffee: ['café', 'cafés'], drinks: ['bar', 'bars'], sights: ['sight', 'sights'], views: ['view', 'views'], nature: ['outdoor place', 'outdoor places'],
  beaches: ['beach', 'beaches'], museums: ['museum', 'museums'], shopping: ['shop', 'shops'], experiences: ['activity', 'activities'], stay: ['hotel', 'hotels'],
};
const nothing = () => {};

/** One map's page in the store: what people see before they get it. */
export function LandingPage({ map, profile, onPreview, onEdit, onClose, totals, onGet, busy, note, bar, link }: {
  map: TripMap; profile: CreatorProfile; onPreview: () => void; onEdit?: () => void; onClose?: () => void;
  /** Visitors: the numbers for the whole map, since the locked places aren't sent. */
  totals?: Totals;
  /** Buy, or get a free map. Without it the button is off, as when creators look at their own page. */
  onGet?: () => void; busy?: boolean; note?: string; bar?: ReactNode;
  /** This page's address, once the map is in the store. */
  link?: string;
}) {
  const l = map.listing;
  const free = useMemo(() => freeIds(map), [map]);
  const badge = useMemo(() => ({ avatar: profile.avatar, letter: profile.name[0]?.toUpperCase() ?? 'C' }), [profile.avatar, profile.name]);
  // Give the small map a moment to take its size before fitting the pins.
  const [fit, setFit] = useState(0);
  useEffect(() => { const t = setTimeout(() => setFit(Date.now()), 80); return () => clearTimeout(t); }, []);
  if (!l) return null;
  const live = discountLive(l);
  const price = finalPrice(l);
  const stories = totals?.stories ?? map.places.reduce((s, p) => s + (p.stories?.length ?? 0), 0);
  const counts = CATEGORIES.map((c) => ({ c, n: totals ? totals.counts[c.id] ?? 0 : map.places.filter((p) => p.category === c.id).length })).filter((x) => x.n).sort((a, b) => b.n - a.n);
  const cover = l.cover || map.places.find((p) => p.photos?.length)?.photos?.[0];
  const inside = l.inside?.filter((x) => x.trim()) ?? [];
  const isFree = price.price <= 0;
  const locked = map.places.length - free.size;
  const get = <button className="btn btn--primary" disabled={!onGet || busy} onClick={onGet}>{busy ? 'One moment…' : isFree ? 'Get the map' : `Buy for ${formatPrice(price)}`}</button>;
  const face = <><Avatar profile={profile} size={44} /><strong>{profile.name}</strong></>;
  return (
    <Page label={map.name} foot={
      <div className="sale__bar"><div>
        <Avatar profile={profile} size={44} /><strong dir="auto">{map.name}</strong>
        {get}
      </div></div>
    } bar={<>{onEdit && <button className="btn" onClick={onEdit}>Edit page</button>}{onClose && <button className="btn" onClick={onClose}>Close</button>}{bar}</>}>
      <div className="sale__hero">
        <div>
          {totals && profile.handle ? <a className="sale__by" href={`/${profile.handle}`}>{face}</a> : <div className="sale__by">{face}</div>}
          <h1 dir="auto">{map.name}</h1>
          {l.description && <p className="sale__line" dir="auto">{l.description}</p>}
          <p className="sale__price">{live && <s>{formatPrice(l)}</s>}<b>{formatPrice(price)}</b> {map.places.length} places{stories ? ` · ${stories} ${stories === 1 ? 'story' : 'stories'}` : ''}</p>
          {live && (
            <div className="sale__deal">
              <span>{l.discount!.percent}% off{l.discount!.code ? ` with ${l.discount!.code}` : ''}</span>
              {l.discount!.endsAt && <><span className="muted">Ends in</span><Countdown to={l.discount!.endsAt} /></>}
            </div>
          )}
          <div className="sale__cta">
            {get}
            <button className="btn" onClick={onPreview}>{isFree ? 'See the map' : 'Preview the map'}</button>
            {link && <ShareButton link={link} title={map.name} />}
          </div>
          {note && <p className="muted small" role="status">{note}</p>}
        </div>
        <div className="sale__cover">{cover ? <img src={cover} alt="" /> : <span>Add a cover photo in Edit page</span>}</div>
      </div>
      <div className="sale__more">
        <div>
          {l.about && <p className="sale__about" dir="auto">{l.about}</p>}
          <div className="sale__map">
            <MapView places={map.places} lockMode="preview" freeSet={free} creatorBadge={badge} fitKey={fit} onSelect={nothing} onCenterChange={nothing} embed />
          </div>
          {locked > 0 && <p className="muted">{free.size ? `${free.size} ${free.size === 1 ? 'place is' : 'places are'} open. The rest open when you buy.` : 'The places open when you buy.'}</p>}
        </div>
        <section className="panel">
          <h2 className="sale__inside"><span><Svg d="M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9" size={24} w={2} /></span>What’s inside</h2>
          <ul className="sale__list">
            {inside.map((x, i) => <li key={i} dir="auto"><span className="sale__check"><Svg d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM8 12.2l2.8 2.8L16 9.6" size={24} w={1.8} /></span><span>{x}</span></li>)}
            {!inside.length && counts.map(({ c, n }) => <li key={c.id}><span className="ptag__ic" style={{ background: c.color }}><Svg d={c.icon} size={17} /></span><span><b>{n}</b> {ONE[c.id]?.[n === 1 ? 0 : 1] ?? c.label.toLowerCase()}</span></li>)}
          </ul>
        </section>
      </div>
    </Page>
  );
}

/** Design 1 (locked pins): tapping a lock in the preview. */
export function LockedSheet({ map, onUnlock, onClose }: { map: TripMap; onUnlock: () => void; onClose: () => void }) {
  const l = map.listing!;
  const locked = map.places.length - freeIds(map).size;
  return (
    <aside className="locked" aria-label="Locked place">
      <span className="locked__ic"><Svg d={LOCK} size={20} w={2.4} /></span>
      <div className="locked__txt"><strong>Locked place</strong><small>{locked} places open with the map.</small></div>
      <button className="icon-btn locked__x" aria-label="Close" onClick={onClose}><Svg d="M6 6l12 12M18 6L6 18" /></button>
      <button className="btn btn--dark locked__buy" onClick={onUnlock}>Get all {map.places.length} places · {formatPrice(finalPrice(l))}</button>
    </aside>
  );
}

