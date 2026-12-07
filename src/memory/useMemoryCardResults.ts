import { useEffect, useState } from 'react';
import { chatService } from '../chat/ChatProvider';
import { savedMapMemories } from '../data/mapPlaceService';
import { entryFromEvidence, memorySequence, memoryUuid, type MemoryCardEntry } from '../data/memoryCards';
import type { SavedLink } from '../data/model';
import type { NaturalSearchResponse } from '../data/naturalSearch';
import { scheduleService } from './useSchedule';

type Result = Extract<NaturalSearchResponse, { kind: 'results' }>;

export function useMemoryCardResults(result: Result | undefined, links: readonly SavedLink[], userId: string) {
  const [loaded, setLoaded] = useState<{ result: Result; links: readonly SavedLink[]; userId: string; entries: MemoryCardEntry[]; failed: boolean }>();
  useEffect(() => {
    if (!result || !userId) return;
    const request = new AbortController();
    const { signal } = request;
    const local = new Map(links.map(link => [link.id, link]));
    const ids = (kind: Result['evidence'][number]['kind']) => [...new Set(result.evidence.filter(row => row.kind === kind).map(row => row.id))];

    async function load() {
      const [messages, schedules, saved] = await Promise.all([
        chatService.memoryMessages(ids('message').flatMap(id => memorySequence(id) ?? []), signal),
        Promise.all(ids('schedule').filter(id => memoryUuid.test(id)).map(async id => {
          try { return [id, await scheduleService.get(id, signal)] as const; }
          catch (error) {
            if (error instanceof Error && (error.cause as { code?: string })?.code === '42501') return [id, null] as const;
            throw error;
          }
        })),
        result?.local ? savedMapMemories(userId, ids('saved').filter(id => !local.has(id)), signal) : [],
      ]);
      const sharedIds = new Set([
        ...ids('shared'),
        ...messages.map(row => row.shared_memory_id),
        ...schedules.map(([, row]) => row?.shared_memory_id),
      ]);
      const messageMap = new Map(messages.map(row => [row.seq, row]));
      const [shared, preceding] = await Promise.all([
        Promise.all([...sharedIds].flatMap(id => id && memoryUuid.test(id) ? [chatService.sharedMemory(id, signal)] : [])),
        Promise.all((result?.evidence ?? []).flatMap(row => {
          const seq = row.kind === 'message' ? memorySequence(row.id) : undefined;
          const date = Date.parse(row.created_at);
          if (row.event !== 'wish' || !row.source_url || !row.room_id || seq === undefined || messageMap.has(seq) || !Number.isFinite(date)) return [];
          const from = new Date(date - 180000).toISOString();
          return [chatService.precedingMemoryMessage(row.room_id, seq, from, row.created_at, signal)
            .then(previous => previous ? [[seq, previous] as const] : [])];
        })),
      ]);
      const sources = {
        local, messages: messageMap, preceding: new Map(preceding.flat()),
        schedules: new Map(schedules.flatMap(([id, row]) => row ? [[id, row] as const] : [])),
        shared: new Map(shared.flatMap(row => row ? [[row.id, row] as const] : [])),
        saved: new Map(saved.map(link => [link.id, link])),
      };
      return result?.evidence.flatMap(row => entryFromEvidence(row, sources, userId) ?? []) ?? [];
    }
    void load().then(entries => {
      if (!signal.aborted) setLoaded({ result, links, userId, entries, failed: false });
    }).catch(() => {
      if (!signal.aborted) setLoaded({ result, links, userId, entries: [], failed: true });
    });
    return () => request.abort();
  }, [result, links, userId]);

  const current = loaded?.result === result && loaded?.links === links && loaded?.userId === userId ? loaded : undefined;
  return { entries: current?.entries, failed: current?.failed };
}
