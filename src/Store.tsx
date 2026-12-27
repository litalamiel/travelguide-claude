import { useRef, useState, type ReactNode } from 'react';
import { Avatar, finalPrice } from './Creator';
import { formatPrice } from './Maps';
import { fileToDataUrl } from './photos';
import { PageMenu } from './Menu';
import { HOME } from './route';
import { ShareButton, ShareCard } from './Share';
import { GettingPaid } from './GettingPaid';
import type { CreatorProfile, TripMap } from './types';

const INSTAGRAM = 'M7 3h10a4 4 0 0 1 4 4v10a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V7a4 4 0 0 1 4-4zM12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM17.5 6.5v.01';
function Svg({ d, size = 18 }: { d: string; size?: number }) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>;
}

export const mapCover = (m: TripMap) => m.listing?.cover || m.places.find((p) => p.photos?.length)?.photos?.[0];
const count = (n: number) => `${n} ${n === 1 ? 'place' : 'places'}`;
/** A store address only holds small letters, numbers and dashes. */
export const toHandle = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30);
/** Accepts @name, name, or a profile link. Anything else gives no link. */
export function instagramUrl(v?: string) {
  const s = (v ?? '').trim();
  const h = /^(?:https?:\/\/)?(?:www\.)?instagram\.com\/([\w.]+)\/?(?:\?.*)?$/i.exec(s)?.[1] ?? /^@?([\w.]+)$/.exec(s)?.[1];
  return h ? `https://www.instagram.com/${h}/` : undefined;
}

export function Page({ label, bar, foot, children }: { label: string; bar?: ReactNode; foot?: ReactNode; children: ReactNode }) {
  return (
    <div className="page" role="dialog" aria-label={label}>
      <div className="page__bar"><a className="brand" href={HOME}>Travel Maps</a><PageMenu />{bar}</div>
      <div className="page__in">{children}</div>
      {foot}
    </div>
  );
}

/** The creator fills in who they are and picks which maps show in the store. Saved as they type. */
export function StoreSetup({ store, maps, onChange, onEditMap, onToggle, onNewMap, onSee, onSales, onAddress, busy, error, link, mapLinks = {} }: {
  /** The map on its way in or out of the store, and what went wrong. */
  busy?: string; error?: string;
  /** The addresses that work now: the store's, once something is in it, and each map's by its id. */
  link?: string; mapLinks?: Record<string, string>;
  store: CreatorProfile; maps: TripMap[]; onChange: (s: CreatorProfile) => void;
  onEditMap: (id: string) => void; onToggle: (id: string, on: boolean) => void; onNewMap: () => void; onSee: () => void; onSales: () => void;
  onAddress: (id: string, slug: string) => Promise<void>;
}) {
  const file = useRef<HTMLInputElement>(null);
  const [err, setErr] = useState('');
  const set = (patch: Partial<CreatorProfile>) => onChange({ ...store, ...patch });
  const badInstagram = !!store.instagram?.trim() && !instagramUrl(store.instagram);
  return (
    <Page label="Your store">
      <div className="store__top"><h1>Your store</h1><span>{link && <ShareButton link={link} title={store.name} label="Share my store" />}<button className="btn btn--primary" onClick={onSee}>See my store</button></span></div>
      <div className="store__cols">
        <section className="panel">
          <div className="store__photo">
            <Avatar profile={store} size={84} />
            <button className="btn" onClick={() => file.current?.click()}>{store.avatar ? 'Change photo' : 'Add photo'}</button>
            <input ref={file} type="file" accept="image/*" hidden onChange={async (e) => {
              const f = e.target.files?.[0]; e.target.value = ''; if (!f) return; setErr('');
              try { set({ avatar: await fileToDataUrl(f, 400) }); } catch (x) { setErr((x as Error).message); }
            }} />
          </div>
          {err && <p className="warn small">{err}</p>}
          <label className="field">Name
            <input dir="auto" value={store.name} onChange={(e) => set({ name: e.target.value, ...(!store.handle || store.handle === toHandle(store.name) ? { handle: toHandle(e.target.value) } : {}) })} placeholder="Maya" />
          </label>
          <label className="field">Store link
            <span className="store__link"><span>{window.location.host}/</span><input value={store.handle ?? ''} onChange={(e) => set({ handle: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 30) })} placeholder="maya" /></span>
          </label>
          <label className="field">About you
            <textarea dir="auto" rows={3} maxLength={200} value={store.bio ?? ''} onChange={(e) => set({ bio: e.target.value })} placeholder="I live in Paris and travel every month." />
          </label>
          <label className="field">Instagram
            <input value={store.instagram ?? ''} onChange={(e) => set({ instagram: e.target.value })} placeholder="@name or profile link" />
          </label>
          {badInstagram && <p className="warn small">Use your Instagram name or profile link.</p>}
        </section>
        <div className="store__right">
        {link && <ShareCard store={link} maps={maps.filter((m) => mapLinks[m.id]).map((m) => ({ id: m.id, name: m.name, link: mapLinks[m.id] }))} onAddress={onAddress} />}
        <GettingPaid onSales={onSales} />
        <section className="panel">
          <h2>Maps in your store</h2>
          <p className="muted">Turn on the maps you want to show.</p>
          <ul className="store__maps">
            {maps.map((m) => {
              const cover = mapCover(m);
              const ready = !!m.listing && m.places.length >= 3;
              const on = ready && !!m.listing?.published;
              return (
                <li key={m.id}>
                  <span className="store__thumb">{cover && <img src={cover} alt="" />}</span>
                  <span className="store__name"><strong dir="auto">{m.name || 'Untitled map'}</strong><small>{count(m.places.length)} · {m.places.length < 3 ? 'Add at least 3' : m.listing ? formatPrice(finalPrice(m.listing)) : 'No price yet'}</small></span>
                  {mapLinks[m.id] && <ShareButton className="store__share" link={mapLinks[m.id]} title={m.name} />}
                  <button className="btn" onClick={() => onEditMap(m.id)}>{m.places.length < 3 ? 'Add places' : m.listing ? 'Edit' : 'Set price'}</button>
                  <button className={'toggle' + (on ? ' toggle--on' : '')} role="switch" aria-checked={on} aria-label={`Show ${m.name} in your store`} disabled={!ready || !!busy} aria-busy={busy === m.id || undefined} onClick={() => onToggle(m.id, !on)}><span /></button>
                </li>
              );
            })}
          </ul>
          {error && <p className="warn small" role="alert">{error}</p>}
          <button className="btn" onClick={onNewMap}>Add a map</button>
        </section>
        </div>
      </div>
      {!link && <p className="muted store__note">Your link works once you turn on a map.</p>}
    </Page>
  );
}

