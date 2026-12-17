import { supabase } from '../auth/supabaseClient';
import type { SavedLink } from './model';
import { confirmedWishPhotos, type Coordinates, type NearbyPage, type NearbyRadius } from './nearby';

export async function nearbyWishes(account: string, coords: Coordinates, radius: NearbyRadius, limit: number,
  offset: number, links: readonly SavedLink[], signal: AbortSignal): Promise<NearbyPage> {
  if (!supabase) throw new Error('로그인 후 다시 시도해 주세요.');
  const { data: { session } } = await supabase.auth.getSession();
  if (session?.user.id !== account || signal.aborted) throw new Error('Account changed');
  const { data, error } = await supabase.rpc('nearby_mimo_wishes', {
    center_latitude: coords.latitude, center_longitude: coords.longitude, radius_meters: radius * 1000,
    page_size: limit, page_offset: offset, confirmed_photos: confirmedWishPhotos(links, account),
  }).abortSignal(signal);
  if (error) throw error;
  if (!data || !Array.isArray(data.rows)) throw new Error('Invalid nearby response');
  return data as NearbyPage;
}
