import { useEffect, useRef, useState, type ReactNode } from 'react';
import { agree, cloudOn, deleteAccount, exportAccount, type LoginWith } from './cloud';
import { clearLocal, signOut } from './sync';
import { getAccount, loginChoices, setAccount, startLogin, startOver, useAccount, work, type AccountWindow } from './session';
import Legal from './Legal';
import './account.css';

const Svg = ({ d, size = 20 }: { d: string; size?: number }) => <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>;
const X = 'M6 6l12 12M18 6L6 18', CHECK = 'M5 12l5 5 9-10';

const Google = () => (
  <svg aria-hidden="true" width="20" height="20" viewBox="0 0 48 48"><path fill="#FFC107" d="M43.6 20.500H42V20H24v8h11.300C33.7 32.7 29.2 36 24 36a12 12 0 1 1 7.9-21l5.7-5.700A20 20 0 1 0 44 24c0-1.3-.1-2.4-.4-3.500z" /><path fill="#FF3D00" d="m6.3 14.7 6.6 4.800A12 12 0 0 1 31.9 15l5.7-5.700A20 20 0 0 0 6.3 14.700z" /><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.200l-6.2-5.200A12 12 0 0 1 12.7 28l-6.5 5A20 20 0 0 0 24 44z" /><path fill="#1976D2" d="M43.6 20.500H42V20H24v8h11.300a12 12 0 0 1-4.1 5.600l6.2 5.200C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.500z" /></svg>
);
const Facebook = () => (
  <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24"><circle cx="12" cy="12" r="12" fill="#1877F2" /><path fill="#fff" d="M16.7 15.500l.5-3.500h-3.300V9.800c0-1 .5-1.9 2-1.900h1.500V5c-.3 0-1.4-.2-2.6-.2-2.7 0-4.4 1.6-4.4 4.600V12h-3v3.500h3V24h3.500v-8.500z" /></svg>
);

function Face({ size = 44 }: { size?: number }) {
  const { person } = useAccount();
  const [broken, setBroken] = useState(false);
  if (person?.photo && !broken) return <img className="acct__face" src={person.photo} alt="" referrerPolicy="no-referrer" style={{ width: size, height: size }} onError={() => setBroken(true)} />;
  return <span className="acct__face" aria-hidden="true" style={{ width: size, height: size, fontSize: size * 0.42 }}>{person?.name[0]?.toUpperCase()}</span>;
}

/** A window over the page. Escape and the X close it, unless there's nothing to go back to. */
function Window({ label, onClose, children }: { label: string; onClose?: () => void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    box.current?.focus();
    return () => before?.focus?.();
  }, []);
  return (
    <div className="acct__veil" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose?.(); }}>
      <div className="acct__box" role="dialog" aria-modal="true" aria-label={label} tabIndex={-1} ref={box}
        onKeyDown={(e) => {
          if (e.key === 'Escape') onClose?.();
          if (e.key !== 'Tab') return;
          // Keep the keyboard inside the window.
          const all = [...box.current!.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], input')];
          const edge = e.shiftKey ? all[0] : all[all.length - 1];
          if (all.length && (document.activeElement === edge || document.activeElement === box.current)) { e.preventDefault(); (e.shiftKey ? all[all.length - 1] : all[0]).focus(); }
        }}>
        {onClose && <button className="acct__x" aria-label="Close" onClick={onClose}><Svg d={X} size={22} /></button>}
        {children}
      </div>
    </div>
  );
}

function Agree({ on, onChange, missing }: { on: boolean; onChange: (on: boolean) => void; missing: boolean }) {
  return (
    <>
      <label className={'acct__agree' + (missing ? ' acct__agree--missing' : '')}>
        <input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} />
        <span>I’m 16 or older and agree to the <a href="#terms" target="_blank" rel="noreferrer">Terms</a> and <a href="#privacy" target="_blank" rel="noreferrer">Privacy</a></span>
      </label>
      {missing && <p className="acct__err" role="alert">Tick the box to continue.</p>}
    </>
  );
}

/** Version A: a small window over the page, with a box to tick. */
function Login() {
  const { loginError } = useAccount();
  const [on, setOn] = useState(false);
  const [missing, setMissing] = useState(false);
  const [choices, setChoices] = useState<LoginWith[]>();
  const [err, setErr] = useState(loginError);
  const [busy, setBusy] = useState(false);
  useEffect(() => { loginChoices().then(setChoices).catch(() => { setChoices([]); setErr('Login didn’t load. Check your connection and try again.'); }); }, []);
  const go = (p: LoginWith) => {
    if (!on) { setMissing(true); return; }
    setBusy(true); setErr(undefined);
    startLogin(p).catch(() => { setBusy(false); setErr('The login didn’t open. Try again.'); });
  };
  return (
    <Window label="Log in" onClose={() => setAccount({ open: undefined, loginError: undefined })}>
      <h1>Save your maps</h1>
      <p>Open them on any device.</p>
      <Agree on={on} missing={missing && !on} onChange={setOn} />
      {(choices ?? ['google', 'facebook'] as LoginWith[]).map((p) => (
        <button key={p} className="acct__with" disabled={busy || !choices} onClick={() => go(p)}>{p === 'google' ? <Google /> : <Facebook />}Continue with {p === 'google' ? 'Google' : 'Facebook'}</button>
      ))}
      {choices && !choices.length && !err && <p className="acct__err">Login isn’t open yet.</p>}
      {err && <p className="acct__err" role="alert">{err}</p>}
      <p className="acct__fine">New here? This creates your account.</p>
    </Window>
  );
}

