// The addresses anyone can open: mytravelmaps.app/<store>, mytravelmaps.app/<store>/<map name>, and mytravelmaps.app/map/<id>,
// which was shared before maps had names in their address. vercel.json sends them all to the app.
export type PublicRoute = { store: string } | { map: string } | { store: string; name: string };

export function publicRoute(path: string): PublicRoute | undefined {
  const map = /^\/map\/([0-9a-f-]{36})\/?$/i.exec(path)?.[1];
  if (map) return { map: map.toLowerCase() };
  const named = /^\/([a-z0-9][a-z0-9-]{1,29})\/([^/]+)\/?$/i.exec(path);
  if (named && named[1].toLowerCase() !== 'map') try { return { store: named[1].toLowerCase(), name: decodeURIComponent(named[2]).toLowerCase() }; } catch { return undefined; }
  const store = /^\/([a-z0-9][a-z0-9-]{1,29})\/?$/i.exec(path)?.[1];
  // The app itself may live in a folder (GitHub Pages).
  return store && `/${store}` !== import.meta.env.BASE_URL.replace(/\/$/, '') ? { store: store.toLowerCase() } : undefined;
}
export const storeLink = (handle: string) => `${window.location.origin}/${handle}`;
export const mapPath = (handle: string, slug: string) => `/${handle}/${encodeURIComponent(slug)}`;
/** The home page, also from a public page, where "#welcome" alone would stay on that page. */
export const HOME = publicRoute(window.location.pathname) ? '/#welcome' : '#welcome';
