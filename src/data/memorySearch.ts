import type { Message } from '../chat/types.ts';
import { isNaverFallbackTitle, linkSource } from './linkMetadata.ts';
import type { SavedLink } from './model.ts';
import { webLinks } from './sharedLink.ts';

export type Memory = SavedLink & { direction?: 'sent' | 'received' };

export function sharedMemories(
  messages: readonly Message[], savedLinks: readonly SavedLink[], userId: string, friendId: string,
): Memory[] {
  const savedByUrl = new Map(savedLinks.map(link => [link.url, link]));
  return messages.flatMap(message => {
    if (message.sender_id !== userId && message.sender_id !== friendId) return [];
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

export function searchMemories(memories: readonly Memory[], query: string): Memory[] {
  const keywords = query.toLocaleLowerCase().trim().split(/\s+/u).filter(Boolean);
  return memories.filter(({ title, source, url, note, tags }) => {
    const searchable = [title, source, url, note, ...(tags ?? [])].join(' ').toLocaleLowerCase();
    return keywords.every(keyword => searchable.includes(keyword));
  });
}