/** Shown when the terms changed since the last time, or the tick got lost on the way. */
function TermsAgain() {
  const [on, setOn] = useState(false);
  const [missing, setMissing] = useState(false);
  const [err, setErr] = useState(false);
  return (
    <Window label="Terms">
      <h1>One more thing</h1>
      <p>Nothing is saved online until you agree.</p>
      <Agree on={on} missing={missing && !on} onChange={setOn} />
      <button className="acct__go" onClick={() => { if (!on) { setMissing(true); return; } agree().then(() => { setAccount({ sync: { is: 'saving' } }); work.sync?.(); }).catch(() => setErr(true)); }}>Continue</button>
      {err && <p className="acct__err" role="alert">That didn’t work. Try again.</p>}
      <LogOut className="acct__quiet" />
    </Window>
  );
}

const n = (x: number, one: string, many = `${one}s`) => `${x} ${x === 1 ? one : many}`;
function Moving() {
  const { moving, sync } = useAccount();
  if (!moving) return null;
  const { maps, done, finished } = moving;
  const failed = !finished && sync.is === 'error';
  const close = () => setAccount({ moving: undefined });
  return (
    <Window label="Bringing your maps" onClose={finished || failed ? close : undefined}>
      <h1>{finished ? 'Your maps are saved' : 'Bringing your maps'}</h1>
      <p>{finished ? 'Open them on any device.' : 'They stay on this device too.'}</p>
      <div className="acct__bar" role="progressbar" aria-valuemin={0} aria-valuemax={maps.length} aria-valuenow={done}><span style={{ width: `${(done / maps.length) * 100}%` }} /></div>
      <p className="acct__count">{done} of {n(maps.length, 'map')}</p>
      <ul className="acct__moving">
        {maps.map((m, i) => (
          <li key={m.id}>
            {m.cover ? <img src={m.cover} alt="" /> : <span className="acct__nocover"><Svg d="M9 4L3 6.500v13L9 17l6 3 6-2.500v-13L15 7zM9 4v13M15 7v13" /></span>}
            <span><b>{m.name}</b><small>{[n(m.places, 'place'), m.trips && n(m.trips, 'trip'), m.stories && n(m.stories, 'story video')].filter(Boolean).join(', ')}</small></span>
            {i < done ? <span className="acct__ok"><Svg d={CHECK} size={22} /><span className="sr-only">Saved</span></span> : <small>{failed ? 'Waiting' : i === done ? 'Saving…' : ''}</small>}
          </li>
        ))}
      </ul>
      {failed && <p className="acct__err" role="alert">{sync.message}</p>}
      {(finished || failed) && <button className="acct__go" onClick={close}>See my maps</button>}
    </Window>
  );
}

const status = (s: ReturnType<typeof useAccount>['sync']) => (s.is === 'saved' ? 'All changes saved' : s.is === 'error' ? s.message : s.is === 'terms' ? 'Not saved online yet' : 'Saving…');

/** Saves first. If something can't be saved, asks before removing it from this device. */
function LogOut({ everywhere, className, children }: { everywhere?: boolean; className: string; children?: ReactNode }) {
  const [ask, setAsk] = useState('');
  const [busy, setBusy] = useState(false);
  const go = async (anyway = false) => {
    setBusy(true);
    const s = work.local ? await signOut(work.local, { everywhere, anyway }) : { is: 'error' as const, message: 'Open your maps first, so they can be saved.' };
    if (s.is === 'signed-out') startOver();
    else { setBusy(false); setAsk(s.is === 'error' ? s.message : 'Your maps aren’t saved online yet.'); }
  };
  if (ask) return (
    <div className="acct__ask" role="alert"><p>{ask}</p><p>If you log out now, work that isn’t saved online is lost.</p>
      <div><button className="btn btn--danger" disabled={busy} onClick={() => go(true)}>Log out anyway</button><button className="btn" onClick={() => setAsk('')}>Stay</button></div></div>
  );
  return <button className={className} disabled={busy} onClick={() => go()}>{children ?? (busy ? 'Logging out…' : 'Log out')}</button>;
}

