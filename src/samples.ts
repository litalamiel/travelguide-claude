import type { Place } from './types';

const photo = (n: string) => [`${import.meta.env.BASE_URL}photos/${n}.jpg`];

/** The Paris example: well-known places, so the map isn't empty on first open. Photo credits are in credits.json. */
export const SAMPLE_PLACES: Place[] = [
  { id: 's1', name: 'Eiffel Tower', lat: 48.8584, lng: 2.2945, category: 'sights', source: 'sample', mustSee: true, photos: photo('eiffel') },
  { id: 's2', name: 'Louvre Museum', lat: 48.8606, lng: 2.3376, category: 'museums', source: 'sample', mustSee: true, photos: photo('louvre') },
  { id: 's3', name: 'Les Deux Magots', lat: 48.854, lng: 2.3331, category: 'coffee', source: 'sample', photos: photo('magots') },
  { id: 's4', name: 'Arc de Triomphe', lat: 48.8738, lng: 2.295, category: 'views', source: 'sample', photos: photo('arc') },
  { id: 's5', name: 'Sacré-Cœur', lat: 48.8867, lng: 2.3431, category: 'views', source: 'sample', photos: photo('montmartre') },
  { id: 's6', name: 'Tuileries Garden', lat: 48.8635, lng: 2.3275, category: 'nature', source: 'sample', photos: photo('tuileries') },
  { id: 's7', name: 'Notre-Dame', lat: 48.853, lng: 2.3499, category: 'sights', source: 'sample', mustSee: true, photos: photo('notredame') },
  { id: 's8', name: 'Place des Vosges', lat: 48.8556, lng: 2.3655, category: 'sights', source: 'sample', photos: photo('vosges') },
  { id: 's9', name: 'Pont Alexandre III', lat: 48.8639, lng: 2.3136, category: 'views', source: 'sample', photos: photo('pont') },
  { id: 's10', name: 'Luxembourg Gardens', lat: 48.8462, lng: 2.3372, category: 'nature', source: 'sample', photos: photo('lux') },
  { id: 's11', name: 'Canal Saint-Martin', lat: 48.8709, lng: 2.366, category: 'nature', source: 'sample', photos: photo('canal') },
  { id: 's12', name: 'Musée d’Orsay', lat: 48.86, lng: 2.3266, category: 'museums', source: 'sample' },
  { id: 's13', name: 'Galeries Lafayette', lat: 48.8738, lng: 2.332, category: 'shopping', source: 'sample' },
  { id: 's14', name: 'Bouillon Chartier', lat: 48.872, lng: 2.343, category: 'eat', address: '7 Rue du Faubourg Montmartre, Paris', source: 'sample' },
  { id: 's15', name: 'Hôtel Regina Louvre', lat: 48.8639, lng: 2.332, category: 'stay', address: '2 Place des Pyramides, Paris', source: 'sample' },
];
