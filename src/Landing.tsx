import type { CSSProperties } from 'react';
import paris from './landing/paris.webp';
import parisSmall from './landing/paris-small.webp';
import credits from './credits.json';
import { categoryById } from './categories';
import { SAMPLE_PLACES } from './samples';
import type { CategoryId } from './types';
import { Menu, type MenuProps } from './Menu';
import { AccountButton } from './Account';
import { cloudOn } from './cloud';
import './landing.css';

/** 'new' starts an empty map, 'sample' opens the Paris example, 'creator' opens the creator's store setup, 'trips' opens the saved trips, 'maps' the My maps page. */
export type Entry = 'new' | 'maps' | 'sample' | 'creator' | 'trips';

const photo = (n: string) => `${import.meta.env.BASE_URL}photos/${n}.jpg`;

function Pin({ category, size = 34, style }: { category: CategoryId; size?: number; style?: CSSProperties }) {
  const c = categoryById(category);
  return (
    <span className="lp-pin" style={{ background: c.color, width: size, height: size, ...style }}>
      <svg aria-hidden="true" width={size * 0.56} height={size * 0.56} viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"><path d={c.icon} /></svg>
    </span>
  );
}

/** A still map of Paris with the example's pins. `view` is the picture's center, size and scale (px per degree of longitude). */
function StillMap({ src, view, size, alt }: { src: string; view: { lat: number; lng: number; w: number; h: number; scale: number }; size: number; alt: string }) {
  const k = 1 / Math.cos((48.86 * Math.PI) / 180);
  return (
    <div className="lp-still" style={{ aspectRatio: `${view.w} / ${view.h}`, minWidth: view.w }}>
      <img src={src} alt={alt} />
      {SAMPLE_PLACES.map((p) => {
        const x = 50 + (((p.lng - view.lng) * view.scale) / view.w) * 100;
        const y = 50 - (((p.lat - view.lat) * view.scale * k) / view.h) * 100;
        return <Pin key={p.id} category={p.category} size={size} style={{ position: 'absolute', left: `${x}%`, top: `${y}%`, transform: 'translate(-50%, -50%)' }} />;
      })}
    </div>
  );
}

const DAY: { time: string; category: CategoryId; name: string; detail: string }[] = [
  { time: '9:30', category: 'coffee', name: 'Les Deux Magots', detail: 'Breakfast' },
  { time: '11:00', category: 'museums', name: 'Louvre Museum', detail: '2 hours' },
  { time: '14:00', category: 'nature', name: 'Tuileries Garden', detail: '5 min walk' },
  { time: '18:30', category: 'sights', name: 'Eiffel Tower', detail: 'Sunset' },
];

const FOR_SALE = [
  { photo: 'louvre', name: 'Paris', text: 'Cafés, museums and walks by the Seine.', places: 24, price: '€19' },
  { photo: 'rome', name: 'Rome', text: 'Fountains, old streets and pasta.', places: 18, price: '€15' },
  { photo: 'guell', name: 'Barcelona', text: 'Gaudí, tapas and the beach.', places: 21, price: '€15' },
];
const CREDITS = Object.values(credits);

