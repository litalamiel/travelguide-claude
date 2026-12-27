import { useEffect, useRef, useState } from 'react';
import { getClip } from './clips';

function Svg({ d, size = 18 }: { d: string; size?: number }) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>;
}

/** Load clip videos as object URLs, each one as soon as it's here (freed when the ids change or on unmount).
 * An entry is undefined while it loads and null when it can't be found. */
export function useClipUrls(ids: string[] | undefined) {
  const [urls, setUrls] = useState<(string | null | undefined)[]>([]);
  const key = (ids ?? []).join(',');
  useEffect(() => {
    let alive = true;
    const made: string[] = [];
    const list = ids ?? [];
    setUrls(list.map(() => undefined));
    // One after the other, in order, so the first story plays while the rest are still coming on a phone.
    (async () => {
      for (let j = 0; j < list.length; j++) {
        const b = await getClip(list[j]).catch(() => undefined);
        if (!alive) return;
        const u = b ? URL.createObjectURL(b) : null;
        if (u) made.push(u);
        setUrls((us) => { const next = [...us]; next[j] = u; return next; });
      }
    })();
    return () => { alive = false; made.forEach((u) => URL.revokeObjectURL(u)); setUrls([]); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return urls;
}

/** Design 3A: the place's story videos, played one after the other like Instagram stories. */
export function StoryPlayer({ ids, label }: { ids: string[]; label: string }) {
  const urls = useClipUrls(ids);
  const [i, setI] = useState(0);
  const [progress, setProgress] = useState(0);
  // Sound is on, like Instagram. A browser that won't allow it yet starts muted, and the next tap turns it on.
  const [muted, setMuted] = useState(false);
  const autoMuted = useRef(false);
  const video = useRef<HTMLVideoElement>(null);
  const n = ids.length;
  useEffect(() => { setI(0); }, [ids.join(',')]);
  useEffect(() => { setProgress(0); }, [i]);
  const url = urls[i];
  // One video element for every story, so a phone that let it play with sound keeps doing so from one story to the next.
  useEffect(() => {
    const v = video.current;
    if (!v || !url) return;
    v.muted = muted;
    v.play().catch(() => { if (v.muted) return; v.muted = true; autoMuted.current = true; setMuted(true); v.play().catch(() => undefined); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url]);
  useEffect(() => { if (video.current) video.current.muted = muted; }, [muted]);
  if (!n) return null;
  const loaded = urls.length === n && urls[i] !== undefined;
  const missing = urls.length === n && urls.every((u) => u === null);
  const go = (d: number) => setI((x) => Math.min(n - 1, Math.max(0, x + d)));
  const tap = (d: number) => {
    if (autoMuted.current) { autoMuted.current = false; setMuted(false); if (video.current) { video.current.muted = false; video.current.play().catch(() => undefined); } }
    go(d);
  };
  return (
    <div className="story" aria-label={`Stories for ${label}, ${i + 1} of ${n}`}>
      <div className="story__bars" aria-hidden="true">
        {ids.map((id, j) => <span key={id} className="story__bar"><span style={{ width: `${j < i ? 100 : j === i ? progress * 100 : 0}%` }} /></span>)}
      </div>
      {!loaded && <div className="story__msg">Loading stories…</div>}
      {missing && <div className="story__msg">These story videos are saved in the creator’s browser only, so they can’t play here yet.</div>}
      <video ref={video} className="story__video" src={url ?? undefined} playsInline hidden={!loaded || !url}
        onTimeUpdate={(e) => { const v = e.currentTarget; if (v.duration) setProgress(v.currentTime / v.duration); }}
        onEnded={() => (i < n - 1 ? go(1) : setProgress(1))} />
      {loaded && !url && !missing && <div className="story__msg">This clip isn’t available in this browser.</div>}
      <button className="story__tap story__tap--prev" aria-label="Previous story" onClick={() => tap(-1)} disabled={i === 0} />
      <button className="story__tap story__tap--next" aria-label="Next story" onClick={() => tap(1)} disabled={i === n - 1} />
      {i > 0 && <button className="story__nav story__nav--prev" aria-label="Previous story" onClick={() => tap(-1)}><Svg d="M15 6l-6 6 6 6" /></button>}
      {i < n - 1 && <button className="story__nav story__nav--next" aria-label="Next story" onClick={() => tap(1)}><Svg d="M9 6l6 6-6 6" /></button>}
      <button className="story__mute" aria-label={muted ? 'Turn sound on' : 'Mute'} onClick={() => { autoMuted.current = false; setMuted((m) => !m); }}>
        <Svg d={muted ? 'M11 5L6 9H3v6h3l5 4zM22 9l-6 6M16 9l6 6' : 'M11 5L6 9H3v6h3l5 4zM15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14'} />
      </button>
      <span className="story__count">{i + 1} / {n}</span>
    </div>
  );
}
