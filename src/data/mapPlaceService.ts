import { supabase } from '../auth/supabaseClient';
import type { MapPlace } from './mapLinks';
import { normalizeUrl, type SavedLink } from './model';
import { linkSource, previewThumbnail } from './linkMetadata';
import type { ShareTag } from './linkTags';

export type MapMemoryFilters = {
  place_name?: string; place_category?: string; place_region?: string; place_address?: string;
  center_latitude?: number; center_longitude?: number; radius_meters?: number;
  memory_kind?: 'saved' | 'shared'; chat_id?: string; page_size?: number; page_offset?: number;
};

export type MapMemoryResult = {
  kind: 'saved' | 'shared'; memory_id: string; room_id: string | null; sender_id: string;
  original_url: string; title: string; note: string; tags: ShareTag[]; created_at: string;
  place: MapPlace; distance_meters: number | null;
};

export async function syncSavedMapMemories(userId: string, links: readonly SavedLink[]) {
  if (!supabase || links.length === 0) return;
  const { error } = await supabase.from('mimo_saved_map_memories').upsert(links.map(link => ({
    user_id: userId, local_id: link.id, url: link.url, title: link.title.slice(0, 120),
    note: (link.note ?? '').slice(0, 100), tags: [...new Set(link.tags)].slice(0, 3), created_at: link.createdAt,
    thumbnail_url: previewThumbnail(link.thumbnailUrl)?.slice(0, 8192) ?? null,
  })), { onConflict: 'user_id,local_id' });
  if (error) throw error;
}

export async function savedMapMemories(userId: string, ids: string[], signal: AbortSignal): Promise<SavedLink[]> {
  if (!supabase || !ids.length) return [];
  const { data, error } = await supabase.from('mimo_saved_map_memories')
    .select('local_id, url, title, note, tags, created_at, thumbnail_url')
    .eq('user_id', userId).in('local_id', ids).abortSignal(signal);
  if (error) throw error;
  return (data ?? []).flatMap(row => {
    try {
      const url = normalizeUrl(row.url);
      return [{ id: row.local_id, url, title: row.title, note: row.note, tags: row.tags,
        createdAt: row.created_at, source: linkSource(new URL(url)), thumbnailUrl: previewThumbnail(row.thumbnail_url), savedBy: userId }];
    } catch { return []; }
  });
}

export async function resolvePendingMapPlaces(userId: string, url?: string) {
  if (!supabase) return 0;
  const { data: { session }, error: sessionError } = await supabase.auth.getSession();
  if (sessionError || session?.user.id !== userId) return 0;
  const { data, error } = await supabase.functions.invoke<{ processed: number }>('resolve-map-places', {
    body: { userId, url }, headers: { Authorization: `Bearer ${session.access_token}` },
  });
  if (error) throw error;
  return data?.processed ?? 0;
}

export async function mapPlaceForMemory(memory: { id: string; sharedMemoryId?: string }, signal: AbortSignal) {
  if (!supabase) return null;
  const args = memory.sharedMemoryId ? { shared_id: memory.sharedMemoryId } : { saved_id: memory.id };
  const { data, error } = await supabase.rpc('get_mimo_map_memory_place', args).abortSignal(signal);
  if (error) throw error;
  return data as MapPlace | null;
}

export async function searchMapMemories(filters: MapMemoryFilters, signal?: AbortSignal): Promise<MapMemoryResult[]> {
  if (!supabase) throw new Error('로그인 후 다시 시도해 주세요.');
  const request = supabase.rpc('search_mimo_map_memories', filters);
  const { data, error } = await (signal ? request.abortSignal(signal) : request);
  if (error) throw error;
  return data ?? [];
}
