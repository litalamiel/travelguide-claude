import { createContext, useContext } from 'react';

type Item = 'home' | 'map' | 'mine';

export interface MenuProps {
  active: Item;
  /** Creators get My store where travelers get My trips. */
  creator: boolean;
  onMap: () => void;
  onMine: () => void;
}

const ICONS = {
  home: 'M4 11l8-7 8 7v9h-5v-6h-6v6H4z',
  map: 'M9 4L3 6.5v13L9 17l6 3 6-2.5v-13L15 7zM9 4v13M15 7v13',
  trips: 'M5 5h14v15H5zM5 10h14M9 3v4M15 3v4',
  store: 'M4 10h16v10H4zM3 10l2-6h14l2 6M10 20v-5h4v5',
};
const Svg = ({ d }: { d: string }) => <svg aria-hidden="true" width={23} height={23} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>;

/** Home, My maps and My trips (for creators: Home, Map and My store). 'top' sits beside the name on wide screens, 'bottom' is the bar on phones; CSS shows one of them. */
export function Menu({ place, active, creator, onMap, onMine }: MenuProps & { place: 'top' | 'bottom' }) {
  const on = (i: Item) => ({ className: 'menu__item' + (active === i ? ' menu__item--on' : ''), 'aria-current': active === i ? ('page' as const) : undefined });
  return (
    <nav className={`menu menu--${place}`} aria-label="Main">
      <a href="#welcome" {...on('home')}><Svg d={ICONS.home} />Home</a>
      <button onClick={onMap} {...on('map')}><Svg d={ICONS.map} />{creator ? 'Map' : 'My maps'}</button>
      <button onClick={onMine} {...on('mine')}><Svg d={creator ? ICONS.store : ICONS.trips} />{creator ? 'My store' : 'My trips'}</button>
    </nav>
  );
}

/** The menu for full pages opened inside the app, such as the store. */
export const MenuContext = createContext<MenuProps | undefined>(undefined);
export function PageMenu() {
  const menu = useContext(MenuContext);
  return menu ? <Menu place="top" {...menu} /> : null;
}
