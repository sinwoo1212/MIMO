import type { MapPlace } from './mapLinks.ts';
import type { SavedLink } from './model.ts';

export const nearbyRadii = [1, 3, 5, 10] as const;
export type NearbyRadius = typeof nearbyRadii[number];
export const defaultNearbyRadius: NearbyRadius = 5;
export const homeNearbyLimit = 2;
export const nearbyPageSize = 20;
export const locationMaxAge = 5 * 60 * 1000;
export const wishTag = '가고 싶어';
export type Coordinates = { latitude: number; longitude: number };
// Map resolution currently accepts Korean venue coordinates only. This is a
// deliberately broad bounding box, not a claim about administrative borders.
export function inMapProviderArea(coords: Coordinates) {
  return coords.latitude >= 32 && coords.latitude <= 40 && coords.longitude >= 123 && coords.longitude <= 133;
}
export type NearbyMemory = {
  kind: 'saved' | 'shared' | 'local'; memory_id: string; title: string; url: string;
  place: MapPlace; distance_meters: number; thumbnail_url: string | null;
};
export type NearbyPage = { rows: NearbyMemory[]; total: number; located: number; unlocated: number };

export function distanceLabel(meters: number) {
  return meters < 1000 ? `${Math.round(meters)}m` : `${(meters / 1000).toFixed(1)}km`;
}

export function confirmedWishPhotos(links: readonly SavedLink[], account: string) {
  return links.flatMap(link => {
    const place = link.screenshot?.place;
    if (link.savedBy !== account || !link.tags?.includes(wishTag) || place?.verification !== 'user_confirmed' ||
      !place.name.trim() || !place.address.trim()) return [];
    return [{ id: link.id, name: place.name, address: place.address, created_at: link.createdAt }];
  }).slice(0, 200);
}

export function nearbyTarget(row: NearbyMemory, links: readonly SavedLink[]) {
  if (row.kind === 'shared') return { sharedMemoryId: row.memory_id };
  if (row.kind === 'local' || links.some(link => link.id === row.memory_id)) return { localMemoryId: row.memory_id };
  return { savedMemoryId: row.memory_id };
}
