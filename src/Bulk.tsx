import { useEffect, useRef, useState } from 'react';
import { CATEGORIES, categoryById } from './categories';
import { Carousel } from './Place';
import { englishFor, keyFrames } from './reel';
import { analyzeCaption, countryOf, distKm, findCaptionPlace, sameName, searchPlaces, type SearchResult } from './geocode';
import { fileToDataUrl } from './photos';
import type { CategoryId, Place } from './types';
import { smartGuess, teach, type LessonDraft } from './learn';

const API_BASE = (import.meta.env.VITE_API_BASE as string | undefined) ?? '';

/** A saved-collection link, e.g. instagram.com/litalorlev/saved/austria/18072363518243116/ */
export function collectionFrom(url: string): { user: string; name: string; url: string } | undefined {
  const m = url.trim().match(/instagram\.com\/([\w.]+)\/saved\/([^/?#\s]+)(?:\/(\d+))?/i);
  if (!m) return undefined;
  let name = m[2];
  try { name = decodeURIComponent(name); } catch { /* keep */ }
  return { user: m[1], name: name.replace(/[-_]+/g, ' '), url: url.trim().startsWith('http') ? url.trim() : `https://${url.trim()}` };
}

/** What the bookmark sends back: a collection name and the reels' short codes. */
export interface ReelBatch { name: string; codes: string[] }

/** Read a batch from the app link the bookmark opens: #reels={"c":"austria","l":["Db6f…",…]} */
export function batchFromHash(hash: string): ReelBatch | undefined {
  const m = hash.match(/^#reels=(.+)$/);
  if (!m) return undefined;
  try {
    const d = JSON.parse(decodeURIComponent(m[1]));
    const codes = (Array.isArray(d.l) ? d.l : []).filter((c: unknown) => typeof c === 'string' && /^[\w-]{5,40}$/.test(c));
    return codes.length ? { name: String(d.c || 'Saved reels').slice(0, 60), codes: [...new Set<string>(codes)].slice(0, 300) } : undefined;
  } catch { return undefined; }
}

/**
 * The "Send to Travel Maps" bookmark. It runs on instagram.com in the user's own signed-in tab:
 * it scrolls the saved collection to load every post, collects the reel links, and offers a
 * button back to the app. It only reads links on the page; it doesn't post or change anything.
 */
export function bookmarkletHref(appOrigin: string): string {
  const code = `(async()=>{
const A=${JSON.stringify(appOrigin)};
if(!/(^|\\.)instagram\\.com$/.test(location.hostname)){alert('Open one of your saved collections on instagram.com, then click Send to Travel Maps.');return}
if(window.__tmBusy)return;window.__tmBusy=1;
const b=document.createElement('div');
b.style.cssText='position:fixed;right:20px;top:20px;z-index:2147483647;width:300px;background:#fff;color:#1F2A24;border-radius:16px;box-shadow:0 14px 40px rgba(0,0,0,.3);padding:16px;border-top:5px solid #2B4436;font:14px/1.45 system-ui,sans-serif';
document.body.appendChild(b);
const s=h=>{b.innerHTML='<div style="display:flex;justify-content:space-between"><b style="font-size:15px">📍 Travel Maps</b><span id="tmx" style="cursor:pointer;color:#69726B">✕</span></div><div style="margin-top:8px">'+h+'</div>';b.querySelector('#tmx').onclick=()=>{b.remove();window.__tmBusy=0}};
const c=new Set();
const g=()=>document.querySelectorAll('a[href]').forEach(a=>{const m=a.getAttribute('href').match(/\\/(?:p|reels?|tv)\\/([\\w-]{5,})/);if(m)c.add(m[1])});
let last=-1,still=0;
while(still<5&&c.size<300){g();s('Collecting reels… <b>'+c.size+'</b>');window.scrollTo(0,document.documentElement.scrollHeight);await new Promise(r=>setTimeout(r,700));if(c.size===last)still++;else{still=0;last=c.size}}
window.scrollTo(0,0);window.__tmBusy=0;
let n=(location.pathname.match(/\\/saved\\/([^/]+)/)||[])[1]||'Saved reels';try{n=decodeURIComponent(n).replace(/[-_]+/g,' ')}catch(e){}
if(!c.size){s('No reels found on this page. Open one of your saved collections on instagram.com and try again.');return}
const u=A+'/#reels='+encodeURIComponent(JSON.stringify({c:n,l:[...c]}));
s('Collected <b>'+c.size+' reels</b> from “'+n.replace(/</g,'')+'”.<a href="'+u+'" target="_blank" style="display:block;margin-top:12px;background:#2B4436;color:#fff;text-align:center;font-weight:700;border-radius:12px;padding:10px;text-decoration:none">Back to Travel Maps</a><div style="margin-top:6px;color:#69726B;font-size:12px">Nothing on Instagram is changed.</div>');
})()`;
  return 'javascript:' + encodeURIComponent(code.replace(/\n/g, ''));
}

type ReelData = { caption?: string; author?: string; authorName?: string; avatar?: string; images?: string[]; video?: string };

/** One place found in one reel. */
export interface BulkPlace {
  key: string;
  code: string;
  phrase: string;
  matches: SearchResult[];
  choice: number;
  sure: boolean;
  keep: boolean;
  /** Found from a loose guess (a capitalised word or hashtag), not a pin or "at X". */
  weak?: boolean;
  /** Category the user chose instead of the one we guessed. */
  category?: CategoryId;
  /** How the first suggestion was found, for the learning memory. */
  method?: LessonDraft['method'];
  ai?: LessonDraft['ai'];
  captionEn?: string;
  /** The user searched the map for this reel's place themselves. */
  manual?: boolean;
  /** Far from the rest of the collection and no namesake nearby: the user should check it. */
  far?: boolean;
  /** What the app first suggested, kept for the learning memory when the user changes the place. */
  firstGuess?: SearchResult;
  /** The user's notes about the place. */
  note?: string;
  /** Photos the user chose (reel images, key frames, their own). Unset: all the reel's images and frames. */
  photos?: string[];
}
export interface BulkReel { code: string; status: 'waiting' | 'reading' | 'done' | 'none' | 'failed'; data?: ReelData; frames?: string[]; framesState?: 'loading' | 'done' | 'none' }

const reelUrl = (code: string) => `https://www.instagram.com/p/${code}/`;

/** Reads each reel in turn and finds its places. Two reels are read at once. */
export function useBulkReader(batch: ReelBatch | undefined, near: { lat: number; lng: number }) {
  const [reels, setReels] = useState<BulkReel[]>([]);
  const [places, setPlaces] = useState<BulkPlace[]>([]);
  const nearRef = useRef(near);
  useEffect(() => {
    if (!batch) { setReels([]); setPlaces([]); return; }
    let stop = false;
    setReels(batch.codes.map((code) => ({ code, status: 'waiting' })));
    setPlaces([]);
    const patch = (code: string, p: Partial<BulkReel>) => setReels((rs) => rs.map((r) => (r.code === code ? { ...r, ...p } : r)));
    // Map searches go one at a time (the free map search limits how fast we can ask).
    let searchQueue = Promise.resolve();
    const search = <T,>(fn: () => Promise<T>) => { const p = searchQueue.then(fn); searchQueue = p.then(() => undefined, () => undefined); return p; };
    const batchCountry = countryOf(batch.name);
    const countries = new Map<string, number>();
    const mainCountry = () => {
      const [top] = [...countries.entries()].sort((a, b) => b[1] - a[1]);
      return top && top[1] >= 2 ? top[0] : undefined;
    };
    // Where the collection is: most saved reels are about one area (LA, Tyrol…). The clear matches show it,
    // so searches lean there and a lone match far away ("Gentry Market" in Iowa for an LA list) is checked again.
    const anchors: SearchResult[] = [];
    const home = () => homeOf(anchors);
    const nearNow = () => home()?.center ?? nearRef.current;
    const read: { key: string; caption: string }[] = [];
    // Every place this reader found, for the final check (the user's later edits are respected there).
    const mine: BulkPlace[] = [];
    const readOne = async (code: string) => {
      patch(code, { status: 'reading' });
      try {
        const r = await fetch(`${API_BASE}/api/reel?url=${encodeURIComponent(reelUrl(code))}`);
        const data: ReelData = await r.json().catch(() => ({}));
        if (stop) return;
        if (!r.ok || !data.caption) { patch(code, { status: 'failed' }); return; }
        const found: BulkPlace[] = [];
        // The learned guess first: a reel people already confirmed, or Claude's reading.
        const smart = await smartGuess({ code, caption: data.caption, author: data.author, images: data.images ?? [] }, nearNow(), search).catch(() => undefined);
        if (stop) return;
        const english = await englishFor(data.caption);
        const ai = smart?.ai;
        if (smart?.results.length) {
          found.push({ key: `${code}:${smart.results[0].name}`, code, phrase: smart.results[0].name, matches: smart.results, choice: 0, sure: smart.sure, keep: smart.sure, method: smart.method, ai, captionEn: english });
        }
        for (const p0 of smart?.sure ? [] : analyzeCaption(data.caption, english).slice(0, 4)) {
          // A collection named after a country ("austria") keeps matches in that country.
          const p = !countryOf(p0.area) && batchCountry ? { ...p0, area: [p0.area, batch.name].filter(Boolean).join(', ') } : p0;
          try {
            const f = await search(() => findCaptionPlace(p, nearNow()));
            if (stop) return;
            let results = f.results;
            // Otherwise, unsure matches prefer the country most of the collection's clear matches are in.
            const main = mainCountry();
            if (!f.confident && main && !countryOf(p.area)) {
              const inMain = results.filter((r) => r.cc === main);
              results = inMain.length ? inMain : results;
            }
            // Options to pick from: the ones near the rest of the collection first.
            const h = home();
            if (!f.confident && h) results = [...results].sort((a, b) => distKm(a, h.center) - distKm(b, h.center));
            if (f.confident && results[0]?.cc) countries.set(results[0].cc, (countries.get(results[0].cc) ?? 0) + 1);
            if (results.length) {
              found.push({ key: `${code}:${p.query}`, code, phrase: p.query, matches: results.slice(0, f.confident ? 1 : 3), choice: 0, sure: f.confident, keep: f.confident, weak: p.from === 'name' || p.from === 'hashtag', method: 'rules', ai, captionEn: english });
            }
          } catch { /* skip this phrase */ }
        }
        // Loose guesses (a capitalised word, a hashtag) are dropped when the reel already has a clear place.
        // With only loose guesses, the first clear one is the reel's subject.
        // The learned guess counts as a clear place; the rules' extra finds are dropped when they repeat it.
        const near0 = (a: SearchResult, b: SearchResult) => Math.abs(a.lat - b.lat) < 0.003 && Math.abs(a.lng - b.lng) < 0.004;
        if (smart?.results.length) found.splice(1, found.length - 1, ...found.slice(1).filter((f) => !near0(f.matches[0], smart.results[0])));
        if (found.length && found.every((f) => f.weak)) { const first = found.find((f) => f.sure); if (first) found.splice(0, found.length, first); }
        else if (found.some((f) => f.sure)) found.splice(0, found.length, ...found.filter((f) => f.sure || !f.weak));
        patch(code, { status: found.length ? 'done' : 'none', data });
        found.filter((f) => f.sure).forEach((f) => anchors.push(f.matches[0]));
        found.forEach((f) => read.push({ key: f.key, caption: data.caption ?? '' }));
        mine.push(...found);
        // The same place from two reels is kept once.
        const near = (a: SearchResult, b: SearchResult) => Math.abs(a.lat - b.lat) < 0.003 && Math.abs(a.lng - b.lng) < 0.004;
        setPlaces((ps) => [...ps, ...found.filter((f, i) => !ps.some((q) => near(q.matches[q.choice], f.matches[0])) && !found.slice(0, i).some((q) => near(q.matches[0], f.matches[0])))]);
      } catch {
        if (!stop) patch(code, { status: 'failed' });
      }
    };
    // When every reel is read: a clear match far from all the others is checked again near the collection's area.
    const recheck = async () => {
      const h = home();
      if (!h || stop) return;
      for (const p of mine) {
        if (stop) return;
        const m = p.matches[p.choice];
        if (!p.sure || p.manual || p.method === 'memory' || !m || !isLoneOutlier(m, anchors, h)) continue;
        // The caption names that far town itself ("…in New Hampton"): it's right.
        const caption = read.find((r) => r.key === p.key)?.caption ?? '';
        const town = m.address.split(',').map((x) => x.trim()).filter((x) => x.length > 2 && !/\d/.test(x));
        if (town.some((t) => caption.toLowerCase().includes(t.toLowerCase()))) continue;
        let nearby: SearchResult[] = [];
        try {
          nearby = (await search(() => searchPlaces(p.phrase, h.center, [], 10)))
            .filter((r) => sameName(r.name, p.phrase) && distKm(r, h.center) <= REGION_KM)
            .sort((a, b) => distKm(a, h.center) - distKm(b, h.center));
        } catch { /* keep it as found */ }
        if (stop) return;
        const fix: Partial<BulkPlace> = nearby.length
          ? { matches: [...nearby.slice(0, 2).map((r) => ({ ...r, category: p.category ?? m.category })), m], choice: 0, sure: nearby.length === 1, keep: nearby.length === 1, firstGuess: m }
          : { sure: false, keep: false, far: true };
        setPlaces((ps) => ps.map((q) => (q.key === p.key && !q.manual && q.matches[q.choice] === m ? { ...q, ...fix } : q)));
      }
    };
    const queue = [...batch.codes];
    const worker = async () => { while (!stop && queue.length) await readOne(queue.shift()!); };
    Promise.all([worker(), worker()]).then(recheck).catch(() => {});
    return () => { stop = true; };
  }, [batch]);
  return { reels, places, setPlaces, setReels };
}

const REGION_KM = 300;
/** The area most of the clear matches are in: at least 3 of them, and at least 60% within 300 km of each other. */
export function homeOf(anchors: SearchResult[]): { center: { lat: number; lng: number }; members: SearchResult[] } | undefined {
  if (anchors.length < 3) return undefined;
  let best: SearchResult[] = [];
  for (const a of anchors) {
    const close = anchors.filter((b) => distKm(a, b) <= REGION_KM);
    if (close.length > best.length) best = close;
  }
  if (best.length < 3 || best.length < anchors.length * 0.6) return undefined;
  const lat = best.reduce((s, x) => s + x.lat, 0) / best.length;
  const lng = best.reduce((s, x) => s + x.lng, 0) / best.length;
  return { center: { lat, lng }, members: best };
}
/** Far from the collection's area and with no other clear match near it (a second trip area has company). */
export function isLoneOutlier(m: SearchResult, anchors: SearchResult[], h: { center: { lat: number; lng: number } }) {
  if (distKm(m, h.center) <= REGION_KM) return false;
  const company = anchors.filter((a) => a !== m && distKm(a, m) <= REGION_KM).length;
  return company === 0;
}

/** Send every reviewed place to the learning memory: kept ones with what the user chose, the rest as turned down. */
export function teachBulk(places: BulkPlace[], reels: BulkReel[]) {
  for (const p of places) {
    const d = reels.find((r) => r.code === p.code)?.data ?? {};
    const m = p.matches[p.choice];
    const draft: LessonDraft = {
      shortcode: p.code, author: d.author, caption: d.caption, captionEn: p.captionEn, cover: d.images?.[0],
      method: p.manual && !p.firstGuess ? 'none' : p.method ?? 'rules', guess: p.firstGuess ?? (p.manual ? undefined : p.matches[0]), ai: p.ai, flow: 'bulk',
    };
    teach(draft, p.keep && m ? { ...m, category: p.category ?? m.category } : undefined);
  }
}

/** Turn the kept places into map places. */
export function toPlaces(places: BulkPlace[], reels: BulkReel[], uid: () => string): Place[] {
  return places.filter((p) => p.keep).map((p) => {
    const m = p.matches[p.choice];
    const d = reels.find((r) => r.code === p.code)?.data ?? {};
    return {
      id: uid(), name: m.name, lat: m.lat, lng: m.lng, address: m.address, category: p.category ?? m.category,
      source: 'reel', reelUrl: reelUrl(p.code), note: p.note || undefined,
      photos: (p.photos ?? [...(d.images ?? []), ...(reels.find((r) => r.code === p.code)?.frames ?? [])]).slice(0, 10),
      reel: { caption: d.caption, author: d.author, authorName: d.authorName, avatar: d.avatar },
    };
  });
}

function CatIcon({ id, size = 30 }: { id: CategoryId; size?: number }) {
  const c = categoryById(id);
  return (
    <span className="bicon" style={{ background: c.tint, color: c.color, width: size, height: size }} title={c.label} aria-label={c.label}>
      <svg aria-hidden="true" width={size * 0.55} height={size * 0.55} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round"><path d={c.icon} /></svg>
    </span>
  );
}

/** Where bulk-imported places go: an existing map, or a new one with this name. */
export type BulkTarget = { mapId: string } | { newName: string };

/** "Add to map" picker above the Add button. Starts on a map named like the collection, or a new map with that name. */
function MapPicker({ maps, target, onChange, collection }: {
  maps: { id: string; name: string; count: number }[];
  target: BulkTarget;
  onChange: (t: BulkTarget) => void;
  collection: string;
}) {
  const [open, setOpen] = useState(false);
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState('');
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);
  const existing = 'mapId' in target ? maps.find((m) => m.id === target.mapId) : undefined;
  const isNew = 'newName' in target;
  const sameAsCollection = maps.some((m) => m.name.trim().toLowerCase() === collection.trim().toLowerCase());
  return (
    <div className="mpick" ref={ref}>
      <div className="mpick__label">Add to map</div>
      {naming ? (
        <form className="mpick__name" onSubmit={(e) => { e.preventDefault(); if (name.trim()) { onChange({ newName: name.trim() }); setNaming(false); } }}>
          <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Name the new map" aria-label="New map name" />
          <button className="btn btn--small btn--primary" disabled={!name.trim()}>OK</button>
          <button type="button" className="btn btn--small" onClick={() => setNaming(false)}>Cancel</button>
        </form>
      ) : (
        <button type="button" className="mpick__btn" aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          <span>
            <b>{isNew ? `New map: “${target.newName}”` : existing?.name}</b>
            <small>{isNew ? (target.newName === collection ? 'Named after the collection' : 'A new map') : `${existing?.count ?? 0} ${existing?.count === 1 ? 'place' : 'places'} already`}</small>
          </span>
          <span aria-hidden="true">▾</span>
        </button>
      )}
      {open && (
        <div className="mpick__menu" role="listbox" aria-label="Choose a map">
          {!sameAsCollection && (
            <button type="button" role="option" aria-selected={isNew && target.newName === collection} className={isNew && target.newName === collection ? 'is-on' : ''}
              onClick={() => { onChange({ newName: collection }); setOpen(false); }}>
              <span>{isNew && target.newName === collection ? '✓ ' : ''}New map: “{collection}”</span>
            </button>
          )}
          {maps.map((m) => {
            const on = !isNew && existing?.id === m.id;
            return (
              <button type="button" role="option" aria-selected={on} key={m.id} className={on ? 'is-on' : ''} onClick={() => { onChange({ mapId: m.id }); setOpen(false); }}>
                <span>{on ? '✓ ' : ''}{m.name}</span><small>{m.count} {m.count === 1 ? 'place' : 'places'}</small>
              </button>
            );
          })}
          <button type="button" className="mpick__new" onClick={() => { setName(''); setNaming(true); setOpen(false); }}>＋ New map with another name…</button>
        </div>
      )}
    </div>
  );
}

export function BulkReview({ batch, reels, places, setPlaces, setReels, focus, onFocus, onAdd, onClose, maps, target, onTarget, near }: {
  near: { lat: number; lng: number };
  maps: { id: string; name: string; count: number }[];
  target: BulkTarget;
  onTarget: (t: BulkTarget) => void;
  batch: ReelBatch;
  reels: BulkReel[];
  places: BulkPlace[];
  setPlaces: (fn: (ps: BulkPlace[]) => BulkPlace[]) => void;
  setReels: (fn: (rs: BulkReel[]) => BulkReel[]) => void;
  focus?: string;
  onFocus: (key: string | undefined) => void;
  onAdd: () => void;
  onClose: () => void;
}) {
  const doneCount = reels.filter((r) => r.status !== 'waiting' && r.status !== 'reading').length;
  const reading = doneCount < reels.length;
  const keep = places.filter((p) => p.keep).length;
  const toPick = places.filter((p) => !p.sure && !p.keep).length;
  // Reels with no place: readable ones can be added by hand; unreadable ones are only listed.
  const toAdd = reels.filter((r) => r.status === 'none' && !places.some((p) => p.code === r.code));
  const nothing = reels.filter((r) => r.status === 'failed');
  const openReel = focus?.startsWith('add:') ? toAdd.find((r) => `add:${r.code}` === focus) : undefined;
  const listRef = useRef<HTMLDivElement>(null);
  const set = (key: string, patch: Partial<BulkPlace>) => setPlaces((ps) => ps.map((p) => (p.key === key ? { ...p, ...patch } : p)));
  const open = places.find((p) => p.key === focus);
  // Searches on the card lean towards the collection's area (an LA list finds the LA "Gentry Market").
  const homeCenter = homeOf(places.filter((p) => p.sure).map((p) => p.matches[p.choice]))?.center;
  const searchNear = homeCenter ?? near;

  useEffect(() => {
    if (focus) listRef.current?.querySelector(`[data-key="${CSS.escape(focus)}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [focus]);

  return (
    <>
      <aside className="bulk" aria-label={`Review reels from ${batch.name}`}>
        <div className="bulk__head">
          <div>
            <h2>{batch.name} · {reels.length} {reels.length === 1 ? 'reel' : 'reels'}</h2>
            <div className="muted small">
              {reading ? `Reading ${doneCount} of ${reels.length} · ` : ''}{places.length} found{toPick ? ` · ${toPick} to pick` : ''}{toAdd.length ? ` · ${toAdd.length} to add yourself` : ''}{nothing.length ? ` · ${nothing.length} couldn’t be read` : ''}
            </div>
          </div>
          <button className="icon-btn" aria-label="Close without adding" onClick={onClose}>✕</button>
        </div>
        {reading && <div className="bulk__prog" aria-hidden="true"><div style={{ width: `${(100 * doneCount) / Math.max(1, reels.length)}%` }} /></div>}
        <div className="bulk__list" ref={listRef}>
          {places.map((p) => {
            const m = p.matches[p.choice];
            const cat = p.category ?? m.category;
            const c = categoryById(cat);
            const cover = reels.find((r) => r.code === p.code)?.data?.images?.[0];
            return (
              <div key={p.key} data-key={p.key} className={'brow' + (focus === p.key ? ' brow--on' : '')}>
                <input type="checkbox" checked={p.keep} aria-label={`Add ${m.name}`} onChange={(e) => set(p.key, { keep: e.target.checked })} />
                <CatIcon id={cat} />
                <button className="brow__main" onClick={() => onFocus(focus === p.key ? undefined : p.key)} aria-expanded={focus === p.key}>
                  <span className="brow__cover" style={{ background: c.tint }}>{cover && <img src={cover} alt="" />}</span>
                  <span className="brow__text">
                    <strong>{m.name}</strong>
                    <small>{c.label} · {m.address || p.phrase}</small>
                    {p.manual
                      ? <span className="bchip bchip--me">Added by you</span>
                      : p.far
                      ? <span className="bchip bchip--ask">Check location · far from the rest</span>
                      : p.sure || p.matches.length === 1
                      ? <span className="bchip bchip--ok">Clear match</span>
                      : <span className="bchip bchip--ask">{p.keep ? 'Picked' : 'Pick one'} · {p.matches.length} options</span>}
                  </span>
                </button>
              </div>
            );
          })}
          {reels.filter((r) => r.status === 'reading' || r.status === 'waiting').length > 0 && (
            <div className="brow brow--wait muted small">Reading {reels.filter((r) => r.status === 'reading' || r.status === 'waiting').length} more reels…</div>
          )}
          {toAdd.map((r) => {
            const k = `add:${r.code}`;
            const cover = r.data?.images?.[0];
            const line = (r.data?.caption ?? '').replace(/\s+/g, ' ').trim();
            return (
              <div key={k} data-key={k} className={'brow brow--add' + (focus === k ? ' brow--on' : '')}>
                <span className="brow__spacer" aria-hidden="true" />
                <button className="brow__main" onClick={() => onFocus(focus === k ? undefined : k)} aria-expanded={focus === k}>
                  <span className="brow__cover">{cover && <img src={cover} alt="" />}</span>
                  <span className="brow__text">
                    <strong>{r.data?.author ? `@${r.data.author}` : 'Reel'}</strong>
                    <small>{line ? `“${line.slice(0, 48)}${line.length > 48 ? '…' : ''}”` : 'No caption'}</small>
                    <span className="bchip bchip--add">Add it yourself</span>
                  </span>
                </button>
              </div>
            );
          })}
          {nothing.length > 0 && (
            <details className="bulk__none">
              <summary>{nothing.length} {nothing.length === 1 ? 'reel' : 'reels'} we couldn’t read</summary>
              {nothing.map((r) => (
                <a key={r.code} href={reelUrl(r.code)} target="_blank" rel="noreferrer" className="small">{r.code} · open on Instagram ↗</a>
              ))}
            </details>
          )}
        </div>
        <div className="bulk__foot">
          <MapPicker maps={maps} target={target} onChange={onTarget} collection={batch.name} />
          <button className="btn btn--primary" disabled={!keep} onClick={onAdd}>
            Add {keep} {keep === 1 ? 'place' : 'places'} to “{'newName' in target ? target.newName : maps.find((m) => m.id === target.mapId)?.name}”
          </button>
        </div>
      </aside>
      {open && (
        <ReelCard key={open.key} place={open} reel={reels.find((r) => r.code === open.code)} setReels={setReels} near={searchNear}
          onChange={(patch) => set(open.key, patch)} onFocus={() => onFocus(open.key)} onClose={() => onFocus(undefined)} />
      )}
      {openReel && (
        <ReelCard key={`add:${openReel.code}`} reel={openReel} setReels={setReels} near={searchNear} onClose={() => onFocus(undefined)}
          onCreate={(p) => { setPlaces((ps) => [...ps, p]); onFocus(p.key); }} />
      )}
    </>
  );
}

/**
 * The reel behind one found place: big frames, creator, caption, category, notes and photos.
 * With no place yet (nothing found in the caption), the user searches the map for it here.
 */
function ReelCard({ place, reel, setReels, onChange, onFocus, onClose, onCreate, near }: {
  place?: BulkPlace;
  reel?: BulkReel;
  setReels: (fn: (rs: BulkReel[]) => BulkReel[]) => void;
  onChange?: (patch: Partial<BulkPlace>) => void;
  onFocus?: () => void;
  onClose: () => void;
  /** Called when the user picks a place for a reel that had none. */
  onCreate?: (p: BulkPlace) => void;
  near: { lat: number; lng: number };
}) {
  const d = reel?.data ?? {};
  const m = place ? place.matches[place.choice] : undefined;
  // Before a place is picked, what the user fills in waits here.
  const [draft, setDraft] = useState<{ category?: CategoryId; note?: string; photos?: string[] }>({});
  const cat: CategoryId = place?.category ?? m?.category ?? draft.category ?? 'sights';
  const note = place ? place.note ?? '' : draft.note ?? '';
  const [more, setMore] = useState(false);
  const [allCats, setAllCats] = useState(false);
  const [searching, setSearching] = useState(!place);
  const [q, setQ] = useState('');
  const [results, setResults] = useState<SearchResult[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const patch = (p: Partial<BulkPlace>) => (place ? onChange?.(p) : setDraft((x) => ({ ...x, ...p })));

  // Key frames are taken when a reel is opened (Instagram gives no video for reels with licensed music).
  useEffect(() => {
    if (!reel || !d.video || reel.framesState) return;
    const code = reel.code;
    setReels((rs) => rs.map((r) => (r.code === code ? { ...r, framesState: 'loading' } : r)));
    keyFrames(d.video, 6)
      .then((f) => setReels((rs) => rs.map((r) => (r.code === code ? { ...r, frames: f, framesState: f.length ? 'done' : 'none' } : r))))
      .catch(() => setReels((rs) => rs.map((r) => (r.code === code ? { ...r, framesState: 'none' } : r))));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reel?.code]);

  // Search the map as the user types.
  useEffect(() => {
    const text = q.trim();
    if (text.length < 3) { setResults([]); return; }
    let live = true;
    const t = setTimeout(async () => {
      setBusy(true); setErr('');
      try { const rs = await searchPlaces(text, near, [], 6); if (live) setResults(rs); }
      catch { if (live) setErr('The map search isn’t answering right now. Try again in a moment.'); }
      finally { if (live) setBusy(false); }
    }, 450);
    return () => { live = false; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  const reelPhotos = [...(d.images ?? []), ...(reel?.frames ?? [])];
  const chosen = (place ? place.photos : draft.photos) ?? reelPhotos;
  const own = chosen.filter((x) => !reelPhotos.includes(x));
  const tiles = [...reelPhotos, ...own];
  const togglePhoto = (src: string) => patch({ photos: chosen.includes(src) ? chosen.filter((x) => x !== src) : [...chosen, src].slice(0, 10) });
  const upload = async (files: FileList | null) => {
    if (!files) return;
    const add: string[] = [];
    for (const f of Array.from(files).slice(0, 10)) { try { add.push(await fileToDataUrl(f)); } catch { /* skip */ } }
    patch({ photos: [...chosen, ...add].slice(0, 10) });
  };

  const pick = (r: SearchResult) => {
    const category = place?.category ?? draft.category ?? r.category;
    if (place) {
      onChange?.({ matches: [r], choice: 0, sure: true, keep: true, manual: true, far: false, category, firstGuess: place.firstGuess ?? (place.manual ? undefined : place.matches[place.choice]) });
      onFocus?.();
    } else if (reel) {
      onCreate?.({ key: `${reel.code}:manual`, code: reel.code, phrase: r.name, matches: [r], choice: 0, sure: true, keep: true, manual: true, method: 'none', category, note: draft.note, photos: draft.photos });
    }
    setSearching(false); setQ(''); setResults([]);
  };

  const caption = d.caption ?? '';
  const shownCats = allCats ? CATEGORIES.map((c) => c.id) : Array.from(new Set([cat, 'stay', 'eat', 'nature', 'experiences', 'views'] as CategoryId[]));
  const title = m?.name ?? (d.author ? `Reel by @${d.author}` : 'This reel');
  return (
    <section className="bcard" aria-label={m ? `Reel for ${m.name}` : 'Add this reel’s place yourself'}>
      <button className="icon-btn bcard__close" aria-label="Close reel" onClick={onClose}>✕</button>
      <div className="bcard__media">
        {reelPhotos.length ? <Carousel key={reelPhotos.length} photos={reelPhotos} alt={`From the reel ${m ? `about ${m.name}` : ''}`} /> : <div className="bcard__nomedia muted small">No images from this reel</div>}
      </div>
      {reel?.framesState === 'loading' && <p className="muted small bcard__pad">Taking key frames from the video…</p>}
      {reel?.data && !d.video && <p className="muted small bcard__pad">Instagram didn’t share this reel’s video (usually because of licensed music), so only the cover is shown.</p>}
      <div className="bcard__body">
        {m ? (
          <div className="bcard__title">
            <CatIcon id={cat} size={36} />
            <div><strong>{m.name}</strong><div className="muted small">{categoryById(cat).label}</div></div>
          </div>
        ) : (
          <p className="small bcard__lead"><strong>We couldn’t find a place in this reel’s caption.</strong> <span className="muted">Add it yourself below.</span></p>
        )}
        {searching ? (
          <div className="bcard__find">
            <label className="bcard__label" htmlFor={`find-${title}`}>{place ? 'Location' : 'Where is it?'}</label>
            <div className="bcard__searchrow">
              <input id={`find-${title}`} className="bcard__input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search a place, e.g. Gentry Market Malibu" autoFocus />
              {place && <button className="bcard__x" aria-label="Cancel editing the location" onClick={() => { setSearching(false); setQ(''); }}>✕</button>}
            </div>
            {busy && <div className="muted small">Searching the map…</div>}
            {err && <div className="warn small">{err}</div>}
            {results.length > 0 && (
              <div className="bcard__results" role="listbox" aria-label="Places on the map">
                {results.map((r, i) => (
                  <button key={i} role="option" aria-selected={false} onClick={() => pick(r)}>
                    <strong>{r.name}</strong><small>{categoryById(r.category).label} · {r.address}</small>
                  </button>
                ))}
              </div>
            )}
            {q.trim().length >= 3 && !busy && !err && !results.length && <div className="muted small">Nothing on the map with that name. Try a shorter name or add the town.</div>}
            {place && <div className="muted small bcard__hint">Not listed? Drag the pin on the map to the right spot.</div>}
          </div>
        ) : m && (
          <div className="bcard__locwrap">
            <div className="bcard__label">Location</div>
            <div className="bloc">
              <div className="bloc__text">
                <strong>{m.address.split(',')[0] || m.name}</strong>
                <small>{m.address.split(',').slice(1).join(',').trim() || (place?.far ? 'Far from the rest of this collection' : '')}</small>
              </div>
              <button className="bloc__edit" onClick={() => setSearching(true)} aria-label={`Edit the location of ${m.name}`}>Edit</button>
            </div>
            {place?.far && <div className="warn small bcard__hint">This is far from the other places in this collection. Check it, or tap Edit.</div>}
            <div className="muted small bcard__hint">You can also drag the pin on the map.</div>
          </div>
        )}
        <div className="bcard__creator">
          {d.avatar ? <img src={d.avatar} alt="" /> : <span className="bcard__av" aria-hidden="true">{(d.author ?? '?')[0]?.toUpperCase()}</span>}
          <strong>{d.author ? `@${d.author}` : 'Instagram'}</strong>
          <a href={reelUrl(reel?.code ?? place?.code ?? '')} target="_blank" rel="noreferrer">Watch reel ↗</a>
        </div>
        {caption && (
          <p className={'bcard__caption' + (more ? '' : ' bcard__caption--short')}>{caption}</p>
        )}
        {caption.length > 180 && <button className="linkbtn" onClick={() => setMore(!more)}>{more ? 'Show less' : 'Show more'}</button>}
        {place && !place.manual && !place.sure && place.matches.length > 1 && (
          <div className="bcard__opts">
            <div className="small"><strong>Which place is it?</strong> <span className="muted">From “{place.phrase}”</span></div>
            {place.matches.map((o, i) => (
              <label key={i} className={'bopt' + (i === place.choice ? ' bopt--on' : '')}>
                <input type="radio" name={place.key} checked={i === place.choice} onChange={() => { onChange?.({ choice: i, keep: true }); onFocus?.(); }} />
                <span><strong>{o.name}</strong><small>{categoryById(o.category).label} · {o.address}</small></span>
              </label>
            ))}
          </div>
        )}
        <div className="bcard__label">Category</div>
        <div className="bcard__cats" role="group" aria-label="Category">
          {shownCats.map((id) => {
            const c = categoryById(id);
            return <button key={id} className={'pillbtn' + (id === cat ? ' pillbtn--on' : '')} aria-pressed={id === cat} onClick={() => patch({ category: id })}>{c.label}</button>;
          })}
          {!allCats && <button className="pillbtn" onClick={() => setAllCats(true)}>More…</button>}
        </div>
        <label className="bcard__label" htmlFor={`note-${title}`}>Notes</label>
        <textarea id={`note-${title}`} className="bcard__note" rows={2} value={note} onChange={(e) => patch({ note: e.target.value })} placeholder="e.g. go early, book ahead" />
        <div className="bcard__label">Photos · {chosen.length} chosen</div>
        <div className="bphotos">
          {tiles.map((src, i) => {
            const on = chosen.includes(src);
            return (
              <button key={i} className={'bphoto' + (on ? ' bphoto--on' : '')} aria-pressed={on} aria-label={`${on ? 'Remove' : 'Use'} photo ${i + 1}`} onClick={() => togglePhoto(src)}>
                <img src={src} alt="" />
              </button>
            );
          })}
          {chosen.length < 10 && <button className="bphoto bphoto--add" aria-label="Add your own photos" onClick={() => fileRef.current?.click()}>＋</button>}
          <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => { upload(e.target.files); e.target.value = ''; }} />
        </div>
        <div className="muted small">Tap the reel’s frames to choose them · ＋ adds your own</div>
        {place && <label className="check"><input type="checkbox" checked={place.keep} onChange={(e) => onChange?.({ keep: e.target.checked })} /> Add this place to the map</label>}
        {place?.manual && <button className="btn btn--primary bcard__done" onClick={onClose}>Done</button>}
      </div>
    </section>
  );
}

/** Search the map for a reel's place yourself (single pasted reel). */
export function FindOnMap({ near, onPick, open: startOpen }: { near: { lat: number; lng: number }; onPick: (r: SearchResult) => void; open: boolean }) {
  const [open, setOpen] = useState(startOpen);
  const [q, setQ] = useState('');
  const [results, setResults] = useState<SearchResult[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => setOpen((o) => o || startOpen), [startOpen]);
  useEffect(() => {
    const text = q.trim();
    if (text.length < 3) { setResults([]); return; }
    let live = true;
    const t = setTimeout(async () => {
      setBusy(true); setErr('');
      try { const rs = await searchPlaces(text, near, [], 6); if (live) setResults(rs); }
      catch { if (live) setErr('The map search isn’t answering right now. Try again in a moment.'); }
      finally { if (live) setBusy(false); }
    }, 450);
    return () => { live = false; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);
  if (!open) return <button className="linkbtn" onClick={() => setOpen(true)}>Not the right place? Search the map yourself</button>;
  return (
    <div className="bcard__find findmap">
      {startOpen && <p className="small findmap__lead"><strong>We couldn’t find this reel’s place.</strong> <span className="muted">Add it yourself: search the map, then choose the category and photos on the next card.</span></p>}
      <label className="bcard__label" htmlFor="findmap-q">Where is it?</label>
      <input id="findmap-q" className="bcard__input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search a place, e.g. Wildkogel Rodelbahn" />
      {busy && <div className="muted small">Searching the map…</div>}
      {err && <div className="warn small">{err}</div>}
      {results.length > 0 && (
        <div className="bcard__results" role="listbox" aria-label="Places on the map">
          {results.map((r, i) => (
            <button key={i} role="option" aria-selected={false} onClick={() => onPick(r)}>
              <strong>{r.name}</strong><small>{categoryById(r.category).label} · {r.address}</small>
            </button>
          ))}
        </div>
      )}
      {q.trim().length >= 3 && !busy && !err && !results.length && <div className="muted small">Nothing on the map with that name. Try a shorter name or add the town.</div>}
    </div>
  );
}

/** Pasted a collection link: explain, offer the one-time bookmark, open the collection. */
export function CollectionImport({ link }: { link: { user: string; name: string; url: string } }) {
  const ref = useRef<HTMLAnchorElement>(null);
  const [hint, setHint] = useState(false);
  // React won't render javascript: links, so the bookmark's address is set directly.
  useEffect(() => { ref.current?.setAttribute('href', bookmarkletHref(window.location.origin)); }, []);
  const phone = typeof window !== 'undefined' && window.matchMedia('(max-width: 720px)').matches;
  return (
    <div className="coll">
      <div className="coll__det">
        <span className="coll__th" aria-hidden="true">🗂️</span>
        <div><strong>Saved collection “{link.name}”</strong><div className="muted small">Instagram only shows this to you, so we read it in your browser.</div></div>
      </div>
      {phone && <p className="warn small">Importing a whole collection works on a computer. On your phone, paste one reel link at a time.</p>}
      <div className="coll__setup">
        <strong>One-time setup:</strong> drag this button to your bookmarks bar
        <div>
          {/* eslint-disable-next-line jsx-a11y/anchor-is-valid */}
          <a ref={ref} className="coll__bm" onClick={(e) => { e.preventDefault(); setHint(true); }} draggable>📍 Send to Travel Maps</a>
        </div>
        <div className="muted small">{hint ? 'Drag it up to your bookmarks bar instead of clicking it here.' : 'Show the bookmarks bar: ⌘⇧B on Mac, Ctrl+Shift+B on Windows.'}</div>
      </div>
      <button className="btn btn--primary" onClick={() => window.open(link.url, '_blank', 'noopener')}>Open collection on Instagram ↗</button>
      <p className="muted small">Then click “Send to Travel Maps” on that tab. We’ll wait here.</p>
    </div>
  );
}
