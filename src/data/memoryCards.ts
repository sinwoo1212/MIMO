import type { Message, SharedMemoryRow } from '../chat/types.ts';
import { memoryFromPhoto, memoryFromShare, sharedLinkPreview, type Memory, type SearchMemory } from './memorySearch.ts';
import { normalizeUrl } from './model.ts';
import type { SearchEvidence } from './naturalSearch.ts';

export type MemoryMessage = Pick<Message, 'seq' | 'room_id' | 'sender_id' | 'created_at' | 'photo_share' | 'link_share' | 'shared_memory_id'>;
export type MemoryCardEntry = { memory: SearchMemory; target: MemoryTarget; firstMessageSeq?: number };
export type MemoryTarget = { kind: 'local' | 'saved' | 'shared'; id: string } | { kind: 'attachment'; seq: number; roomId: string };
export type MemoryCardGroup = { key: string; primary: MemoryCardEntry; entries: MemoryCardEntry[] };
export const memoryUuid = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;

export function memorySequence(value: string) {
  const seq = Number(value);
  return /^[1-9]\d*$/.test(value) && Number.isSafeInteger(seq) ? seq : undefined;
}

export function entryFromMessage(row: MemoryMessage, userId: string): MemoryCardEntry | undefined {
  const photo = memoryFromPhoto(row, userId);
  if (photo) return { memory: photo, target: { kind: 'attachment', seq: row.seq, roomId: row.room_id } };
  if (!row.link_share) return undefined;
  const preview = sharedLinkPreview(row.link_share);
  if (!preview) return undefined;
  return {
    memory: { ...preview, id: row.shared_memory_id ?? `${row.seq}:0`, sharedMemoryId: row.shared_memory_id ?? undefined,
      roomId: row.room_id, createdAt: row.created_at, direction: row.sender_id === userId ? 'sent' : 'received' },
    target: { kind: 'attachment', seq: row.seq, roomId: row.room_id },
  };
}

export function memoryTargetKey(target: MemoryTarget) {
  return target.kind === 'attachment' ? `attachment:${target.roomId}:${target.seq}` : `${target.kind}:${target.id}`;
}

function contentKey(entry: MemoryCardEntry) {
  const { memory } = entry;
  if ('photoPath' in memory) return `photo:${memory.photoPath}`;
  if (memory.screenshot) return `screenshot:${memory.screenshot.path}`;
  try { return `url:${normalizeUrl(memory.url)}`; }
  catch { return memoryTargetKey(entry.target); }
}

export function groupMemoryCards(entries: readonly MemoryCardEntry[]): MemoryCardGroup[] {
  const groups = new Map<string, MemoryCardGroup>();
  const targets = new Set<string>();
  for (const entry of entries) {
    const target = entry.firstMessageSeq !== undefined && entry.memory.roomId
      ? memoryTargetKey({ kind: 'attachment', roomId: entry.memory.roomId, seq: entry.firstMessageSeq })
      : memoryTargetKey(entry.target);
    if (targets.has(target)) continue;
    targets.add(target);
    const key = contentKey(entry);
    const group = groups.get(key);
    if (group) group.entries.push(entry);
    else groups.set(key, { key, primary: entry, entries: [entry] });
  }
  return [...groups.values()];
}

export function memoryCardPreview(group: MemoryCardGroup) {
  const { memory } = group.primary;
  if ('photoPath' in memory) return { photoPath: memory.photoPath };
  for (const { memory: variant } of group.entries) {
    if (!('photoPath' in variant) && variant.thumbnailUrl) return { thumbnail: variant.thumbnailUrl };
  }
  return {};
}

export type EvidenceSources = {
  messages: ReadonlyMap<number, MemoryMessage>;
  preceding?: ReadonlyMap<number, MemoryMessage>;
  shared: ReadonlyMap<string, SharedMemoryRow>;
  saved: ReadonlyMap<string, Memory>;
  schedules: ReadonlyMap<string, { room_id: string; created_by: string; shared_memory_id?: string | null; memory_key?: string | null }>;
  local: ReadonlyMap<string, Memory>;
};

export function entryFromEvidence(row: SearchEvidence, data: EvidenceSources, userId: string): MemoryCardEntry | undefined {
  if (row.kind === 'message') {
    const seq = memorySequence(row.id);
    const message = seq === undefined ? undefined : data.messages.get(seq);
    if (message && message.room_id === row.room_id) {
      const attachment = entryFromMessage(message, userId);
      if (attachment || !message.shared_memory_id) return attachment;
      return entryFromEvidence({ ...row, kind: 'shared', id: message.shared_memory_id }, data, userId);
    }
    const previous = seq === undefined ? undefined : data.preceding?.get(seq);
    return row.event === 'wish' && row.source_url && previous?.room_id === row.room_id
      && previous.link_share?.url === row.source_url ? entryFromMessage(previous, userId) : undefined;
  }
  if (row.kind === 'saved') {
    const local = data.local.get(row.id);
    const memory = local ?? data.saved.get(row.id);
    return memory ? { memory, target: { kind: local ? 'local' : 'saved', id: row.id } } : undefined;
  }
  const schedule = row.kind === 'schedule' ? data.schedules.get(row.id) : undefined;
  if (row.kind === 'schedule' && (!schedule || schedule.room_id !== row.room_id)) return undefined;
  const sharedId = schedule ? schedule.shared_memory_id : row.id;
  if (sharedId) {
    const shared = data.shared.get(sharedId);
    const memory = shared && shared.room_id === row.room_id ? memoryFromShare(shared, userId) : undefined;
    return memory && shared ? { memory, target: { kind: 'shared', id: sharedId }, firstMessageSeq: shared.first_message_seq } : undefined;
  }
  const local = schedule?.created_by === userId && schedule.memory_key ? data.local.get(schedule.memory_key) : undefined;
  return local ? { memory: local, target: { kind: 'local', id: local.id } } : undefined;
}
