import { useRef, useState } from 'react';
import { freeIds } from './Creator';
import { fileToDataUrl } from './photos';
import type { Listing, TripMap } from './types';

const CURRENCY_SYMBOL: Record<Listing['currency'], string> = { USD: '$', EUR: '€', GBP: '£', ILS: '₪' };
export const formatPrice = (l: Listing) => (l.price > 0 ? `${CURRENCY_SYMBOL[l.currency]}${l.price.toFixed(2).replace(/\.00$/, '')}` : 'Free');

function Close({ onClick }: { onClick: () => void }) {
  return (
    <button className="icon-btn" aria-label="Close" onClick={onClick}>
      <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
    </button>
  );
}

export function MapsPanel({ maps, currentId, creator, onSwitch, onCreate, onRename, onDelete, onSell, onClose }: {
  maps: TripMap[]; currentId: string; creator?: boolean;
  onSwitch: (id: string) => void; onCreate: (name: string) => void; onRename: (id: string, name: string) => void;
  onDelete: (id: string) => void; onSell: () => void; onClose: () => void;
}) {
  const [name, setName] = useState('');
  const [editing, setEditing] = useState<string>();
  const [editName, setEditName] = useState('');
  const [confirmDelete, setConfirmDelete] = useState<string>();

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" role="dialog" aria-label="Your maps" onClick={(e) => e.stopPropagation()}>
        <div className="modal__head"><h2>Your maps</h2><Close onClick={onClose} /></div>
        <ul className="maplist">
          {maps.map((m) => (
            <li key={m.id} className={'maplist__item' + (m.id === currentId ? ' maplist__item--on' : '')}>
              {editing === m.id ? (
                <form className="maplist__edit" onSubmit={(e) => { e.preventDefault(); if (editName.trim()) onRename(m.id, editName.trim()); setEditing(undefined); }}>
                  <label htmlFor={`rename-${m.id}`} className="sr-only">Map name</label>
                  <input id={`rename-${m.id}`} value={editName} onChange={(e) => setEditName(e.target.value)} autoFocus />
                  <button className="btn btn--small btn--primary" type="submit">Save</button>
                </form>
              ) : (
                <button className="maplist__open" onClick={() => onSwitch(m.id)}>
                  <strong>{m.name}</strong>
                  <small>{m.places.length} places{m.listing?.published ? ` · In your store · ${formatPrice(m.listing)}` : ''}</small>
                </button>
              )}
              {confirmDelete === m.id ? (
                <span className="maplist__actions">
                  <button className="btn btn--small btn--danger" onClick={() => { onDelete(m.id); setConfirmDelete(undefined); }}>Delete map</button>
                  <button className="btn btn--small" onClick={() => setConfirmDelete(undefined)}>Keep</button>
                </span>
              ) : editing !== m.id && (
                <span className="maplist__actions">
                  <button className="btn btn--small" onClick={() => { setEditing(m.id); setEditName(m.name); }}>Rename</button>
                  <button className="btn btn--small btn--danger" onClick={() => setConfirmDelete(m.id)}>Delete</button>
                </span>
              )}
            </li>
          ))}
        </ul>
        <form className="row" onSubmit={(e) => { e.preventDefault(); if (name.trim()) { onCreate(name.trim()); setName(''); } }}>
          <label htmlFor="new-map" className="sr-only">New map name</label>
          <input id="new-map" className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="New map, e.g. Rome" />
          <button className="btn btn--primary" type="submit" disabled={!name.trim()}>Create map</button>
        </form>
        <div className="sell-cta">
          {creator ? <>
            <div><strong>Selling this map</strong><div className="muted small">Price, cover photo and page.</div></div>
            <button className="btn" onClick={onSell}>Price and page</button>
          </> : <>
            <div><strong>Want to sell your maps?</strong><div className="muted small">Open a store and share one link.</div></div>
            <button className="btn" onClick={onSell}>Open a store</button>
          </>}
        </div>
      </div>
    </div>
  );
}

