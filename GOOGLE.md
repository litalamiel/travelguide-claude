# Google Maps

The map and the place search can run on Google. They switch together, because Google's terms don't allow its place results on another company's map.

## Switch it on
1. In Google Cloud: a project with billing, **Maps JavaScript API** and **Places API (New)** turned on, and an API key limited to those two APIs and to `https://mytravelmaps.app/*` and `https://travelguide-claude.vercel.app/*`.
2. In Vercel: add the key as `VITE_GOOGLE_MAPS_API_KEY`, then redeploy. The key ends up in the page, as every Google map key does; the website limit is what protects it.
3. Try it: add `?google=soft` (the site's own map colors, no business icons) or `?google=classic` (Google's usual colors) to the site's address.
4. For everyone: set `LIVE` in `src/google.ts` to `'soft'` or `'classic'`.

## How it works
- `src/google.ts` has the switch, the search and the monthly refresh. `src/googleMap.ts` answers the same calls as MapLibre, so `src/MapView.tsx` draws pins and routes once for both.
- If Google's search fails or is over its limit, the free search answers. If the key is refused, the map shows a short message.

## Google's rules the code follows
- A spot from Google may be kept for 30 days. Saved places keep Google's place id (allowed for good) and ask for the spot and address again after 25 days, when the app is opened.
- Shared learning memory never stores Google results. The same place is looked up on OpenStreetMap and saved from there; if it isn't there, no lesson is saved.
- Saved place names aren't covered by the 30-day allowance. Check this against the terms before selling maps.

## Cost (checked Dec 2026)
Free each month: 10,000 map opens, 5,000 searches. Then $7 and $32 per 1,000. A daily limit on searches can be set in Google Cloud under Quotas.
