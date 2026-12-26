// Google Maps behind the few map calls MapView uses, so the pins, routes and framing are written once.
// Zoom levels follow MapLibre (512px tiles), which is one less than Google's.
import { GOOGLE_LOOK } from './google';

type LL = { lng: number; lat: number };
type Pad = number | { top: number; bottom: number; left: number; right: number };
type Pt = { x: number; y: number };

const SOFT: google.maps.MapTypeStyle[] = [
  { featureType: 'poi', stylers: [{ visibility: 'off' }] },
  { featureType: 'poi.park', elementType: 'geometry', stylers: [{ visibility: 'on' }, { color: '#CFE5CB' }] },
  { featureType: 'poi.park', elementType: 'labels.text', stylers: [{ visibility: 'on' }] },
  { featureType: 'transit', elementType: 'labels.icon', stylers: [{ visibility: 'off' }] },
  { featureType: 'landscape', elementType: 'geometry', stylers: [{ color: '#F1F2EF' }] },
  { featureType: 'landscape.natural.landcover', elementType: 'geometry', stylers: [{ color: '#E3EEDF' }] },
  { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#A9D3E6' }] },
  { featureType: 'road', elementType: 'geometry.fill', stylers: [{ color: '#FFFFFF' }] },
  { featureType: 'road', elementType: 'geometry.stroke', stylers: [{ color: '#E0E3DF' }] },
  { featureType: 'road', elementType: 'labels.icon', stylers: [{ visibility: 'off' }] },
  { elementType: 'labels.text.fill', stylers: [{ color: '#5F6E78' }] },
  { elementType: 'labels.text.stroke', stylers: [{ color: '#FFFFFF' }] },
];

const RAD = Math.PI / 180;
/** Position on a world 256px wide (Web Mercator). */
const world = ({ lat, lng }: LL): Pt => {
  const s = Math.min(Math.max(Math.sin(lat * RAD), -0.9999), 0.9999);
  return { x: 256 * (0.5 + lng / 360), y: 256 * (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) };
};
const unworld = ({ x, y }: Pt): LL => ({ lng: (x / 256 - 0.5) * 360, lat: Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / 256))) / RAD });

/** Center and Google zoom that show the whole box inside the padding. */
export function frame(sw: LL, ne: LL, w: number, h: number, padding: Pad, maxZoom: number): { center: LL; zoom: number } {
  const p = typeof padding === 'number' ? { top: padding, bottom: padding, left: padding, right: padding } : padding;
  const a = world(sw), b = world(ne);
  const availW = Math.max(w - p.left - p.right, 40), availH = Math.max(h - p.top - p.bottom, 40);
  const fit = Math.min(Math.log2(availW / Math.max(b.x - a.x, 1e-9)), Math.log2(availH / Math.max(a.y - b.y, 1e-9)));
  const zoom = Math.max(1, Math.min(Math.floor(fit), Math.floor(maxZoom + 1)));
  const k = 2 ** zoom;
  // The middle of the free area, not of the whole map, is where the box goes.
  return { zoom, center: unworld({ x: (a.x + b.x) / 2 - (p.left - p.right) / 2 / k, y: (a.y + b.y) / 2 - (p.top - p.bottom) / 2 / k }) };
}

class Bounds {
  sw?: LL; ne?: LL;
  extend([lng, lat]: [number, number]) {
    this.sw = { lng: Math.min(lng, this.sw?.lng ?? lng), lat: Math.min(lat, this.sw?.lat ?? lat) };
    this.ne = { lng: Math.max(lng, this.ne?.lng ?? lng), lat: Math.max(lat, this.ne?.lat ?? lat) };
    return this;
  }
}

class GMap {
  g: google.maps.Map;
  private el: HTMLElement;
  private fns = new Map<string, Set<() => void>>();
  private routes: google.maps.Polyline[] = [];
  private gone = false;