/** The creator's public page: who they are and the maps they share. */
export function StorePage({ store, maps, onOpen, onEdit, link, counts, bar }: {
  store: CreatorProfile; maps: TripMap[]; onOpen: (id: string) => void; onEdit?: () => void;
  /** The address to share, once the store is open. */
  link?: string;
  /** Visitors: how many places each map has, since its places aren't sent. */
  counts?: Record<string, number>; bar?: ReactNode;
}) {
  const shown = maps.filter((m) => m.listing?.published);
  const ig = instagramUrl(store.instagram);
  const name = store.name.trim() || 'Your name';
  return (
    <Page label={`${name}, store`} bar={<>{onEdit && <button className="btn" onClick={onEdit}>Edit store</button>}{bar}</>}>
      <section className="panel profile">
        <Avatar profile={store} size={168} />
        <div className="profile__text">
          <h1 dir="auto">{name}</h1>
          {store.bio && <p dir="auto">{store.bio}</p>}
          {ig && <a className="btn" href={ig} target="_blank" rel="noreferrer"><Svg d={INSTAGRAM} /> Instagram</a>}
        </div>
        <ShareButton className="profile__share" link={link} title={name} off="Your link works once you turn on a map" />
      </section>
      <h2 className="store__h2">{store.name.trim() ? `${name}’s maps` : 'Maps'}</h2>
      {shown.length ? (
        <ul className="mapgrid">
          {shown.map((m) => {
            const cover = mapCover(m);
            return (
              <li key={m.id}>
                <button onClick={() => onOpen(m.id)}>
                  <span className="mapgrid__photo">{cover && <img src={cover} alt="" />}<span><b>{count(counts?.[m.id] ?? m.places.length)}</b><b>{formatPrice(finalPrice(m.listing!))}</b></span></span>
                  <strong dir="auto">{m.name}</strong>
                  {m.listing!.description && <small dir="auto">{m.listing!.description}</small>}
                  <span className="mapgrid__more">See details <Svg d="M5 12h14M13 6l6 6-6 6" size={16} /></span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : <p className="muted">No maps here yet.{onEdit && ' Turn one on in Edit store.'}</p>}
    </Page>
  );
}
