import { useState } from 'react';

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

/** Every link the creator can hand out, on Your store. */
export function ShareCard({ store, maps }: { store: string; maps: { name: string; link: string }[] }) {
  return (
    <section className="panel sharecard">
      <h2>Share</h2>
      <ul>
        {[{ name: 'Your store', link: store }, ...maps].map((x) => (
          <li key={x.link}>
            <span><strong dir="auto">{x.name}</strong><a href={x.link} target="_blank" rel="noreferrer">{readable(x.link)}</a></span>
            <ShareButton link={x.link} title={x.name} label="Copy link" />
          </li>
        ))}
      </ul>
    </section>
  );
}