  constructor(o: { container: HTMLElement; center: [number, number]; zoom: number; cooperativeGestures: boolean }) {
    this.el = o.container;
    const inner = document.createElement('div');
    inner.style.cssText = 'position:absolute;inset:0';
    this.el.append(inner);
    this.g = new google.maps.Map(inner, {
      center: { lng: o.center[0], lat: o.center[1] }, zoom: Math.round(o.zoom + 1), minZoom: 2,
      gestureHandling: o.cooperativeGestures ? 'cooperative' : 'greedy',
      disableDefaultUI: true, clickableIcons: false, keyboardShortcuts: true,
      styles: GOOGLE_LOOK === 'soft' ? SOFT : [],
    });
    this.controls();
    this.g.addListener('idle', () => this.fire('moveend'));
    this.g.addListener('zoom_changed', () => this.fire('zoomend'));
    google.maps.event.addListenerOnce(this.g, 'idle', () => this.fire('load'));
  }
  /** Zoom and "where am I" buttons, looking the same as on the free map. */
  private controls() {
    const corner = document.createElement('div');
    corner.className = 'maplibregl-ctrl-top-left';
    const group = () => { const d = document.createElement('div'); d.className = 'maplibregl-ctrl maplibregl-ctrl-group'; corner.append(d); return d; };
    const button = (to: HTMLElement, cls: string, label: string, run: () => void) => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = cls; b.title = label; b.setAttribute('aria-label', label);
      b.innerHTML = '<span class="maplibregl-ctrl-icon" aria-hidden="true"></span>';
      b.addEventListener('click', run);
      to.append(b);
    };
    const zoom = group();
    button(zoom, 'maplibregl-ctrl-zoom-in', 'Zoom in', () => this.g.setZoom((this.g.getZoom() ?? 12) + 1));
    button(zoom, 'maplibregl-ctrl-zoom-out', 'Zoom out', () => this.g.setZoom((this.g.getZoom() ?? 12) - 1));
    if (navigator.geolocation) button(group(), 'maplibregl-ctrl-geolocate', 'Find my location', () => navigator.geolocation.getCurrentPosition((p) => {
      if (this.gone) return;
      const at = { lat: p.coords.latitude, lng: p.coords.longitude };
      this.me?.setMap(null);
      this.me = new google.maps.Marker({ map: this.g, position: at, clickable: false, icon: { path: google.maps.SymbolPath.CIRCLE, scale: 8, fillColor: '#1DA1F2', fillOpacity: 1, strokeColor: '#fff', strokeWeight: 2 } });
      this.g.moveCamera({ center: at, zoom: Math.max(this.g.getZoom() ?? 0, 15) });
    }));
    this.el.append(corner);
  }
  private me?: google.maps.Marker;

  on(ev: string, fn: () => void) { (this.fns.get(ev) ?? this.fns.set(ev, new Set()).get(ev)!).add(fn); return this; }
  off(ev: string, fn: () => void) { this.fns.get(ev)?.delete(fn); return this; }
  once(ev: string, fn: () => void) { const f = () => { this.off(ev, f); fn(); }; return this.on(ev, f); }
  fire(ev: string) { if (!this.gone) [...(this.fns.get(ev) ?? [])].forEach((fn) => fn()); return this; }

  getContainer() { return this.el; }
  getCenter(): LL { const c = this.g.getCenter()!; return { lat: c.lat(), lng: c.lng() }; }
  getZoom() { return (this.g.getZoom() ?? 12) - 1; }
  resize() { /* Google follows its container by itself */ }
  project(at: LL | [number, number]): Pt {
    const k = 2 ** (this.g.getZoom() ?? 12);
    const c = world(this.getCenter()), p = world(Array.isArray(at) ? { lng: at[0], lat: at[1] } : at);
    return { x: (p.x - c.x) * k + this.el.clientWidth / 2, y: (p.y - c.y) * k + this.el.clientHeight / 2 };
  }
  fitBounds(b: Bounds, o: { padding: Pad; maxZoom: number; duration?: number }) {
    if (!b.sw || !b.ne || !this.el.clientWidth) return;
    this.g.moveCamera(frame(b.sw, b.ne, this.el.clientWidth, this.el.clientHeight, o.padding, o.maxZoom));
  }
  /** `offset` is where the point ends up, in pixels from the middle of the map. */
  private aim(center: [number, number], offset: [number, number] = [0, 0], zoom: number): LL {
    const k = 2 ** zoom, p = world({ lng: center[0], lat: center[1] });
    return unworld({ x: p.x - offset[0] / k, y: p.y - offset[1] / k });
  }
  easeTo(o: { center: [number, number]; offset?: [number, number]; duration?: number }) { this.g.panTo(this.aim(o.center, o.offset, this.g.getZoom() ?? 12)); }
  flyTo(o: { center: [number, number]; offset?: [number, number]; zoom: number }) {
    const zoom = Math.round(o.zoom + 1);
    this.g.moveCamera({ zoom, center: this.aim(o.center, o.offset, zoom) });
  }
  drawRoutes(lines: { color: string; width: number; opacity: number; path: [number, number][] }[]) {
    this.routes.forEach((r) => r.setMap(null));
    this.routes = lines.map((l) => new google.maps.Polyline({
      map: this.g, clickable: false, strokeOpacity: 0, path: l.path.map(([lng, lat]) => ({ lng, lat })),
      icons: [{ icon: { path: 'M 0,-1 0,1', strokeColor: l.color, strokeOpacity: l.opacity, strokeWeight: l.width, scale: l.width / 2 }, offset: '0', repeat: `${l.width * 2.5}px` }],
    }));
  }
  remove() {
    this.gone = true;
    this.fns.clear();
    google.maps.event.clearInstanceListeners(this.g);
    this.el.replaceChildren();
  }
}

