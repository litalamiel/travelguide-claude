import { useEffect, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import type { CategoryId, DayPlan, PendingPlace, Place } from './types';
import { KIDS, STAR, categoryById } from './categories';
import { googleOn, loadGoogle, onGoogleRefused } from './google';
import { googleKit } from './googleMap';

// Free OpenStreetMap vector tiles from OpenFreeMap — no API key, live and zoomable.
// With a Google key and a look switched on (src/google.ts), the same component draws on Google Maps instead.
export const MAP_STYLE = 'https://tiles.openfreemap.org/styles/positron';

/** Natural map colors: light gray land, blue water, green parks. */
const MAP_TINT = { land: '#F1F2EF', water: '#A9D3E6', green: '#CFE5CB', building: '#E8EAE6', label: '#5F6E78' };
export function tintMap(m: maplibregl.Map) {
  for (const l of m.getStyle()?.layers ?? []) {
    const id = l.id;
    try {
      if (l.type === 'background') m.setPaintProperty(id, 'background-color', MAP_TINT.land);
      else if (l.type === 'fill' && /water|ocean|sea/.test(id)) m.setPaintProperty(id, 'fill-color', MAP_TINT.water);
      else if (l.type === 'line' && /waterway|river/.test(id)) m.setPaintProperty(id, 'line-color', MAP_TINT.water);
      else if (l.type === 'fill' && /park|wood|forest|grass|landcover|garden/.test(id)) m.setPaintProperty(id, 'fill-color', MAP_TINT.green);
      else if (l.type === 'fill' && /building/.test(id)) m.setPaintProperty(id, 'fill-color', MAP_TINT.building);
      else if (l.type === 'fill' && /landuse|residential/.test(id)) m.setPaintProperty(id, 'fill-color', MAP_TINT.land);
      else if (l.type === 'symbol' && (l.layout as Record<string, unknown> | undefined)?.['text-field']) m.setPaintProperty(id, 'text-color', MAP_TINT.label);
    } catch { /* layer without that property */ }
  }
}
export const DAY_COLORS = ['#2C6FA6', '#C8643B', '#3B7A35', '#7A4B8C', '#1F8A8A', '#B0446E', '#B98320', '#5E6672'];

interface Props {
  places: Place[];
  selectedId?: string;
  onSelect: (id: string) => void;
  onCenterChange: (c: { lat: number; lng: number }) => void;
  plan?: DayPlan[];
  activeDay?: number;
  flyTo?: { lat: number; lng: number; key: number; keepZoom?: boolean };
  preview?: PendingPlace;
  onPreviewMove?: (lat: number, lng: number) => void;
  /** Places found while importing many reels: solid = clear match, dashed = needs a pick, faded = not kept. */
  bulk?: { key: string; lat: number; lng: number; category: CategoryId; sure: boolean; keep: boolean; name: string }[];
  bulkFocus?: string;
  onBulkSelect?: (key: string) => void;
  /** The open reel's pin can be dragged to fix its spot. */
  onBulkMove?: (key: string, lat: number, lng: number) => void;
  /** Selling: 'preview' = buyer's preview (locked places are dark lock pins), 'creator' = small lock badge on paid places. */
  lockMode?: 'preview' | 'creator';
  freeSet?: Set<string>;
  onLocked?: () => void;
  /** Creator's photo (URL) or initial, shown on open pins in the buyer's preview. */
  creatorBadge?: { avatar?: string; letter: string };
  /** Change to fit every place in view (e.g. when the buyer's preview opens). */
  fitKey?: number;
  /** The map is a picture inside a page, not the whole screen. */
  embed?: boolean;
}

/** The pins worth framing: drops far-away outliers (e.g. one pin in another country) when most pins are close together. */

const TAG_ZOOM = 9;

// The Google kit answers the same calls as MapLibre, as far as this file uses them.
const kit = (googleOn ? googleKit : maplibregl) as typeof maplibregl;

/** The free map draws right away; Google's code has to arrive first. */
/** A picture address made safe inside style="…url('…')": other people's maps are shown here too. */
const cssUrl = (u: string) => u.replace(/['"()<>\\\s]/g, (ch) => encodeURIComponent(ch).replace(/'/g, '%27').replace(/\(/g, '%28').replace(/\)/g, '%29'));

export default function MapView(props: Props) {
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>(googleOn ? 'loading' : 'ready');
  useEffect(() => {
    if (!googleOn) return;
    let alive = true;
    const fail = () => { if (alive) setState('failed'); };
    loadGoogle().then(() => { if (alive) setState((s) => (s === 'loading' ? 'ready' : s)); }, fail);
    const off = onGoogleRefused(fail);
    return () => { alive = false; off(); };
  }, []);
  if (state === 'failed') return <div className="map map--failed" role="status">The map can’t load right now. Your places are safe.</div>;
  if (state === 'loading') return <div className="map" />;
  return <MapCanvas {...props} />;
}

function MapCanvas({ places, selectedId, onSelect, onCenterChange, plan, activeDay, flyTo, preview, onPreviewMove, bulk, bulkFocus, onBulkSelect, onBulkMove, lockMode, freeSet, onLocked, creatorBadge, fitKey, embed = false }: Props) {
  const lockedRef = useRef(onLocked);
  lockedRef.current = onLocked;
  const bulkMarkers = useRef<maplibregl.Marker[]>([]);
  const bulkSelect = useRef(onBulkSelect);
  bulkSelect.current = onBulkSelect;
  const bulkMove = useRef(onBulkMove);
  bulkMove.current = onBulkMove;
  const previewMarker = useRef<maplibregl.Marker>();
  const moveRef = useRef(onPreviewMove);
  moveRef.current = onPreviewMove;
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<maplibregl.Map>();
  const markers = useRef<maplibregl.Marker[]>([]);
  const loaded = useRef(false);
  // Last fit-all-pins, redone if the map's size changes right after (e.g. the places list appears).
  const fitRef = useRef<() => void>();
  const fitAt = useRef(0);

  useEffect(() => {
    if (!el.current) return;
    const m = new kit.Map({
      container: el.current,
      style: MAP_STYLE,
      center: [2.33, 48.862],
      zoom: 11.5,
      // Inside a page that scrolls, one finger or the wheel scrolls the page, not the map.
      cooperativeGestures: embed,
      attributionControl: { compact: true },
    });
    if (!googleOn) {
      m.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-left');
      m.addControl(new maplibregl.GeolocateControl({}), 'top-left');
    }
    m.on('moveend', () => { const c = m.getCenter(); onCenterChange({ lat: c.lat, lng: c.lng }); });
    // Color the map before its first tiles draw, so it never shows in gray first.
    m.on('style.load', () => tintMap(m));
    m.on('load', () => {
      loaded.current = true;
      if (googleOn) { m.fire('routes:refresh'); return; }
      m.addSource('routes', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      m.addLayer({
        id: 'routes', type: 'line', source: 'routes',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': ['get', 'color'], 'line-width': ['get', 'width'], 'line-opacity': ['get', 'opacity'], 'line-dasharray': [1, 1.5] },
      });
      m.fire('routes:refresh');
    });
    map.current = m;
    // The places list beside the map can appear or hide, so follow the container's size, not just the window's.
    // Only on a real size change: resizing also stops a running camera animation (like fitting the pins).
    let size = '';
    const ro = new ResizeObserver(() => {
      const c = m.getContainer(); if (!c.clientWidth) return; // hidden behind the home page
      const now = `${c.clientWidth}x${c.clientHeight}`;
      if (now !== size) {
        const first = !size; size = now;
        if (!first) { m.resize(); if (Date.now() - fitAt.current < 2000) fitRef.current?.(); }
      }
    });
    if (el.current) ro.observe(el.current);
    return () => { ro.disconnect(); m.remove(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Pins
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    markers.current.forEach((mk) => mk.remove());
    markers.current = places.map((p) => {
      const c = categoryById(p.category);
      const isFree = !freeSet || freeSet.has(p.id);
      if (lockMode === 'preview' && !isFree) {
        const lk = document.createElement('button');
        lk.className = 'lockpin';
        lk.setAttribute('aria-label', 'Locked place');
        lk.innerHTML = '<svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 11h14v10H5zM8 11V8a4 4 0 0 1 8 0v3"/></svg>';
        lk.addEventListener('click', (e) => { e.stopPropagation(); lockedRef.current?.(); });
        return new kit.Marker({ element: lk, anchor: 'center' }).setLngLat([p.lng, p.lat]).addTo(m);
      }
      const dayIndex = plan?.findIndex((d) => d.places.some((q) => q.id === p.id)) ?? -1;
      const stop = dayIndex >= 0 ? plan![dayIndex].places.findIndex((q) => q.id === p.id) + 1 : 0;
      const btn = document.createElement('button');
      btn.className = 'pin' + (p.ifTime && !p.mustSee ? ' pin--maybe' : '') + (p.id === selectedId ? ' pin--selected' : '') + (plan && activeDay && dayIndex + 1 !== activeDay ? ' pin--dim' : '');
      btn.setAttribute('aria-label', `${p.name}, ${c.label}${p.mustSee ? ', must do' : p.ifTime ? ', if you have time' : ''}${p.kids ? ', kids friendly' : ''}`);
      const color = plan && dayIndex >= 0 ? DAY_COLORS[dayIndex % DAY_COLORS.length] : c.color;
      const inner = stop
        ? `<span class="pin__num">${stop}</span>`
        : `<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"><path d="${c.icon}"/></svg>`;
      btn.innerHTML = `<span class="pin__shape" style="background:${color}"></span><span class="pin__inner">${inner}</span>` +
        `<span class="pin__tag" aria-hidden="true" style="color:${c.color}">${c.label}</span>` +
        (p.mustSee ? `<span class="pin__star"><svg aria-hidden="true" width="11" height="11" viewBox="0 0 24 24" fill="#fff"><path d="${STAR}"/></svg></span>` : '') +
        (p.kids ? `<span class="pin__kids" aria-hidden="true">${KIDS.text}</span>` : '') +
        (lockMode === 'creator' && !isFree ? '<span class="pin__paid" aria-hidden="true"><svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round"><path d="M5 11h14v10H5zM8 11V8a4 4 0 0 1 8 0v3"/></svg></span>' : '') +
        (lockMode === 'preview' && creatorBadge ? (creatorBadge.avatar ? `<span class="pin__badge" style="background-image:url('${cssUrl(creatorBadge.avatar)}')"></span>` : `<span class="pin__badge pin__badge--letter">${creatorBadge.letter.replace(/[<>&"']/g, '')}</span>`) :
        p.source === 'reel' ? (p.photos?.[0] ? `<span class="pin__badge" style="background-image:url('${cssUrl(p.photos[0])}')"></span>` : '<span class="pin__badge pin__badge--play">▶</span>') : '');
      btn.addEventListener('click', (e) => { e.stopPropagation(); onSelect(p.id); });
      return new kit.Marker({ element: btn, anchor: 'center' }).setLngLat([p.lng, p.lat]).addTo(m);
    });
    layoutTags();
  }, [places, selectedId, plan, activeDay, onSelect, lockMode, freeSet, creatorBadge]);

  // Category name tags under pins (pick C): shown when zoomed in, hidden where they would overlap.
  function layoutTags() {
    const m = map.current;
    if (!m) return;
    const box = m.getContainer();
    const on = m.getZoom() >= TAG_ZOOM;
    box.classList.toggle('map--tags', on);
    if (!on) return;
    const taken: { x: number; y: number }[] = [];
    // Selected pin first so its tag wins; then the rest in order.
    const ms = [...markers.current].sort((a, b) => Number(b.getElement().classList.contains('pin--selected')) - Number(a.getElement().classList.contains('pin--selected')));
    const pts = markers.current.map((mk) => m.project(mk.getLngLat()));
    for (const mk of ms) {
      const tag = mk.getElement().querySelector<HTMLElement>('.pin__tag');
      if (!tag) continue;
      const pt = m.project(mk.getLngLat());
      // Hide a tag that would collide with another tag, or sit under another pin.
      const clash = taken.some((q) => Math.abs(q.x - pt.x) < 76 && Math.abs(q.y - pt.y) < 40)
        || pts.some((q) => (q.x !== pt.x || q.y !== pt.y) && Math.abs(q.x - pt.x) < 48 && q.y - pt.y > -8 && q.y - pt.y < 54);
      tag.classList.toggle('pin__tag--hide', clash);
      if (!clash) taken.push({ x: pt.x, y: pt.y });
    }
  }
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    m.on('zoomend', layoutTags);
    return () => { m.off('zoomend', layoutTags); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Fit all places in view on request.
  useEffect(() => {
    const m = map.current;
    if (!m || !fitKey || !places.length) return;
    const b = new kit.LngLatBounds();
    // Every pin, so the zoom level depends on how spread out the map's pins are.
    places.forEach((p) => b.extend([p.lng, p.lat]));
    fitRef.current = () => {
      const c = m.getContainer();
      const phone = window.innerWidth <= 720;
      // Padding leaves room for the pin heads and tags, and on phones for the places sheet; capped so a small map still has room.
      const pad = embed ? 34 : phone
        ? { top: 70, bottom: Math.min(Math.round(window.innerHeight * 0.42), c.clientHeight - 140), left: 66, right: 36 }
        : { top: 70, bottom: 90, left: 80, right: 60 };
      m.fitBounds(b, { padding: pad, maxZoom: 15, duration: 0 });
    };
    fitAt.current = Date.now();
    fitRef.current();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitKey]);

  // Bulk import pins
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    bulkMarkers.current.forEach((mk) => mk.remove());
    bulkMarkers.current = (bulk ?? []).map((b) => {
      const c = categoryById(b.category);
      const btn = document.createElement('button');
      btn.className = 'pin pin--bulk' + (b.sure ? '' : ' pin--unsure') + (b.keep ? '' : ' pin--off') + (b.key === bulkFocus ? ' pin--selected' : '');
      btn.setAttribute('aria-label', `${b.name}, ${c.label}${b.sure ? '' : ', needs a pick'}`);
      btn.innerHTML = `<span class="pin__shape" style="background:${b.sure || b.keep ? c.color : '#fff'};${b.sure || b.keep ? '' : `border-color:${c.color}`}"></span><span class="pin__inner"><svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="${b.sure || b.keep ? '#fff' : c.color}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="${c.icon}"/></svg></span>`;
      btn.addEventListener('click', (e) => { e.stopPropagation(); bulkSelect.current?.(b.key); });
      const drag = b.key === bulkFocus && !!bulkMove.current;
      const mk = new kit.Marker({ element: btn, anchor: 'center', draggable: drag }).setLngLat([b.lng, b.lat]).addTo(m);
      if (drag) mk.on('dragend', () => { const ll = mk.getLngLat(); bulkMove.current?.(b.key, ll.lat, ll.lng); });
      return mk;
    });
  }, [bulk, bulkFocus]);

  // Keep every found place in view while reels are being read.
  const bulkCount = bulk?.length ?? 0;
  useEffect(() => {
    const m = map.current;
    if (!m || !bulk?.length) return;
    const b = new kit.LngLatBounds();
    bulk.forEach((p) => b.extend([p.lng, p.lat]));
    const phone = window.innerWidth <= 720;
    m.fitBounds(b, { padding: phone ? { top: 60, bottom: Math.round(window.innerHeight * 0.5), left: 40, right: 40 } : { top: 80, bottom: 80, left: 420, right: 80 }, maxZoom: 13, duration: 600 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bulkCount]);

  // Day routes
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    const draw = () => {
      const lines = (plan ?? []).map((d, i) => ({
        color: DAY_COLORS[i % DAY_COLORS.length], width: activeDay === d.day ? 5 : 3, opacity: !activeDay || activeDay === d.day ? 0.9 : 0.25,
        path: [...d.places, ...(d.stay ? [d.stay] : [])].map((p): [number, number] => [p.lng, p.lat]),
      })).filter((l) => l.path.length > 1);
      if (googleOn) { (m as unknown as InstanceType<typeof googleKit.Map>).drawRoutes(lines); return; }
      const src = m.getSource('routes') as maplibregl.GeoJSONSource | undefined;
      if (!src) return;
      src.setData({
        type: 'FeatureCollection',
        features: lines.map(({ path, ...properties }) => ({ type: 'Feature' as const, properties, geometry: { type: 'LineString' as const, coordinates: path } })),
      });
    };
    if (loaded.current) draw(); else m.once('routes:refresh', draw);
  }, [plan, activeDay]);

  // Fit to the active day or the whole plan
  useEffect(() => {
    const m = map.current;
    if (!m || !plan?.length) return;
    const pts = (activeDay ? plan.filter((d) => d.day === activeDay) : plan).flatMap((d) => [...d.places, ...(d.stay ? [d.stay] : [])]);
    if (!pts.length) return;
    const b = new kit.LngLatBounds();
    pts.forEach((p) => b.extend([p.lng, p.lat]));
    m.fitBounds(b, { padding: 90, maxZoom: 15, duration: 600 });
  }, [plan, activeDay]);

  // Preview pin (not saved yet). Draggable so the user can nudge it onto the right spot.
  const previewKey = preview ? `${preview.name}|${preview.category}` : '';
  useEffect(() => {
    const m = map.current;
    previewMarker.current?.remove();
    previewMarker.current = undefined;
    if (!m || !preview) return;
    const c = categoryById(preview.category);
    const el = document.createElement('div');
    el.className = 'pin pin--preview';
    el.innerHTML = `<span class="pin__halo"></span><span class="pin__shape" style="background:${c.color}"></span><span class="pin__inner"><svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"><path d="${c.icon}"/></svg></span><span class="pin__label">Drag to adjust</span>`;
    const mk = new kit.Marker({ element: el, anchor: 'center', draggable: true }).setLngLat([preview.lng, preview.lat]).addTo(m);
    mk.on('dragend', () => { const ll = mk.getLngLat(); moveRef.current?.(ll.lat, ll.lng); });
    previewMarker.current = mk;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [previewKey, !!preview]);

  useEffect(() => {
    if (flyTo && map.current) {
      const h = map.current.getContainer().clientHeight;
      const phone = window.innerWidth <= 720;
      if (flyTo.keepZoom) {
        // Clicking a pin: don't zoom. Pan only when the pin is off screen or under the place card.
        const m = map.current;
        const w = m.getContainer().clientWidth;
        const pt = m.project([flyTo.lng, flyTo.lat]);
        const left = document.querySelector('.itin') && !phone ? 420 : 40;
        const right = phone ? w - 40 : w - 420;
        const bottom = phone ? h * 0.3 : h - 40;
        if (pt.x < left || pt.x > right || pt.y < 40 || pt.y > bottom) {
          m.easeTo({ center: [flyTo.lng, flyTo.lat], offset: [phone ? 0 : (left - (w - right)) / 2, phone ? -h * 0.32 : 0], duration: 500 });
        }
        return;
      }
      // On phones the confirm sheet covers the lower part, so keep the pin in the top third.
      map.current.flyTo({ center: [flyTo.lng, flyTo.lat], zoom: Math.max(map.current.getZoom(), 14), offset: [0, phone ? -h * 0.28 : 0] });
    }
  }, [flyTo]);

  return <div ref={el} className="map" role="application" aria-label="Map of your places" />;
}
