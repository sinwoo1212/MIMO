import type { SupabaseClient } from '@supabase/supabase-js';
import type { SocialData } from './types.ts';

export type FriendCandidate = { id: string; username: string; nickname: string; request_status: 'none' | 'sent' | 'received' | 'friend' };
export function normalizeSearch(value: string) { return value.trim().toLowerCase(); }

export function createFriendService(client: SupabaseClient | null) {
  return {
    async search(value: string, signal?: AbortSignal): Promise<FriendCandidate[]> {
      const query = normalizeSearch(value);
      if (!/^[a-z0-9_]{1,32}$/.test(query)) return [];
      if (!client) throw new Error('로그인 후 다시 시도해주세요.');
      const request = client.rpc('search_mimo_users', { search_term: query });
      const { data, error } = await (signal ? request.abortSignal(signal) : request);
      if (error) throw new Error(error.code === 'PGRST202' || error.code === '42P01'
        ? '친구 검색 기능을 준비 중이에요. 잠시 후 다시 시도해주세요.'
        : '친구 검색을 완료하지 못했어요. 연결을 확인하고 다시 시도해주세요.');
      return data ?? [];
    },
    async sendRequest(targetId: string, signal?: AbortSignal): Promise<void> {
      if (!client) throw new Error('로그인 후 다시 시도해주세요.');
      const request = client.rpc('send_mimo_friend_request', { target_id: targetId });
      const { error } = await (signal ? request.abortSignal(signal) : request);
      if (error) throw new Error(error.message === 'Already friends' ? '이미 친구인 계정이에요.'
        : error.message === 'Request already received' ? '이미 받은 친구 요청이 있어요. 알림에서 확인해주세요.'
        : '친구 요청을 보내지 못했어요. 잠시 후 다시 시도해주세요.');
    },
    async load(signal?: AbortSignal): Promise<SocialData> {
      if (!client) throw new Error('로그인 후 다시 시도해주세요.');
      const request = client.rpc('get_mimo_social_state');
      const { data, error } = await (signal ? request.abortSignal(signal) : request);
      if (error) throw new Error(error.code === 'PGRST202' || error.code === '42P01'
        ? '친구·알림 기능이 아직 서버에 준비되지 않았어요. 잠시 후 다시 시도해주세요.'
        : '친구와 알림을 불러오지 못했어요. 연결을 확인하고 다시 시도해주세요.');
      if (!data || !Array.isArray(data.friends) || !Array.isArray(data.notices)) throw new Error('친구와 알림 데이터를 확인하지 못했어요.');
      return data as SocialData;
    },
    async acceptRequest(requestId: string, signal?: AbortSignal): Promise<void> {
      if (!client) throw new Error('로그인 후 다시 시도해주세요.');
      const request = client.rpc('accept_mimo_friend_request', { request_id: requestId });
      const { error } = await (signal ? request.abortSignal(signal) : request);
      if (error) throw new Error('친구 요청을 수락하지 못했어요. 다시 시도해주세요.');
    },
    watch(userId: string, changed: () => void): () => void {
      if (!client) return () => {};
      const channel = client.channel(`mimo-social-${userId}`);
      for (const [table, column] of [
        ['mimo_friend_requests', 'sender_id'], ['mimo_friend_requests', 'recipient_id'],
        ['mimo_friendships', 'user_low'], ['mimo_friendships', 'user_high'],
      ]) {
        channel.on('postgres_changes', { event: '*', schema: 'public', table: table!, filter: `${column}=eq.${userId}` }, changed);
      }
      channel.subscribe(status => { if (status === 'SUBSCRIBED') changed(); });
      return () => { void client.removeChannel(channel); };
    },
  };
}
