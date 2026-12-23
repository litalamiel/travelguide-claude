import hero from './landing/hero.svg';
import heroPhone from './landing/hero-phone.svg';
import reelMap from './landing/reel.svg';
import creatorMap from './landing/creator.svg';
import { categoryById } from './categories';
import type { CategoryId } from './types';
import './landing.css';

/** Turn on when sign up and log in exist. Until then the page offers the app without an account. */
const ACCOUNTS = false;

/** 'new' starts an empty map, 'sample' opens the Lisbon example, 'creator' opens the creator side. */
export type Entry = 'new' | 'sample' | 'creator';

function Pin({ category, size = 28 }: { category: CategoryId; size?: number }) {
  const c = categoryById(category);
  return (
    <span className="lp-pin" style={{ background: c.color, width: size, height: size }}>
      <svg aria-hidden="true" width={size * 0.58} height={size * 0.58} viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"><path d={c.icon} /></svg>
    </span>
  );
}

const DAY: { time: string; category: CategoryId; name: string; detail: string }[] = [
  { time: '10:00', category: 'sights', name: 'São Jorge Castle', detail: 'Must do' },
  { time: '12:30', category: 'eat', name: 'Time Out Market', detail: 'Lunch' },
  { time: '16:00', category: 'views', name: 'Santa Luzia', detail: 'From a reel' },
  { time: '20:00', category: 'stay', name: 'Memmo Alfama', detail: 'Tonight’s hotel' },
];

/** Public front page (design A, map first), shown to people who have no maps in this browser yet. */
export default function Landing({ onEnter }: { onEnter: (how: Entry) => void }) {
  return (
    <div className="lp">
      <header className="lp-nav">
        <span className="lp-brand">Travel Maps</span>
        <nav className="lp-links" aria-label="On this page">
          <a href="#how">How it works</a>
          <a href="#creators">For creators</a>
        </nav>
        <div className="lp-nav__right">
          {ACCOUNTS
            ? <><button className="lp-link">Log in</button><button className="lp-btn lp-btn--dark lp-btn--nav">Sign up</button></>
            : <button className="lp-btn lp-btn--dark lp-btn--nav" onClick={() => onEnter('new')}>Start a map</button>}
        </div>
      </header>

      <main>
        <section className="lp-hero">
          <div className="lp-hero__box">
            <h1>Every place you saved, on one map.</h1>
            <p>Paste a reel or search for a place. Travel Maps pins it, then turns your pins into a day-by-day plan.</p>
            <div className="lp-cta">
              <button className="lp-btn lp-btn--dark" onClick={() => onEnter('new')}>Start a map</button>
              {ACCOUNTS
                ? <button className="lp-btn">Log in</button>
                : <button className="lp-btn" onClick={() => onEnter('sample')}>See a sample map</button>}
            </div>
            {ACCOUNTS && <button className="lp-link lp-link--under" onClick={() => onEnter('sample')}>Try it without an account</button>}
          </div>
          <div className="lp-hero__map">
            <picture>
              <source media="(max-width: 860px)" srcSet={heroPhone} />
              <img src={hero} alt="Map of Lisbon with saved cafés, sights, restaurants and a hotel" />
            </picture>
            <div className="lp-card lp-hero__place">
              <span className="lp-hero__cat"><Pin category="sights" size={22} /> Sights</span>
              <strong>São Jorge Castle</strong>
              <span>Saved from a reel · Day 2, 10:00</span>
            </div>
          </div>
        </section>

        <section className="lp-how" id="how">
          <div className="lp-text">
            <h2>From a reel to a pin</h2>
            <p>Paste the link. The app reads the caption and the pictures, finds the place on the map, and asks you to confirm before saving.</p>
          </div>
          <div className="lp-reel">
            <div className="lp-reel__video">
              <img src={reelMap} alt="" loading="lazy" />
              <svg aria-hidden="true" width="44" height="44" viewBox="0 0 24 24" fill="#F8F6F1"><path d="M8 5l11 7-11 7z" /></svg>
              <span>Saved reel</span>
            </div>
            <div className="lp-reel__read">
              <p>“Go before sunset, the light over <mark>Alfama</mark> is unreal 📍 <mark>Miradouro de Santa Luzia</mark>”</p>
              <div className="lp-reel__found">
                <Pin category="views" size={34} />
                <span><strong>Miradouro de Santa Luzia</strong><small>Views · Lisbon</small></span>
              </div>
            </div>
          </div>
          <div className="lp-text lp-text--plan">
            <h2>From pins to a plan</h2>
            <p>Say how many nights you have and how far you want to drive. You get a plan for each day, with a hotel for each night, and you can move anything.</p>
          </div>
          <div className="lp-day">
            <h3>Day 2 · Alfama</h3>
            <ol>
              {DAY.map((s) => (
                <li key={s.time}>
                  <time>{s.time}</time><Pin category={s.category} />
                  <span><strong>{s.name}</strong><small>{s.detail}</small></span>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className="lp-creators" id="creators">
          <div className="lp-creators__text">
            <h2>Sell the maps your followers ask for</h2>
            <p>Buyers always see your latest version. They can’t change it, and their own notes stay private.</p>
            <button className="lp-btn lp-btn--light" onClick={() => onEnter('creator')}>{ACCOUNTS ? 'Open a creator account' : 'Try the creator side'}</button>
          </div>
          <div className="lp-creators__map">
            <img src={creatorMap} alt="Map for sale: two places are open and the rest are locked" loading="lazy" />
            <div className="lp-card lp-creators__sale">
              <strong>Lisbon in 4 days</strong>
              <span>by Maya · 14 places, 2 free to see</span>
              <b>€19</b>
            </div>
          </div>
        </section>
      </main>

      <footer className="lp-foot">
        <span className="lp-brand">Travel Maps</span>
        <a href="#how">How it works</a>
        <a href="#creators">For creators</a>
      </footer>
    </div>
  );
}
