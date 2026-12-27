export type CategoryId =
  | 'eat' | 'coffee' | 'drinks' | 'sights' | 'views' | 'nature'
  | 'beaches' | 'museums' | 'shopping' | 'experiences' | 'stay';

export interface Place {
  id: string;
  name: string;
  lat: number;
  lng: number;
  category: CategoryId;
  address?: string;
  /** Google's id for the place, when it was found with Google. */
  placeId?: string;
  /** When the spot came from Google (ms). Unset once the user moves the pin: the spot is then their own. */
  googleAt?: number;
  note?: string;
  mustSee?: boolean;
  /** "If you have time": only added to a day that has room and passes nearby. */
  ifTime?: boolean;
  /** On the itinerary bucket list: Build itinerary plans from these when there are any. */
  bucket?: boolean;
  /** Kids friendly, on top of the category. */
  kids?: boolean;
  source: 'search' | 'reel' | 'sample';
  reelUrl?: string;
  /** User's own photos, or frames/cover from the reel. Stored as small JPEG data URLs. */
  photos?: string[];
  reel?: {
    /** Instagram handle, without the @. */
    author?: string;
    /** Creator's display name. */
    authorName?: string;
    /** Creator's profile picture (small data URL). */
    avatar?: string;
    /** Caption as shown in the app (English when the user saved a translation). */
    caption?: string;
    /** Original caption when it was translated. */
    captionOriginal?: string;
    captionLang?: string;
  };
  visited?: boolean;
  /** Creator maps: short story videos for this place (ids of clips kept in this browser, see clips.ts). */
  stories?: string[];
  /** Creator maps: shown open in the buyer's preview; every other place is a locked pin. */
  free?: boolean;
  /** On a map someone got from a creator: this place is their own addition, not the creator's. */
  own?: boolean;
  /** On a map someone got from a creator: their private note. The creator's own words stay in `note`. */
  myNote?: string;
}

/** A place the user is looking at on the map before confirming "Add to map". */
export type PendingPlace = Omit<Place, 'id'>;

export type DayKind = 'regular' | 'transition' | 'flight';

/** One day of a saved trip, stored as place ids so edits to places show up in the trip. */
export interface TripDay {
  placeIds: string[];
  /** Where you sleep that night (a place in the Hotels category). */
  stayId?: string;
  kind: DayKind;
  /** e.g. flight number, or "Lisbon → Sintra". */
  note?: string;
  /** "HH:MM" the day starts; defaults by day type. */
  startTime?: string;
  /** Times the user set for specific stops ("HH:MM" by place id). */
  times?: Record<string, string>;
  /** Flight departure "HH:MM" on flight days. */
  flightTime?: string;
  /** The traveler's own note for a stop, by place id. */
  notes?: Record<string, string>;
}

export interface SavedTrip {
  id: string;
  name: string;
  createdAt: string;
  maxDriveHours: number;
  days: TripDay[];
}

export interface DayPlan {
  day: number;
  places: Place[];
  stay?: Place;
  kind: DayKind;
  note?: string;
  /** Estimated driving minutes between stops (straight-line based). */
  driveMinutes: number;
  overLimit: boolean;
  area: string;
}

export interface Listing {
  published: boolean;
  creatorName: string;
  description: string;
  /** Longer text on the map's page. */
  about?: string;
  /** 0 means free. */
  price: number;
  currency: 'USD' | 'EUR' | 'GBP' | 'ILS';
  /** Old listings only: the first N places were free. New ones use Place.free. */
  previewCount: number;
  /** Landing page cover photo (small JPEG data URL). */
  cover?: string;
  /** "What's inside" lines on the landing page. */
  inside?: string[];
  /** Optional launch discount shown with a countdown. */
  discount?: { code: string; percent: number; endsAt?: string };
}

export type AccountMode = 'traveler' | 'creator';

export interface CreatorProfile {
  name: string;
  /** Last part of the store's address. */
  handle?: string;
  avatar?: string;
  /** Short "About you" text. */
  bio?: string;
  /** Instagram name or profile link, as typed. */
  instagram?: string;
}

export interface TripMap {
  id: string;
  name: string;
  places: Place[];
  createdAt: string;
  listing?: Listing;
  trips?: SavedTrip[];
  /** Maps made in the creator account (to sell). Traveler maps leave this unset. */
  creator?: boolean;
  /** A map this person got from a creator. Kept apart from their own maps: they can't change the creator's places. */
  got?: { listing: string; by: string; avatar?: string };
}
