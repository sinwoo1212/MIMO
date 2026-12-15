import type { SupabaseClient } from '@supabase/supabase-js';
import type { Memory } from '../data/memorySearch';
import { previewThumbnail } from '../data/linkMetadata.ts';

export type ScheduleMemory = Pick<Memory, 'url' | 'title' | 'source' | 'thumbnailUrl'>;
export type ScheduleParticipant = { name: string; hours: number[] | null; acceptedVersion?: number };
export type Schedule = {
  id: string; room_id: string; created_by: string; memory: ScheduleMemory; visit_date: string; time_zone: string;
  organizer_hours: number[]; guest_hours: number[] | null; created_at: string;
  shared_memory_id?: string | null; memory_key?: string | null;
  proposed_start?: number | null; proposed_by?: string | null; proposal_version?: number; confirmed_at?: string | null;
  group_name?: string | null; group_participants?: Record<string, ScheduleParticipant> | null; cancelled_at?: string | null;
};

export function scheduleMemory(memory: Memory): ScheduleMemory {
  const thumbnailUrl = previewThumbnail(memory.thumbnailUrl);
  return {
    url: memory.url, title: memory.title.trim().slice(0, 120) || memory.source.slice(0, 120),
    source: memory.source.slice(0, 255), ...(thumbnailUrl ? { thumbnailUrl } : {}),
  };
}

export function createScheduleService(client: SupabaseClient | null) {
  async function rpc<T = Schedule>(name: string, args: Record<string, unknown>, signal?: AbortSignal): Promise<T> {
    if (!client) throw new Error('로그인 후 다시 시도해주세요.');
    const request = client.rpc(name, args);
    const { data, error } = await (signal ? request.abortSignal(signal) : request);
    if (error?.code === 'M0001') throw new Error('가능 시간이나 제안이 바뀌었어요. 최신 일정을 확인해 주세요.');
    if (error?.code === 'M0002') throw new Error('일정을 공유하려면 참여자가 두 명 이상이어야 해요.');
    if (error) throw new Error(error.code === 'PGRST202' || error.code === '42P01'
      ? '일정 기능을 사용하려면 서버 업데이트가 필요해요.'
      : error.code === '42501' ? '이 일정에 접근할 수 없어요.' : '일정을 처리하지 못했어요. 잠시 후 다시 시도해주세요.', { cause: error });
    return data as T;
  }

  return {
    get: (id: string, signal?: AbortSignal) => rpc('get_mimo_schedule', { proposal_id: id }, signal),
    share: (id: string, roomId: string, memory: ScheduleMemory, date: string, zone: string, hours: number[]) =>
      rpc('share_mimo_schedule', { proposal_id: id, chat_id: roomId, memory_data: memory, visit_day: date, zone, available_hours: hours }),
    shareLinked: (id: string, roomId: string, memory: ScheduleMemory, date: string, zone: string, hours: number[],
      link: { sharedMemoryId?: string; localKey?: string; previousId?: string }) =>
      rpc('share_mimo_linked_schedule', { proposal_id: id, chat_id: roomId, memory_data: memory, visit_day: date,
        zone, available_hours: hours, memory_id: link.sharedMemoryId ?? null, local_key: link.localKey ?? null, previous_id: link.previousId ?? null }),
    listForMemory: (memoryId: string | undefined, roomId: string | undefined, localKey: string, signal?: AbortSignal) =>
      rpc<Schedule[]>('get_mimo_memory_schedules', { memory_id: memoryId ?? null, chat_id: roomId ?? null, local_key: localKey }, signal),
    listForChat: (roomId: string, ids: string[], signal?: AbortSignal) =>
      rpc<Schedule[]>('get_mimo_chat_schedules', { chat_id: roomId, schedule_ids: ids }, signal),
    proposeTime: (id: string, start: number, version: number) =>
      rpc('propose_mimo_schedule_time', { proposal_id: id, start_minute: start, expected_version: version }),
    acceptTime: (id: string, version: number) => rpc('accept_mimo_schedule_time', { proposal_id: id, version }),
    updateHours: (id: string, hours: number[]) => rpc('set_mimo_schedule_hours', { proposal_id: id, available_hours: hours }),
  };
}
