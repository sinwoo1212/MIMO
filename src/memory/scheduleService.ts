import type { SupabaseClient } from '@supabase/supabase-js';
import type { Memory } from '../data/memorySearch';
import { previewThumbnail } from '../data/linkMetadata.ts';

export type ScheduleMemory = Pick<Memory, 'url' | 'title' | 'source' | 'thumbnailUrl'>;
export type Schedule = {
  id: string; room_id: string; created_by: string; memory: ScheduleMemory; visit_date: string; time_zone: string;
  organizer_hours: number[]; guest_hours: number[] | null; created_at: string;
};

export function scheduleMemory(memory: Memory): ScheduleMemory {
  const thumbnailUrl = previewThumbnail(memory.thumbnailUrl);
  return {
    url: memory.url, title: memory.title.trim().slice(0, 120) || memory.source.slice(0, 120),
    source: memory.source.slice(0, 255), ...(thumbnailUrl ? { thumbnailUrl } : {}),
  };
}

export function createScheduleService(client: SupabaseClient | null) {
  async function rpc(name: string, args: Record<string, unknown>, signal?: AbortSignal): Promise<Schedule> {
    if (!client) throw new Error('로그인 후 다시 시도해주세요.');
    const request = client.rpc(name, args);
    const { data, error } = await (signal ? request.abortSignal(signal) : request);
    if (error) throw new Error(error.code === 'PGRST202' || error.code === '42P01'
      ? '일정 기능을 사용하려면 서버 업데이트가 필요해요.'
      : error.code === '42501' ? '이 일정에 접근할 수 없어요.' : '일정을 처리하지 못했어요. 잠시 후 다시 시도해주세요.');
    return data as Schedule;
  }

  return {
    get: (id: string, signal?: AbortSignal) => rpc('get_mimo_schedule', { proposal_id: id }, signal),
    share: (id: string, roomId: string, memory: ScheduleMemory, date: string, zone: string, hours: number[]) =>
      rpc('share_mimo_schedule', { proposal_id: id, chat_id: roomId, memory_data: memory, visit_day: date, zone, available_hours: hours }),
    updateHours: (id: string, hours: number[]) => rpc('set_mimo_schedule_hours', { proposal_id: id, available_hours: hours }),
  };
}
