import { validScreenshot, screenshotMemory, screenshotUrl, screenshotMatches } from './screenshot.ts';
import type { Message, MessageLink, SharedMemoryRow } from '../chat/types.ts';
import { isNaverFallbackTitle, linkSource, previewThumbnail } from './linkMetadata.ts';
import { normalizeUrl, type SavedLink } from './model.ts';
import { webLinks } from './sharedLink.ts';

export type Memory = SavedLink & { direction?: 'sent' | 'received'; sharedMemoryId?: string; roomId?: string };
export type PhotoMemory = Pick<Memory, 'id' | 'title' | 'source' | 'note' | 'tags' | 'createdAt' | 'direction' | 'roomId'> & { photoPath: string };
export type SearchMemory = Memory | PhotoMemory;

export function memoryFromPhoto(message: Pick<Message, 'seq' | 'room_id' | 'sender_id' | 'created_at' | 'photo_share'>, userId: string): PhotoMemory | undefined {
  const photo = message.photo_share;
  if (!photo?.path) return undefined;
  return {
    id: `photo:${message.seq}`, roomId: message.room_id, photoPath: photo.path,
    title: photo.title || '사진', source: '사진', note: photo.note, tags: photo.tags,
    createdAt: message.created_at, direction: message.sender_id === userId ? 'sent' : 'received',
  };
}

export function sharedLinkPreview(link: MessageLink) {
  try {
    if (link.screenshot !== undefined) {
      if (!validScreenshot(link.screenshot) || link.url !== screenshotUrl(link.screenshot.path)) return undefined;
      return { ...link, ...screenshotMemory(link.screenshot, '', ''), tags: link.tags };
    }
    const url = normalizeUrl(link.url);
    return { ...link, url, source: linkSource(new URL(url)), thumbnailUrl: previewThumbnail(link.thumbnailUrl) };
  } catch {
    return undefined;
  }
}

export function memoryFromShare(row: Omit<SharedMemoryRow, 'first_message_seq'>, userId: string): Memory | undefined {
  const preview = sharedLinkPreview(row.link_data);
  if (!preview) return undefined;
  return {
    ...preview, id: row.id, sharedMemoryId: row.id, roomId: row.room_id, createdAt: row.created_at,
    direction: row.sender_id === userId ? 'sent' : 'received',
  };
}

export function sharedMemories(
  messages: readonly Message[], savedLinks: readonly SavedLink[], userId: string, friendId: string,
): Memory[] {
  const savedByUrl = new Map(savedLinks.map(link => [link.url, link]));
  const firstShares = new Map<string, Message>();
  for (const message of messages) {
    const id = message.shared_memory_id;
    if (!id || !message.link_share || message.schedule_id) continue;
    if (message.sender_id !== userId && message.sender_id !== friendId) continue;
    const previous = firstShares.get(id);
    if (!previous || message.seq < previous.seq) firstShares.set(id, message);
  }
  return messages.flatMap(message => {
    if (message.schedule_id || message.photo_share) return [];
    if (message.sender_id !== userId && message.sender_id !== friendId) return [];
    if (message.shared_memory_id && message.link_share) {
      const id = message.shared_memory_id;
      if (firstShares.get(id) !== message) return [];
      const memory = memoryFromShare({
        id, room_id: message.room_id, sender_id: message.sender_id, link_data: message.link_share, created_at: message.created_at,
      }, userId);
      return memory ? [memory] : [];
    }
    if (message.link_share?.screenshot) {
      const preview = sharedLinkPreview(message.link_share);
      return preview ? [{ ...preview, id: `${message.seq}:0`, createdAt: message.created_at, direction: message.sender_id === userId ? 'sent' as const : 'received' as const }] : [];
    }
    const links = [...webLinks(message.body)];
    if (links.length === 0) return [];

    const memoParts: string[] = [];
    let offset = 0;
    for (const { start, end } of links) {
      memoParts.push(message.body.slice(offset, start));
      offset = end;
    }
    const note = [...memoParts, message.body.slice(offset)].join(' ').replace(/\s+/gu, ' ').trim();
    return [...new Set(links.map(link => link.url))].map((url, index) => {
      const saved = savedByUrl.get(url);
      const shared = message.link_share?.url === url ? message.link_share : undefined;
      const source = saved?.source ?? linkSource(new URL(url));
      const useSavedPreview = shared && saved && isNaverFallbackTitle(url, shared.title) && !isNaverFallbackTitle(url, saved.title);
      return {
        id: message.seq + ':' + index,
        url,
        title: (useSavedPreview ? saved.title : shared?.title) || saved?.title || note || url,
        source,
        thumbnailUrl: (useSavedPreview ? saved.thumbnailUrl : shared?.thumbnailUrl) || saved?.thumbnailUrl,
        tags: shared?.tags || saved?.tags,
        note,
        createdAt: message.created_at,
        direction: message.sender_id === userId ? 'sent' : 'received',
      };
    });
  });
}

export function searchMemories<T extends SearchMemory>(memories: readonly T[], query: string): T[] {
  const keywords = query.toLocaleLowerCase().trim().split(/\s+/u).filter(Boolean);
  return memories.filter(memory => {
    const { title, source, note, tags } = memory;
    const text = [title, source, note, ...(tags ?? [])].join(' ');
    if ('screenshot' in memory && memory.screenshot) return screenshotMatches(memory.screenshot, query, text);
    const searchable = ('url' in memory ? `${text} ${memory.url}` : text).toLocaleLowerCase();
    return keywords.every(keyword => searchable.includes(keyword));
  });
}
