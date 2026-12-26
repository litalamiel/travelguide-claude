// Who is signed in, and which account window is open. Shared by the front page and the app.
import { useSyncExternalStore } from 'react';
import { TERMS_VERSION, cloud, cloudOn, getSession, signIn, type LoginWith } from './cloud';
import type { Local, MovingMap, SyncState } from './sync';
import { MAPS_KEY } from './storage';

export interface Person { id: string; name: string; email?: string; photo?: string; with: string }
export type AccountWindow = 'login' | 'account' | 'terms' | 'privacy';
interface State {
  /** False until we know whether someone is signed in. */
  ready: boolean;
  person?: Person;
  open?: AccountWindow;
  sync: SyncState;
  /** First login on this device: the maps on their way into the account. */
  moving?: { maps: MovingMap[]; done: number; finished?: boolean };
  loginError?: string;
}

let state: State = { ready: !cloudOn, sync: { is: 'off' } };
const seen = new Set<() => void>();
export const getAccount = () => state;
export function setAccount(patch: Partial<State>) { state = { ...state, ...patch }; seen.forEach((f) => f()); }
export const useAccount = () => useSyncExternalStore((f) => { seen.add(f); return () => { seen.delete(f); }; }, getAccount);

/** The app puts its own copy of the work here, so logging out can save it first. */
export const work: { local?: Local; sync?: () => void } = {};

const LEFT_KEY = 'travelmaps.signingIn.v1';
const store = (k: string, v?: string) => { try { if (v === undefined) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* storage unavailable */ } };
const read = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };

/** Back from Google or Meta, or signed in from before: open the app instead of the front page. */
export function comesSignedIn(): boolean {
  if (!cloudOn) return false;
  if (read(LEFT_KEY) && new URLSearchParams(window.location.search).has('code')) return true;
  try { return Object.keys(localStorage).some((k) => /^sb-.+-auth-token$/.test(k)); } catch { return false; }
}

/** They ticked the box before leaving for Google or Meta. It's written down in the account as soon as they're back. */
export async function startLogin(provider: LoginWith) {
  store(LEFT_KEY, TERMS_VERSION);
  try { await signIn(provider); } catch (e) { store(LEFT_KEY); throw e; }
}
export const tickedTerms = () => read(LEFT_KEY) === TERMS_VERSION;
export const forgetTick = () => store(LEFT_KEY);

/** Which logins are set up in Supabase, so a button never leads nowhere. */
export async function loginChoices(): Promise<LoginWith[]> {
  const c = await cloud();
  // The client keeps the key and address; this is the public settings page of the login service.
  const { supabaseUrl, supabaseKey } = c as unknown as { supabaseUrl: string; supabaseKey: string };
  const r = await fetch(`${supabaseUrl}/auth/v1/settings`, { headers: { apikey: supabaseKey } });
  if (!r.ok) throw new Error('settings');
  const on = (await r.json()).external ?? {};
  return (['google', 'facebook'] as const).filter((p) => on[p]);
}

const NAMES: Record<string, string> = { google: 'Google', facebook: 'Facebook' };
function show(user?: { id: string; email?: string; user_metadata?: Record<string, string>; app_metadata?: { provider?: string } }) {
  const m = user?.user_metadata ?? {};
  const photo = m.avatar_url ?? m.picture;
  setAccount({ ready: true, person: user && {
    id: user.id, email: user.email, name: m.full_name || m.name || user.email?.split('@')[0] || 'You',
    photo: photo?.startsWith('https://') ? photo : undefined, with: NAMES[user.app_metadata?.provider ?? ''] ?? '',
  } });
}

let started = false;
export async function watchAccount() {
  if (!cloudOn || started) return;
  started = true;
  // Nobody is signed in and nobody is coming back from a login: leave the account code unloaded, so the page stays fast.
  const q = new URLSearchParams(window.location.search);
  if (q.has('error') || q.has('error_description')) {
    store(LEFT_KEY);
    window.history.replaceState(null, '', window.location.pathname);
    setAccount({ ready: true, open: 'login', loginError: q.get('error') === 'access_denied' ? 'You weren’t logged in. Try again when you’re ready.' : 'The login didn’t work. Try again.' });
    return;
  }
  if (!comesSignedIn() && !(import.meta.env.DEV && import.meta.env.VITE_DEV_LOGIN_EMAIL)) { setAccount({ ready: true }); return; }
  try {
    const c = await cloud();
    show((await getSession())?.user);
    c.auth.onAuthStateChange((event, s) => {
      if (event === 'SIGNED_OUT' && !read(MAPS_KEY)) { window.location.reload(); return; } // logged out in another tab
      if (event !== 'INITIAL_SESSION') show(s?.user);
    });
  } catch { setAccount({ ready: true }); }
}

/** Starts again from the front page, with nothing of the last person left in memory. */
export function startOver() {
  window.history.replaceState(null, '', window.location.pathname);
  window.location.reload();
}
