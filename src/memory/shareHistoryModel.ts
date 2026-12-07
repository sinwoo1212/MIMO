import type { MemoryMessage } from '../data/memoryCards.ts';
import type { SearchMemory } from '../data/memorySearch.ts';
import { normalizeUrl } from '../data/model.ts';

export type ShareDate = { message_seq: number; visit_date: string | null; revision: number };

/** Content identity is independent of the room registry and the message event. */
export function shareContentKey(memory: Pick<SearchMemory, 'id'> & { url?: string; photoPath?: string; screenshot?: { path: string } }) {
  if (memory.photoPath) return `photo:${memory.photoPath}`;
  if (memory.screenshot?.path) return `screenshot:${memory.screenshot.path}`;
  try { return memory.url ? `url:${normalizeUrl(memory.url)}` : undefined; } catch { return undefined; }
}

export function matchingShareEvents(rows: readonly MemoryMessage[], contentKey: string, userId: string) {
  return rows.filter(row => {
    if (row.sender_id !== userId) return false;
    const payload = row.photo_share ? { photoPath: row.photo_share.path } : row.link_share;
    return payload && shareContentKey({ id: String(row.seq), ...payload }) === contentKey;
  }).sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at) || b.seq - a.seq);
}

export function validShareDay(day: string) {
  const parsed = new Date(day + 'T12:00:00Z');
  return /^\d{4}-\d{2}-\d{2}$/.test(day) && Number(day.slice(0, 4)) >= 1900
    && Number(day.slice(0, 4)) <= 9999 && Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === day;
}
