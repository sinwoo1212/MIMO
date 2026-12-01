import { useCallback, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { chatService, useChats } from './ChatProvider';
import { mergeMessages, newClientId } from './model';
import { scheduleService } from '../memory/useSchedule';
import type { Schedule } from '../memory/scheduleService';
import { syncMessages } from './sync';
import type { Message, PendingMessage } from './types';

export function useRoom(roomId: string, userId: string) {
  const { refresh } = useChats();
  const [schedules, setSchedules] = useState<Record<string, Schedule>>({});
  const [messages, setMessages] = useState<Message[]>([]);
  const rows = useRef<Message[]>([]);
  const syncedThrough = useRef<number | null>(null);
  const [pending, setPending] = useState<PendingMessage[]>([]);
  const inFlight = useRef(new Set<string>());
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [hasOlder, setHasOlder] = useState(true);
  const active = useRef(false);
  const atBottom = useRef(true);
  const lastRead = useRef(0);
  const readRunning = useRef(false);
  const request = useRef<AbortController | null>(null);
  const resync = useRef<() => void>(() => {});
  const refreshSchedules = useRef<() => void>(() => {});
  const apply = useCallback((incoming: Message[]) => {
    rows.current = mergeMessages(rows.current, incoming);
    setMessages(rows.current);
    const acknowledged = new Set(incoming.map(row => row.client_id));
    setPending(current => current.filter(row => !acknowledged.has(row.clientId)));
  }, []);
  const markRead = useCallback(async () => {
    const seq = syncedThrough.current;
    if (!seq || !active.current || !atBottom.current || readRunning.current || seq <= lastRead.current) return;
    readRunning.current = true;
    try {
      await chatService.read(roomId, seq, request.current?.signal);
      if (active.current) { lastRead.current = seq; void refresh(); }
    } catch (cause) {
      if (active.current) setError(cause instanceof Error ? cause.message : '읽음 상태를 저장하지 못했어요.');
    } finally { readRunning.current = false; }
  }, [roomId, refresh]);
  useFocusEffect(useCallback(() => {
    const controller = new AbortController(); request.current = controller;
    let running = false, queued = false;
    let checkingSchedules = false, schedulesQueued = false;
    refreshSchedules.current = async () => {
      if (!active.current || controller.signal.aborted) return;
      if (checkingSchedules) { schedulesQueued = true; return; }
      const ids = [...new Set(rows.current.flatMap(row => row.schedule_id ? [row.schedule_id] : []))];
      if (!ids.length) return;
      checkingSchedules = true;
      try {
        const collected: Schedule[] = [];
        for (let offset = 0; offset < ids.length && !controller.signal.aborted; offset += 100) {
          const requested = ids.slice(offset, offset + 100);
          let batch: Schedule[];
          try { batch = await scheduleService.listForChat(roomId, requested, controller.signal); }
          catch (error) {
            if (controller.signal.aborted) return;
            const cause = error instanceof Error ? error.cause as { code?: string } | undefined : undefined;
            if (cause?.code !== 'PGRST202') return;
            const results = await Promise.allSettled(requested.map(id => scheduleService.get(id, controller.signal)));
            batch = results.flatMap(result => result.status === 'fulfilled' ? [result.value] : []);
          }
          collected.push(...batch.filter(schedule => schedule.room_id === roomId));
        }
          if (!controller.signal.aborted) setSchedules(current => {
            const next = { ...current };
            for (const id of ids) delete next[id];
            for (const schedule of collected) next[schedule.id] = schedule;
            return next;
          });
      } finally {
        checkingSchedules = false;
        if (schedulesQueued && !controller.signal.aborted) { schedulesQueued = false; refreshSchedules.current(); }
      }
    };
    active.current = AppState.currentState !== 'background' && AppState.currentState !== 'inactive';
    const sync = async () => {
      if (!active.current || controller.signal.aborted) return;
      if (running) { queued = true; return; }
      running = true;
      try {
        do {
          queued = false;
          const result = await syncMessages(
            (cursor, signal) => chatService.messages(roomId, cursor, signal),
            syncedThrough.current, controller.signal,
            (batch, through) => { apply(batch); syncedThrough.current = through; },
          );
          if (controller.signal.aborted) return;
          if (result.hasOlder !== undefined) setHasOlder(result.hasOlder);
        } while (queued && active.current);
        refreshSchedules.current();
        setError(''); setReady(true);
        await markRead();
      } catch (cause) {
        if (!controller.signal.aborted) { setReady(true); setError(cause instanceof Error ? cause.message : '메시지를 불러오지 못했어요.'); }
      } finally {
        running = false;
        if (queued && active.current && !controller.signal.aborted) void sync();
      }
    };
    resync.current = () => { void sync(); void refresh(); };
    const stop = chatService.watch(userId, () => { void sync(); }, roomId);
    const listener = AppState.addEventListener('change', state => {
      active.current = state === 'active';
      if (active.current) resync.current();
    });
    const timer = setInterval(() => { void sync(); }, 10000);
    resync.current();
    return () => { active.current = false; controller.abort(); stop(); listener.remove(); clearInterval(timer); resync.current = () => {}; refreshSchedules.current = () => {}; };
  }, [roomId, userId, apply, markRead, refresh]));
  const loadOlder = async () => {
    if (loadingOlder || !hasOlder || !rows.current.length) return;
    setLoadingOlder(true);
    try {
      const batch = await chatService.messages(roomId, { before: rows.current.at(-1)!.seq }, request.current?.signal);
      if (request.current?.signal.aborted) return;
      apply(batch); setHasOlder(batch.length === 50); refreshSchedules.current();
    } catch (cause) {
      if (active.current) setError(cause instanceof Error ? cause.message : '이전 메시지를 불러오지 못했어요.');
    } finally { setLoadingOlder(false); }
  };
  const sendPending = async (message: PendingMessage) => {
    if (inFlight.current.has(message.clientId)) return;
    inFlight.current.add(message.clientId);
    setPending(current => [...current.filter(row => row.clientId !== message.clientId), { ...message, status: 'sending' }]);
    try {
      const saved = await chatService.send(roomId, message.body, message.clientId);
      apply([saved]);
      // Sending does not advance syncedThrough: drain from the last server
      // cursor even when the response follows a not-yet-received message.
      resync.current(); void refresh();
    } catch {
      setPending(current => current.map(row => row.clientId === message.clientId ? { ...row, status: 'failed' } : row));
    } finally { inFlight.current.delete(message.clientId); }
  };
  return { messages, schedules, pending, ready, error, hasOlder, loadingOlder, loadOlder,
    retry: () => resync.current(), retrySend: sendPending,
    send: (body: string) => sendPending({ clientId: newClientId(), body: body.trim(), createdAt: new Date().toISOString(), status: 'sending' }),
    setAtBottom: (value: boolean) => { atBottom.current = value; if (value) void markRead(); },
  };
}
