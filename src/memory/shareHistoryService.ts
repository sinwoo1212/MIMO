import type { SupabaseClient } from '@supabase/supabase-js';
import type { MemoryMessage } from '../data/memoryCards.ts';
import { matchingShareEvents, validShareDay, type ShareDate } from './shareHistoryModel.ts';

const columns = 'seq,room_id,sender_id,created_at,link_share,photo_share,shared_memory_id';
function dateFailure(operation: string, error: { code?: string; message?: string; status?: number }) {
  const code = error.code ?? (error.status ? String(error.status) : 'NETWORK');
  const detail = code === 'PGRST202' ? '서버 함수를 찾을 수 없어요.'
    : code === '42P01' || code === 'PGRST205' ? '서버 날짜 테이블을 찾을 수 없어요.'
    : code === '42703' || code === 'PGRST204' ? '서버 날짜 구조가 일치하지 않아요.'
    : code === '42501' ? '접근 권한이 없어요.'
    : code === '401' || code === 'PGRST301' ? '로그인 상태를 확인해 주세요.'
    : '서버 연결과 설정을 확인해 주세요.';
  return new Error(`${operation} ${detail} (${code})`, { cause: error });
}
export function createShareHistoryService(client: SupabaseClient | null) {
  function connection() {
    if (!client) throw new Error('로그인 후 다시 시도해 주세요.');
    return client;
  }
  return {
    async events(userId: string, key: string, signal: AbortSignal) {
      const rows: MemoryMessage[] = [];
      let after = 0;
      for (;;) {
        // RLS additionally restricts the sender's events to accessible rooms.
        let query = connection().from('mimo_chat_messages').select(columns).eq('sender_id', userId)
          .is('schedule_id', null).gt('seq', after).order('seq').limit(200);
        if (key.startsWith('photo:')) query = query.eq('photo_share->>path', key.slice(6));
        else if (key.startsWith('screenshot:')) query = query.eq('link_share->screenshot->>path', key.slice(11));
        else query = query.eq('link_share->>url', key.slice(4));
        const { data, error } = await query.abortSignal(signal);
        if (error) throw new Error('공유 기록을 불러오지 못했어요.');
        if (!data?.length) return matchingShareEvents(rows, key, userId);
        const page = data as MemoryMessage[];
        const next = page.at(-1)!.seq;
        if (!Number.isSafeInteger(next) || next <= after) throw new Error('공유 기록 순서를 확인할 수 없어요.');
        rows.push(...page);
        after = next;
      }
    },
    async dates(userId: string, seqs: number[], signal: AbortSignal) {
      const result: ShareDate[] = [];
      for (let i = 0; i < seqs.length; i += 200) {
        const { data, error, status } = await connection().from('mimo_share_dates').select('message_seq,visit_date,revision')
          .eq('owner_id', userId).in('message_seq', seqs.slice(i, i + 200)).abortSignal(signal);
        if (error) throw dateFailure('개별 날짜를 불러오지 못했어요.', { ...error, status });
        result.push(...(data ?? []));
      }
      return result;
    },
    async save(seq: number, day: string | null, revision: number): Promise<ShareDate> {
      if (day !== null && !validShareDay(day)) throw new Error('올바른 날짜를 선택해 주세요.');
      const { data, error, status } = await connection().rpc('set_mimo_share_date', {
        event_seq: seq, visit_day: day, expected_revision: revision,
      });
      if (error) throw error.code === 'M0001'
        ? new Error('다른 화면에서 날짜가 변경됐어요. 취소 후 목록을 새로고침해 주세요.')
        : dateFailure('날짜를 저장하지 못했어요.', { ...error, status });
      if (!data) throw new Error('날짜 저장 결과를 확인하지 못했어요.');
      return data as ShareDate;
    },
  };
}
