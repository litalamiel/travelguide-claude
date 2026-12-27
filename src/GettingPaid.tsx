import { useEffect, useState } from 'react';
import { loadPayouts, openPayouts, shopOn, type Payouts } from './shop';
import { useAccount } from './session';

// Where Stripe can pay creators from Lital's US account. The same list is checked in api/payouts.js.
const CODES = 'AT AU BE BG CA CH CY CZ DE DK EE ES FI FR GB GR HR HU IE IT LI LT LU LV MT NL NO PL PT RO SE SG SI SK US'.split(' ');
const names = new Intl.DisplayNames(['en'], { type: 'region' });
const COUNTRIES = CODES.map((c) => ({ c, name: names.of(c) ?? c })).sort((a, b) => a.name.localeCompare(b.name));
const here = () => { const c = navigator.language.split('-')[1]?.toUpperCase(); return CODES.includes(c) ? c : ''; };

/** The card on Your store where a creator connects their bank through Stripe. Nothing shows while payments are off. */
export function GettingPaid() {
  const { person } = useAccount();
  const [p, setP] = useState<Payouts>();
  const [country, setCountry] = useState(here);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => { if (shopOn && person) loadPayouts().then(setP).catch(() => setErr('This didn’t load. Reload the page to try again.')); }, [person]);
  if (!person || (!p?.on && !err)) return null;
  const go = async (body: { country?: string; dashboard?: boolean }) => {
    setBusy(true); setErr('');
    try { await openPayouts(body); } catch (e) { setErr((e as Error).message); setBusy(false); }
  };
  return (
    <section className="panel paid">
      <h2>Getting paid</h2>
      {p && (p.ready ? (
        <div className="paid__row">
          <p className="muted">{p.direct ? 'Payments are on. Your sales go to your Stripe account.' : 'Payments are on. You keep 90% of every sale, paid to your bank.'}</p>
          <button className="btn" disabled={busy} onClick={() => go({ dashboard: true })}>See my sales</button>
        </div>
      ) : p.started ? (
        <div className="paid__row">
          <p className="muted">Stripe needs a few more details before you can sell.</p>
          <button className="btn btn--primary" disabled={busy} onClick={() => go({})}>Continue with Stripe</button>
        </div>
      ) : <>
        <p className="muted">No monthly fee. You keep 90% of every sale, paid to your bank.</p>
        <div className="paid__row">
          <label className="field">Where you live
            <select value={country} onChange={(e) => setCountry(e.target.value)}>
              <option value="" disabled>Choose a country</option>
              {COUNTRIES.map(({ c, name }) => <option key={c} value={c}>{name}</option>)}
            </select>
          </label>
          <button className="btn btn--primary" disabled={busy || !country} onClick={() => go({ country })}>Set up with Stripe</button>
        </div>
      </>)}
      {p?.on && !p.live && <p className="muted small">Test mode: no real money moves.</p>}
      {err && <p className="warn small" role="alert">{err}</p>}
    </section>
  );
}