export function SellPanel({ map, storeName, onSave, onPreview, onClose }: { map: TripMap; storeName: string; onSave: (l: Listing, open: Set<string>) => void; onPreview: () => void; onClose: () => void }) {
  const l = map.listing;
  const [creatorName, setCreatorName] = useState(storeName || l?.creatorName || '');
  const [about, setAbout] = useState(l?.about ?? '');
  const [description, setDescription] = useState(l?.description ?? '');
  const [price, setPrice] = useState(String(l?.price ?? 9));
  const [currency, setCurrency] = useState<Listing['currency']>(l?.currency ?? 'USD');
  const [cover, setCover] = useState(l?.cover);
  const [inside, setInside] = useState(l?.inside?.length ? l.inside : ['', '', '']);
  const [code, setCode] = useState(l?.discount?.code ?? '');
  const [percent, setPercent] = useState(String(l?.discount?.percent ?? ''));
  const [ends, setEnds] = useState(l?.discount?.endsAt?.slice(0, 10) ?? '');
  const [err, setErr] = useState('');
  const coverInput = useRef<HTMLInputElement>(null);
  const priceNum = Number(price);
  // A map priced for the first time starts with three open places.
  const [open, setOpen] = useState(() => { const f = l && l.price > 0 ? freeIds(map) : new Set(map.places.filter((p) => p.free).map((p) => p.id)); return f.size || l ? f : new Set(map.places.slice(0, 3).map((p) => p.id)); });
  const flip = (id: string) => setOpen((o) => { const n = new Set(o); if (!n.delete(id)) n.add(id); return n; });
  const setLine = (i: number, v: string) => setInside((xs) => xs.map((x, j) => (j === i ? v : x)));
  const valid = creatorName.trim() && price.trim() !== '' && priceNum >= 0 && map.places.length >= 3;

  const build = (published: boolean): Listing => ({
    published, creatorName: creatorName.trim(), description: description.trim(), about: about.trim() || undefined, price: priceNum, currency,
    previewCount: l?.previewCount ?? 0, cover,
    inside: inside.map((x) => x.trim()).filter(Boolean),
    discount: Number(percent) > 0 ? { code: code.trim().toUpperCase(), percent: Math.min(90, Number(percent)), endsAt: ends ? new Date(`${ends}T23:59:59`).toISOString() : undefined } : undefined,
  });

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" role="dialog" aria-label="Sell this map" onClick={(e) => e.stopPropagation()}>
        <div className="modal__head"><h2 dir="auto">{map.name}</h2><Close onClick={onClose} /></div>
        {map.places.length < 3 && <p className="warn small">Add at least 3 places first.</p>}
        {!storeName && <label className="field">Your name
          <input value={creatorName} onChange={(e) => setCreatorName(e.target.value)} placeholder="Maya" />
        </label>}
        <label className="field">Short description
          <input dir="auto" value={description} maxLength={90} onChange={(e) => setDescription(e.target.value)} placeholder="Cafés, museums and walks by the Seine." />
        </label>
        <label className="field">About this map
          <textarea dir="auto" rows={3} value={about} onChange={(e) => setAbout(e.target.value)} placeholder="Why you made it and who it’s for." />
        </label>
        <div className="field-label">Cover photo</div>
        <div className="row cover-pick">
          {cover ? <img src={cover} alt="Cover" className="cover-pick__img" /> : <span className="muted small">Your first place photo is used.</span>}
          <button className="btn btn--small" onClick={() => coverInput.current?.click()}>{cover ? 'Change' : 'Choose photo'}</button>
          {cover && <button className="btn btn--small btn--danger" onClick={() => { setCover(undefined); }}>Remove</button>}
          <input ref={coverInput} type="file" accept="image/*" hidden onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (!f) return; try { setCover(await fileToDataUrl(f, 1200)); } catch (x) { setErr((x as Error).message); } }} />
        </div>
        <div className="field-label">What’s inside</div>
        <div className="lines">
          {inside.map((x, i) => (
            <div key={i} className="lines__row">
              <input className="input" dir="auto" aria-label={`What’s inside, line ${i + 1}`} value={x} maxLength={120} placeholder={['My favorite hotels', 'Where to eat breakfast', 'The best views'][i] ?? 'One more thing'}
                autoFocus={i > 2 && i === inside.length - 1 && !x} onChange={(e) => setLine(i, e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter' && x.trim() && i === inside.length - 1) { e.preventDefault(); setInside((xs) => [...xs, '']); } }} />
              <button className="icon-btn" aria-label={`Remove line ${i + 1}`} onClick={() => setInside((xs) => xs.filter((_, j) => j !== i))}><svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg></button>
            </div>
          ))}
          <button className="btn btn--small" onClick={() => setInside((xs) => [...xs, ''])}>Add a line</button>
        </div>
        <div className="grid2">
          <label className="field">Price (0 is free)
            <input type="number" min={0} step={0.5} value={price} onChange={(e) => setPrice(e.target.value)} />
          </label>
          <label className="field">Currency
            <select value={currency} onChange={(e) => setCurrency(e.target.value as Listing['currency'])}>
              <option value="USD">USD $</option><option value="EUR">EUR €</option><option value="GBP">GBP £</option><option value="ILS">ILS ₪</option>
            </select>
          </label>
        </div>
        <div className="field-label">Discount (optional)</div>
        <div className="grid3">
          <label className="field">Code<input value={code} onChange={(e) => setCode(e.target.value)} placeholder="MAYA20" /></label>
          <label className="field">% off<input type="number" min={0} max={90} value={percent} onChange={(e) => setPercent(e.target.value)} placeholder="20" /></label>
          <label className="field">Ends<input type="date" value={ends} onChange={(e) => setEnds(e.target.value)} /></label>
        </div>
        {priceNum > 0 ? <>
          <div className="field-label">Open places in the preview <span className="muted">{open.size} of {map.places.length}</span></div>
          <p className="muted small">People see these before they buy. The rest are locked.</p>
          <ul className="openlist">
            {map.places.map((p) => (
              <li key={p.id}><label><input type="checkbox" checked={open.has(p.id)} onChange={() => flip(p.id)} /><span dir="auto">{p.name}</span></label></li>
            ))}
          </ul>
        </> : <p className="muted small">All places are open on a free map.</p>}
        {err && <p className="warn small">{err}</p>}
        <div className="row">
          {l?.published && <button className="btn btn--danger" onClick={() => { onSave(build(false), open); onClose(); }}>Take out of store</button>}
          <button className="btn" disabled={!valid} onClick={() => { onSave(build(l?.published ?? false), open); onPreview(); }}>See page</button>
          <button className="btn btn--primary" disabled={!valid} onClick={() => { onSave(build(true), open); onClose(); }}>{l?.published ? 'Save' : 'Add to store'}</button>
        </div>
      </div>
    </div>
  );
}
