import type { ReactNode } from 'react';
import { Page, mapCover } from './Store';
import type { TripMap } from './types';

const Pin = () => <svg aria-hidden="true" width={34} height={34} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"><path d="M9 4L3 6.500v13L9 17l6 3 6-2.500v-13L15 7zM9 4v13M15 7v13" /></svg>;

function Grid({ maps, onOpen }: { maps: TripMap[]; onOpen: (id: string) => void }) {
  return (
    <ul className="mapgrid">
      {maps.map((m) => {
        const cover = mapCover(m);
        return (
          <li key={m.id}>
            <button onClick={() => onOpen(m.id)}>
              <span className="mapgrid__photo">{cover ? <img src={cover} alt="" /> : <i className="mapgrid__none"><Pin /></i>}<span><b>{m.places.length} {m.places.length === 1 ? 'place' : 'places'}</b></span></span>
              <strong dir="auto">{m.name || 'New map'}</strong>
              {m.got && <small dir="auto">By {m.got.by}</small>}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** Every map a person has: their own, and the ones they bought or got for free. */
export function MyMaps({ maps, got, note, onOpen, bar }: { maps: TripMap[]; got: TripMap[]; note?: string; onOpen: (id: string) => void; bar?: ReactNode }) {
  return (
    <Page label="My maps" bar={bar}>
      <h1>My maps</h1>
      {note && <p className="warn mymaps__note" role="status">{note}</p>}
      <h2 className="store__h2 mymaps__first">Made by you</h2>
      <Grid maps={maps} onOpen={onOpen} />
      {got.length > 0 && <><h2 className="store__h2">Maps you got</h2><Grid maps={got} onOpen={onOpen} /></>}
    </Page>
  );
}