/** "Log in", or the person's picture with their menu. Nothing at all while accounts are switched off. */
export function AccountButton({ storeOwner, onStore }: { storeOwner: boolean; onStore: () => void }) {
  const { ready, person, sync } = useAccount();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', away); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', esc); };
  }, [open]);
  if (!cloudOn || !ready) return null;
  if (!person) return <button className="acct__login" onClick={() => setAccount({ open: 'login' })}>Log in</button>;
  return (
    <div className="acct" ref={box}>
      <button className={'acct__me' + (sync.is === 'error' ? ' acct__me--error' : '')} aria-expanded={open} aria-label={`Your account, ${person.name}`} onClick={() => setOpen((o) => !o)}><Face /></button>
      {open && (
        <div className="acct__menu">
          <div className="acct__who"><Face /><span><b>{person.name}</b><small className={sync.is === 'error' ? 'acct__bad' : ''}>{status(sync)}</small></span></div>
          <button onClick={() => { setOpen(false); setAccount({ open: 'account' }); }}><Svg d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 20c1.5-4 4.5-5 8-5s6.5 1 8 5" />Account</button>
          <button onClick={() => { setOpen(false); onStore(); }}><Svg d="M4 10h16v10H4zM3 10l2-6h14l2 6M10 20v-5h4v5" />{storeOwner ? 'My store' : 'Open a store'}</button>
          <LogOut className=""><Svg d="M10 4H5v16h5M14 8l4 4-4 4M18 12H9" />Log out</LogOut>
        </div>
      )}
    </div>
  );
}

function AccountPage() {
  const { person } = useAccount();
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const [sure, setSure] = useState(false);
  if (!person) return null;
  const run = async (what: string, fn: () => Promise<void>) => { setBusy(what); setErr(''); try { await fn(); } catch (e) { setErr((e as Error).message || 'That didn’t work. Try again.'); } setBusy(''); };
  const download = () => run('download', async () => {
    const url = URL.createObjectURL(await exportAccount());
    Object.assign(document.createElement('a'), { href: url, download: 'my-travel-maps.json' }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  });
  return (
    <>
      <h1>Account</h1>
      {err && <p className="acct__err" role="alert">{err}</p>}
      <section className="acct__card"><Face size={60} /><span><h2>{person.name}</h2><p>{[person.email, person.with && `with ${person.with}`].filter(Boolean).join(', ')}</p></span></section>
      <section className="acct__card"><span><h2>Your data</h2><p>Your maps and trips in one file, with links to your photos.</p></span><button className="btn" disabled={!!busy} onClick={download}>{busy === 'download' ? 'Preparing…' : 'Download'}</button></section>
      <section className="acct__card"><span><h2>Log out everywhere</h2><p>On every phone and computer.</p></span><LogOut everywhere className="btn" /></section>
      <section className="acct__card">
        <span><h2>Delete account</h2><p>{sure ? 'This deletes all your maps, trips, photos and videos. It can’t be undone.' : 'Deletes your maps for good.'}</p></span>
        {sure ? <span className="acct__two"><button className="btn btn--danger" disabled={!!busy} onClick={() => run('delete', async () => { await deleteAccount(); await clearLocal(); startOver(); })}>{busy === 'delete' ? 'Deleting…' : 'Delete for good'}</button><button className="btn" onClick={() => setSure(false)}>Keep</button></span>
          : <button className="btn btn--danger" onClick={() => setSure(true)}>Delete</button>}
      </section>
    </>
  );
}

const PAGES = ['terms', 'privacy'];
const hashPage = () => (cloudOn && PAGES.includes(window.location.hash.slice(1)) ? (window.location.hash.slice(1) as AccountWindow) : undefined);

/** Every account window and page, over whatever is on screen. */
export default function AccountWindows() {
  const { open, moving, sync, person } = useAccount();
  const [legal, setLegal] = useState(hashPage);
  useEffect(() => {
    // Going to another page closes the account page too.
    const go = () => { setLegal(hashPage()); if (getAccount().open === 'account') setAccount({ open: undefined }); }; window.addEventListener('hashchange', go); return () => window.removeEventListener('hashchange', go); }, []);
  if (!cloudOn) return null;
  const page = legal ?? (open === 'account' && person ? open : undefined);
  const close = () => { if (legal) window.location.hash = '#welcome'; else setAccount({ open: undefined }); };
  return (
    <>
      {page && (
        <div className="acct__page" role="dialog" aria-label={page}>
          <header><a className="brand" href="#welcome" onClick={() => setAccount({ open: undefined })}>Travel Maps</a><button className="btn" onClick={close}>{person ? 'My maps' : 'Close'}</button></header>
          <div className="acct__in">{page === 'terms' || page === 'privacy' ? <Legal page={page} /> : <AccountPage />}</div>
        </div>
      )}
      {!page && open === 'login' && !person && <Login />}
      {!page && person && sync.is === 'terms' && <TermsAgain />}
      {!page && moving && <Moving />}
    </>
  );
}