/** Public front page: the first page for new visitors, and where "Travel Maps" leads. People with maps get a way back to them. */
export default function Landing({ hasMaps, creator, onEnter }: { hasMaps: boolean; creator: boolean; onEnter: (how: Entry) => void }) {
  const menu: MenuProps | undefined = hasMaps ? { active: 'home', creator, onMap: () => onEnter(creator ? 'new' : 'maps'), onMine: () => onEnter(creator ? 'creator' : 'trips') } : undefined;
  const start = hasMaps ? 'My maps' : 'Start a map';
  return (
    <div className={'lp' + (menu ? ' lp--menu' : '')}>
      <header className="lp-nav">
        <a className="lp-brand" href="#welcome">Travel Maps</a>
        {menu && <Menu place="top" {...menu} />}
        <a href="#creators">For creators</a>
        <button className="lp-btn lp-btn--small" onClick={() => onEnter(hasMaps && !creator ? 'maps' : 'new')}>{start}</button>
        <AccountButton storeOwner={creator} onStore={() => onEnter('creator')} />
      </header>

      <main>
        <section className="lp-hero">
          <div className="lp-hero__map"><StillMap src={paris} view={{ lat: 48.8655, lng: 2.3015, w: 1500, h: 700, scale: 11500 }} size={38} alt="Map of Paris with saved places" /></div>
          <div className="lp-hero__box">
            <h1><span>You saved it.</span> <span>Now go there.</span></h1>
            <p>You have hundreds of saved reels: restaurants, hotels, that one viewpoint. But when you’re finally in the city, you can’t find any of them.</p>
            <p>Paste your reels and we put each place on a map, then plan your days around them.</p>
            <div className="lp-cta">
              <button className="lp-btn" onClick={() => onEnter(hasMaps && !creator ? 'maps' : 'new')}>{start}</button>
              {!hasMaps && <button className="lp-btn lp-btn--light" onClick={() => onEnter('sample')}>See Paris</button>}
            </div>
          </div>
          <div className="lp-hero__place">
            <img src={photo('eiffel')} alt="" />
            <span><strong>Eiffel Tower</strong><small>Sights · Day 1, 18:30</small></span>
          </div>
        </section>

        <section className="lp-steps" aria-label="How it works">
          <div>
            <div className="lp-step">
              <img src={photo('magots')} alt="Les Deux Magots café in Paris" loading="lazy" />
              <div className="lp-found"><Pin category="coffee" size={36} /><span><strong>Les Deux Magots</strong><small>Found in your reel</small></span></div>
            </div>
            <h2>1. Add places</h2>
            <p>Paste an Instagram reel or search by name.</p>
          </div>
          <div>
            <div className="lp-step lp-step--map"><StillMap src={parisSmall} view={{ lat: 48.8655, lng: 2.325, w: 860, h: 560, scale: 6000 }} size={32} alt="Paris places as colored pins" /></div>
            <h2>2. See them on the map</h2>
            <p>Cafés, museums, hotels. Each has its own color.</p>
          </div>
          <div>
            <ol className="lp-step lp-day">
              {DAY.map((s) => (
                <li key={s.time}><time>{s.time}</time><Pin category={s.category} /><span><strong>{s.name}</strong><small>{s.detail}</small></span></li>
              ))}
            </ol>
            <h2>3. Get a plan</h2>
            <p>Choose how many nights. Move anything you like.</p>
          </div>
        </section>

        <section className="lp-creators" id="creators">
          <div>
            <h2>Your travel knowledge is gold</h2>
            <p>You spent days finding the best places, filming them and answering “where is this?” in your DMs. Put it all on one map and sell it.</p>
            <p>Add your places and stories, set your price, and share one link.</p>
            <div className="lp-cta">
              <button className="lp-btn" onClick={() => onEnter('creator')}>Open a store</button>
              {/* Remove once people can pay. */}
              <span className="lp-soon">Selling is coming soon</span>
            </div>
          </div>
          <ul>
            {FOR_SALE.map((m) => (
              <li key={m.name}>
                <div className="lp-sale"><img src={photo(m.photo)} alt="" loading="lazy" /><span><b>{m.places} places</b><b>{m.price}</b></span></div>
                <h3>{m.name}</h3>
                <p>{m.text}</p>
              </li>
            ))}
          </ul>
        </section>
      </main>

      <footer className="lp-foot">
        <span className="lp-brand">Travel Maps</span>
        {cloudOn && <><a href="#terms">Terms</a><a href="#privacy">Privacy</a></>}
        <details>
          <summary>Photo and map credits</summary>
          <p>Map data © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a>. Photos from Wikimedia Commons, resized and cropped:</p>
          <ul>
            {CREDITS.map((c) => (
              <li key={c.title}><a href={c.source} target="_blank" rel="noreferrer">{c.title}</a> by {c.author}, <a href={c.licenseUrl} target="_blank" rel="noreferrer">{c.license}</a></li>
            ))}
          </ul>
        </details>
      </footer>
      {menu && <Menu place="bottom" {...menu} />}
    </div>
  );
}
