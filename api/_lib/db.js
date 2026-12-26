// Tiny Supabase client for the serverless functions (REST, no extra package).
// Needs SUPABASE_URL and SUPABASE_SECRET_KEY (or the older SUPABASE_SERVICE_ROLE_KEY) in Vercel.
// Without them, `db.enabled` is false and the learning features switch off quietly.

// Forgiving about how the address was pasted: spaces, no https://, a trailing /rest/v1 or slash.
const URL_ = (() => {
  let u = (process.env.SUPABASE_URL || '').trim().replace(/^["']|["']$/g, '');
  if (u && !/^https?:\/\//i.test(u)) u = `https://${u}`;
  return u.replace(/\/(rest\/v1)?\/*$/i, '').replace(/\/+$/, '');
})();
export const dbHost = (() => { try { return new URL(URL_).host; } catch { return URL_ ? 'not a valid address' : ''; } })();
const KEY = (process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();

const headers = (extra = {}) => ({
  apikey: KEY,
  // Older service_role keys are JWTs and go in Authorization too; new sb_secret_ keys go only in apikey.
  ...(KEY.startsWith('eyJ') ? { Authorization: `Bearer ${KEY}` } : {}),
  'Content-Type': 'application/json',
  ...extra,
});

async function call(path, init = {}) {
  let r;
  try {
    r = await fetch(`${URL_}/rest/v1/${path}`, { ...init, headers: headers(init.headers) });
  } catch (e) {
    // "fetch failed" alone says nothing: add the network reason (e.g. ENOTFOUND = no such address).
    const code = e?.cause?.code || e?.cause?.message || e?.message || 'unknown';
    throw new Error(`Can't reach ${dbHost || 'Supabase'} (${code})`);
  }
  const text = await r.text();
  if (!r.ok) throw new Error(`Supabase ${r.status}: ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : null;
}

export const db = {
  enabled: Boolean(URL_ && KEY),
  select: (table, query) => call(`${table}?${query}`),
  insert: (table, rows) => call(table, { method: 'POST', body: JSON.stringify(rows), headers: { Prefer: 'return=minimal' } }),
  rpc: (fn, args) => call(`rpc/${fn}`, { method: 'POST', body: JSON.stringify(args) }),
};

export const CATEGORY_IDS = ['eat', 'coffee', 'drinks', 'sights', 'views', 'nature', 'beaches', 'museums', 'shopping', 'experiences', 'stay'];

export async function readBody(req) {
  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = {}; } }
  return body && typeof body === 'object' ? body : {};
}

export function cors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'content-type, authorization');
}
