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

export const dbUrl = URL_;

async function call(path, init = {}, area = 'rest/v1') {
  let r;
  try {
    r = await fetch(`${URL_}/${area}/${path}`, { ...init, headers: headers(init.headers) });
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

/** Whose login token this is, or undefined. */
export async function authUser(authorization) {
  if (!/^Bearer [\w.-]+$/.test(authorization || '')) return undefined;
  const r = await fetch(`${URL_}/auth/v1/user`, { headers: { apikey: KEY, Authorization: authorization } });
  const u = r.ok ? await r.json() : undefined;
  return /^[0-9a-f-]{36}$/.test(u?.id || '') ? u : undefined;
}
authUser.remove = (id) => call(`admin/users/${id}`, { method: 'DELETE' }, 'auth/v1');

export const storage = {
  /** Deletes every file in a folder. */
  async empty(bucket, folder) {
    for (let i = 0; i < 1000; i++) {
      const files = await call(`object/list/${bucket}`, { method: 'POST', body: JSON.stringify({ prefix: folder, limit: 500 }) }, 'storage/v1');
      if (!files?.length) return;
      await call(`object/${bucket}`, { method: 'DELETE', body: JSON.stringify({ prefixes: files.map((f) => `${folder}/${f.name}`) }) }, 'storage/v1');
    }
    throw new Error('Files are still there');
  },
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
