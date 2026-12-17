import type { MemoryMessage } from '../data/memoryCards.ts';
import type { SearchMemory } from '../data/memorySearch.ts';
import { normalizeUrl } from '../data/model.ts';

export function shareContentKey(memory: Pick<SearchMemory, 'id'> & { url?: string; photoPath?: string; screenshot?: { path: string } }) {
  if (memory.photoPath) return `photo:${memory.photoPath}`;
  if (memory.screenshot?.path) return `screenshot:${memory.screenshot.path}`;
  try { return memory.url ? `url:${normalizeUrl(memory.url)}` : undefined; } catch { return undefined; }
}

export function matchingShareEvents(rows: readonly MemoryMessage[], key: string) {
  return rows.filter(row => {
    const payload = row.photo_share ? { photoPath: row.photo_share.path } : row.link_share;
    return payload && shareContentKey({ id: String(row.seq), ...payload }) === key;
  }).sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at) || b.seq - a.seq);
}

// Multiple shares in one room are separate records, but an appointment belongs to the room.
export function firstSharePerRoom(rows: readonly MemoryMessage[]) {
  const seen = new Set<string>();
  return rows.filter(row => {
    if (seen.has(row.room_id)) return false;
    seen.add(row.room_id);
    return true;
  });
}