/** An HTML pin on the Google map, centered on its spot. */
class GMarker {
  private box = document.createElement('div');
  private at!: google.maps.LatLng;
  private view?: google.maps.OverlayView;
  private ended = new Set<() => void>();
  constructor(private o: { element: HTMLElement; anchor?: string; draggable?: boolean }) {
    this.box.style.cssText = 'position:absolute;transform:translate(-50%,-50%)';
    // MapLibre positions its pins; their stars and badges hang from them, so they need a position here too.
    o.element.style.position = 'relative';
    this.box.append(o.element);
    if (o.draggable) this.drag();
  }
  getElement() { return this.o.element; }
  getLngLat(): LL { return { lat: this.at.lat(), lng: this.at.lng() }; }
  setLngLat([lng, lat]: [number, number]) { this.at = new google.maps.LatLng(lat, lng); this.place(); return this; }
  on(_: 'dragend', fn: () => void) { this.ended.add(fn); return this; }
  private place() {
    const p = this.view?.getProjection()?.fromLatLngToDivPixel(this.at);
    if (p) { this.box.style.left = `${p.x}px`; this.box.style.top = `${p.y}px`; }
  }
  addTo(m: GMap) {
    const v = new google.maps.OverlayView();
    v.onAdd = () => {
      v.getPanes()!.overlayMouseTarget.append(this.box);
      if (this.o.draggable) google.maps.OverlayView.preventMapHitsAndGesturesFrom(this.box);
      else google.maps.OverlayView.preventMapHitsFrom(this.box);
    };
    v.draw = () => this.place();
    v.onRemove = () => this.box.remove();
    this.view = v;
    v.setMap(m.g);
    return this;
  }
  remove() { this.view?.setMap(null); this.view = undefined; this.box.remove(); return this; }
  private drag() {
    const el = this.o.element;
    el.style.touchAction = 'none';
    el.addEventListener('pointerdown', (e) => {
      const proj = this.view?.getProjection();
      const from = proj?.fromLatLngToDivPixel(this.at);
      if (!proj || !from || e.button) return;
      e.preventDefault();
      el.setPointerCapture(e.pointerId);
      let moved = false;
      const move = (ev: PointerEvent) => {
        const dx = ev.clientX - e.clientX, dy = ev.clientY - e.clientY;
        if (!moved && Math.hypot(dx, dy) < 3) return;
        moved = true;
        const to = proj.fromDivPixelToLatLng(new google.maps.Point(from.x + dx, from.y + dy));
        if (to) { this.at = to; this.place(); }
      };
      const up = () => {
        el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up);
        if (moved) this.ended.forEach((fn) => fn());
      };
      el.addEventListener('pointermove', move); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    });
  }
}

export const googleKit = { Map: GMap, Marker: GMarker, LngLatBounds: Bounds };
