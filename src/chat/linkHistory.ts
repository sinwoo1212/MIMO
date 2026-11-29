import type { Message } from './types.ts';
import { mergeMessages } from './model.ts';
import { sharedMemories, type Memory } from '../data/memorySearch.ts';
import type { SavedLink } from '../data/model.ts';

/** Unlike person memories, this list represents messages, not unique URLs. */
export function chatLinkHistory(messages: readonly Message[], roomId: string, userId: string, saved: readonly SavedLink[]): Memory[] {
  return mergeMessages([], messages.filter(message => message.room_id === roomId)).flatMap(message =>
    sharedMemories([message], saved, userId, message.sender_id).map((memory, index) => {
      // Detail must show this event's timestamp/memo, not the registry's first share.
      const { sharedMemoryId: _registryId, ...event } = memory;
      return { ...event, id: `${message.seq}:${index}`, roomId };
    }),
  );
}

/** One bounded RPC page per request; text-only pages can still have older links. */
export async function readChatLinkPage(
  fetchPage: (cursor: { before?: number }, signal: AbortSignal) => Promise<Message[]>,
  before: number | undefined,
  signal: AbortSignal,
) {
  const messages = await fetchPage({ before }, signal);
  if (signal.aborted) throw new Error('Aborted');
  const next = messages.length ? Math.min(...messages.map(message => message.seq)) : before;
  if (messages.some(message => !Number.isSafeInteger(message.seq) || message.seq <= 0 || (before !== undefined && message.seq >= before))) {
    throw new Error('Invalid message cursor');
  }
  return { messages, before: next, hasMore: messages.length === 50 };
}
