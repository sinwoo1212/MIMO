import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { supabase } from '../auth/supabaseClient';
import { createScheduleService, type Schedule } from './scheduleService';

export const scheduleService = createScheduleService(supabase);

export function useSchedule(id?: string, poll = false) {
  const [result, setResult] = useState<Schedule>();
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const revision = useRef(0);
  const refresh = () => setAttempt(value => value + 1);
  useFocusEffect(useCallback(() => {
    if (!id) return;
    const request = new AbortController();
    let running = false;
    async function load() {
      if (running || request.signal.aborted || !id) return;
      running = true;
      const before = revision.current;
      try {
        const data = await scheduleService.get(id, request.signal);
        if (!request.signal.aborted && before === revision.current) { setResult(data); setError(''); }
      } catch (cause) {
        if (!request.signal.aborted && before === revision.current) {
          if (cause instanceof Error && (cause.cause as { code?: string } | undefined)?.code === '42501')
            setResult(current => current?.id === id ? undefined : current);
          setError(cause instanceof Error ? cause.message : '일정을 불러오지 못했어요.');
        }
      } finally { running = false; }
    }
    void load();
    const timer = poll ? setInterval(() => { void load(); }, 12000) : undefined;
    return () => { request.abort(); if (timer) clearInterval(timer); };
  }, [id, poll, attempt]));
  return { schedule: result?.id === id ? result : undefined, error, refresh, setSchedule: (updated: Schedule) => {
    revision.current++;
    setResult(updated);
    setError('');
  } };
}

export function useMemorySchedules(memoryId: string | undefined, roomId: string | undefined, localKey: string) {
  const [schedules, setSchedules] = useState<Schedule[]>();
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useFocusEffect(useCallback(() => {
    const controller = new AbortController();
    let running = false;
    async function load() {
      if (running || controller.signal.aborted) return;
      running = true;
      try {
        const result = await scheduleService.listForMemory(memoryId, roomId, localKey, controller.signal);
        if (!controller.signal.aborted) { setSchedules(result); setError(''); }
      } catch (cause) {
        if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : '일정을 불러오지 못했어요.');
      } finally { running = false; }
    }
    void load();
    const timer = setInterval(() => { void load(); }, 10000);
    return () => { controller.abort(); clearInterval(timer); };
  }, [memoryId, roomId, localKey, attempt]));
  return { schedules, error, retry: () => setAttempt(value => value + 1) };
}
