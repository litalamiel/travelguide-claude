import { useEffect, useRef, useState } from 'react';

const LINK = 'M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1';

/** Shares a link: the phone's own share sheet, or copied on a computer. Without a link it's off and says why. */
export function ShareButton({ link, title, label = 'Share', off, className = '' }: { link?: string; title: string; label?: string; off?: string; className?: string }) {
  const [copied, setCopied] = useState(false);
  const share = async () => {
    if (!link) return;
    if (navigator.share && matchMedia('(pointer: coarse)').matches) { await navigator.share({ title, url: link }).catch(() => {}); return; }
    try { await navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 2500); } catch { window.prompt('Copy this link', link); }
  };
  return (
    <button className={`btn ${className}`} disabled={!link} title={link ? undefined : off} aria-label={`${label}: ${title}`} onClick={share}>
      <svg aria-hidden="true" width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"><path d={LINK} /></svg>{' '}
      <span aria-live="polite">{copied ? 'Link copied' : label}</span>
    </button>
  );
}

/** A link the way people read it: no https://, and Hebrew as letters. */
const readable = (link: string) => { const s = link.replace(/^https?:\/\//, ''); try { return decodeURI(s); } catch { return s; } };

export interface SharedMap { id: string; name: string; link: string }

/** A map's link, with a pencil to change how its address ends. */
function MapLink({ map, onChange }: { map: SharedMap; onChange: (slug: string) => Promise<void> }) {
  const text = readable(map.link), cut = text.lastIndexOf('/') + 1;
  const [slug, setSlug] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const pencil = useRef<HTMLButtonElement>(null);
  const wasEditing = useRef(false);
  const editing = slug !== undefined;
  // Keyboard users land back on the pencil after saving or leaving.
  useEffect(() => { if (wasEditing.current && !editing) pencil.current?.focus(); wasEditing.current = editing; }, [editing]);
  const close = () => { setSlug(undefined); setErr(''); };
  const save = async () => {
    const next = slug!.replace(/-+$/, '');
    if (next === text.slice(cut)) return close();
    setBusy(true); setErr('');
    try { await onChange(next); close(); } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  };
  if (!editing) return (
    <li>
      <span><strong dir="auto">{map.name}</strong><span className="sharecard__link"><a href={map.link} target="_blank" rel="noreferrer">{text}</a>
        <button ref={pencil} type="button" className="plist__pencil" aria-label={`Change the address of ${map.name}`} title="Change the address" onClick={() => setSlug(text.slice(cut))}><svg aria-hidden="true" width={17} height={17} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"><path d="M4 20h4L19 9l-4-4L4 16zM13 7l4 4" /></svg></button>
      </span></span>
      <ShareButton link={map.link} title={map.name} label="Copy link" />
    </li>
  );
  return (
    <li>
      <form onSubmit={(e) => { e.preventDefault(); if (slug.trim() && !busy) save(); }}>
        <strong dir="auto">{map.name}</strong>
        <span className="store__link"><span>{text.slice(0, cut)}</span><input aria-label="Map address" value={slug} maxLength={60} autoFocus autoCapitalize="none" autoCorrect="off" spellCheck={false}
          onFocus={(e) => e.target.select()} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } }}
          onChange={(e) => { setErr(''); setSlug(e.target.value.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, '-').replace(/^[-\p{M}]+/u, '')); }} /></span>
        {err ? <p className="warn small" role="alert">{err}</p> : <p className="muted small">Links you already shared keep working.</p>}
        <div className="row"><button className="btn btn--primary" type="submit" disabled={!slug || busy}>{busy ? 'Saving…' : 'Save'}</button><button className="btn" type="button" disabled={busy} onClick={close}>Cancel</button></div>
      </form>
    </li>
  );
}

/** Every link the creator can hand out, on Your store. */
export function ShareCard({ store, maps, onAddress }: { store: string; maps: SharedMap[]; onAddress: (mapId: string, slug: string) => Promise<void> }) {
  return (
    <section className="panel sharecard">
      <h2>Share</h2>
      <ul>
        <li>
          <span><strong>Your store</strong><a href={store} target="_blank" rel="noreferrer">{readable(store)}</a></span>
          <ShareButton link={store} title="Your store" label="Copy link" />
        </li>
        {maps.map((m) => <MapLink key={m.id} map={m} onChange={(slug) => onAddress(m.id, slug)} />)}
      </ul>
    </section>
  );
}
