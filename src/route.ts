// The addresses anyone can open: mytravelmaps.app/<store> and mytravelmaps.app/map/<id>. vercel.json sends both to the app.
export type PublicRoute = { store: string } | { map: string };

export function publicRoute(path: string): PublicRoute | undefined {
  const map = /^\/map\/([0-9a-f-]{36})\/?$/i.exec(path)?.[1];
  if (map) return { map: map.toLowerCase() };
  const store = /^\/([a-z0-9][a-z0-9-]{1,29})\/?$/i.exec(path)?.[1];
  // The app itself may live in a folder (GitHub Pages).
  return store && `/${store}` !== import.meta.env.BASE_URL.replace(/\/$/, '') ? { store: store.toLowerCase() } : undefined;
}
export const storeLink = (handle: string) => `${window.location.origin}/${handle}`;
/** The home page, also from a public page, where "#welcome" alone would stay on that page. */
export const HOME = publicRoute(window.location.pathname) ? '/#welcome' : '#welcome';
