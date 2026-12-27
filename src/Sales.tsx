import { useEffect, useState } from 'react';
import { formatPrice } from './Maps';
import { mapCover, Page } from './Store';
import { useAccount } from './session';
import { mySales, openPayouts, type Sales } from './shop';
import type { TripMap } from './types';

const money = (cents: number, currency: Sales['currency']) => (cents > 0 ? formatPrice({ price: cents / 100, currency } as Parameters<typeof formatPrice>[0]) : formatPrice({ price: 1, currency } as Parameters<typeof formatPrice>[0]).replace('1', '0'));
const monthName = (month: string, long?: boolean) => new Date(`${month}-15T12:00:00`).toLocaleDateString('en-US', long ? { month: 'long', year: 'numeric' } : { month: 'short' });

/** The last 6 months, or 12 when there were sales before that. Months without sales count too. */
function lastMonths(sold: Sales['months']) {
  const now = new Date();
  const all = Array.from({ length: 12 }, (_, i) => { const d = new Date(now.getFullYear(), now.getMonth() - 11 + i, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; });
  const list = sold.some((m) => m.month < all[6]) ? all : all.slice(6);
  return list.map((month) => sold.find((m) => m.month === month) ?? { month, sold: 0, paid: 0 });
}
/** A round number at or above the highest bar. */
function top(cents: number) {
  const v = Math.max(cents / 100, 1), p = 10 ** Math.floor(Math.log10(v));
  return ([1, 2, 4, 5, 10].find((k) => k * p >= v) ?? 10) * p * 100;
}

function MonthChart({ s }: { s: Sales }) {
  const months = lastMonths(s.months);
  const max = top(Math.max(...months.map((m) => m.paid)));
  return (
    <div className="bars">
      {[1, 0.5, 0].map((k) => <div key={k} className="bars__line" style={{ bottom: `calc(28px + (100% - 52px) * ${k})` }}><span>{money(max * k, s.currency)}</span></div>)}
      <ul>
        {months.map((m, i) => (
          <li key={m.month} tabIndex={0} aria-label={`${monthName(m.month, true)}: ${m.sold} sold, ${money(m.paid, s.currency)}`} className={i === months.length - 1 && m.paid ? 'bars__now' : undefined}>
            <span className="bars__col"><i style={{ height: `${(m.paid / max) * 100}%` }}><b>{money(m.paid, s.currency)}<small> · {m.sold} sold</small></b></i></span>
            <span>{monthName(m.month)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** My sales: how many maps were bought, which ones, and for how much. */
export function SalesPage({ maps }: { maps: TripMap[] }) {
  const { person } = useAccount();
  const [data, setData] = useState<Awaited<ReturnType<typeof mySales>>>();
  const [err, setErr] = useState('');
  const [pick, setPick] = useState<Sales['currency']>();
  useEffect(() => { if (person) mySales().then(setData).catch(() => setErr('Your sales didn’t load. Reload the page to try again.')); }, [person]);
  const s: Sales | undefined = data && (data.sales.find((x) => x.currency === pick) ?? data.sales[0] ?? { currency: maps.find((m) => m.listing?.price)?.listing?.currency ?? 'USD', sold: 0, paid: 0, earned: 0, months: [], maps: [], latest: [] });
  const bank = () => { setErr(''); openPayouts({ dashboard: true }).catch((e) => setErr((e as Error).message)); };
  return (
    <Page label="My sales">
      <div className="store__top"><h1>My sales</h1><span><button className="btn" onClick={bank}>Bank details</button></span></div>
      {err && <p className="warn" role="alert">{err}</p>}
      {!s && !err && <p className="muted" role="status">Loading…</p>}
      {s && data && <>
        {data.sales.length > 1 && <div className="sales__cur" role="group" aria-label="Currency">{data.sales.map((x) => <button key={x.currency} className={'btn' + (x === s ? ' btn--primary' : '')} aria-pressed={x === s} onClick={() => setPick(x.currency)}>{x.currency}</button>)}</div>}
        <dl className="sales__totals">
          <div className="panel"><dt>Maps sold</dt><dd>{s.sold}</dd></div>
          <div className="panel"><dt>Buyers paid</dt><dd>{money(s.paid, s.currency)}</dd></div>
          {/* The site owner's sales have no fee, so there's nothing to tell apart. */}
          {!data.direct && <div className="panel"><dt>You earned</dt><dd>{money(s.earned, s.currency)}</dd></div>}
        </dl>
        {!s.sold ? <section className="panel"><p className="muted">No sales yet. They show here as soon as someone buys a map.</p></section> : <>
          <section className="panel"><h2>Sales by month</h2><MonthChart s={s} /></section>
          <div className="sales__two">
            <section className="panel">
              <h2>Your maps</h2>
              <ul className="sales__list">
                {s.maps.map((m, i) => {
                  const mine = maps.find((x) => x.id === m.map), cover = mine && mapCover(mine);
                  return <li key={i}><span className="store__thumb">{cover && <img src={cover} alt="" />}</span><span><strong dir="auto">{m.title}</strong><small>{m.sold} sold</small></span><b>{money(m.paid, s.currency)}</b></li>;
                })}
              </ul>
            </section>
            <section className="panel">
              <h2>Latest sales</h2>
              <ul className="sales__list">
                {s.latest.map((x, i) => <li key={i}><time dateTime={x.at}>{new Date(x.at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</time><span dir="auto">{x.title}</span><span>{money(x.paid, s.currency)}</span></li>)}
              </ul>
            </section>
          </div>
        </>}
      </>}
    </Page>
  );
}
