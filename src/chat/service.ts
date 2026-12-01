import { failure, trace } from '../data/mediaDiagnostics.ts';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Chat, Message, MessageLink, MessagePhoto, RecentSharedMemory, SharedMemoryRow } from './types.ts';

const leaveErrors: Record<string, string> = {
  PGRST202: '서버에서 채팅방 나가기 함수를 찾지 못했어요. 관리자에게 DB 설정 확인을 요청해주세요. (PGRST202)',
  '42P01': '채팅방 나가기에 필요한 서버 테이블이 없어요. 관리자에게 DB 업데이트를 요청해주세요. (42P01)',
  '42703': '채팅방 나가기에 필요한 서버 컬럼이 없어요. 관리자에게 DB 업데이트를 요청해주세요. (42703)',
  '42883': '채팅방 나가기에 필요한 서버 함수가 없어요. 관리자에게 DB 업데이트를 요청해주세요. (42883)',
  '42501': '이 채팅방을 나갈 권한이 없어요. 로그인 상태와 채팅방 접근 권한을 확인해주세요. (42501)',
};

export class ChatLeaveError extends Error {
  readonly rpc = 'leave_mimo_chat';
  readonly code: string;
  constructor(code: string) {
    super(leaveErrors[code] ?? '채팅방을 나가지 못했어요. 연결을 확인하고 다시 시도해주세요.');
    this.name = 'ChatLeaveError';
    this.code = code;
  }
}

export function createChatService(client: SupabaseClient | null) {
  async function rpc<T>(name: string, args?: Record<string, unknown>, signal?: AbortSignal, fallback?: string): Promise<T> {
    if (!client) throw new Error('로그인 후 다시 시도해주세요.');
    const media = name === 'send_mimo_photo' || name === 'send_mimo_screenshot';
    if (media) trace(name);
    const request = client.rpc(name, args);
    const { data, error, status } = await (signal ? request.abortSignal(signal) : request);
    if (media && (error || !data)) throw failure(name, { ...error, status });
    if (media) trace(name + '.ok');
    if (fallback && error?.code === 'PGRST202') return rpc<T>(fallback, args, signal);
    // Keep the diagnostic code without displaying raw database details or hints.
    // Other chat RPCs retain their existing error messages and behavior.
    if (error && name === 'leave_mimo_chat') throw new ChatLeaveError(error.code);
    if (error) throw new Error(error.code === 'PGRST202' || error.code === '42P01'
      ? '채팅 DB 업데이트가 필요해요. 잠시 후 다시 시도해주세요.'
      : error.code === '42501' ? '이 채팅방에 접근할 수 없어요.' : '채팅을 동기화하지 못했어요. 연결을 확인하고 다시 시도해주세요.');
    return data as T;
  }
  return {
    list: (signal?: AbortSignal) => rpc<Chat[]>('get_mimo_chat_list', undefined, signal, 'get_mimo_chats'),
    start: (friendIds: string[], requestId: string) =>
      rpc<string>('start_mimo_chat', { friend_ids: friendIds, request_id: requestId }),
    async leave(roomId: string, group = false) {
      const saved = await rpc<boolean>(group ? 'leave_mimo_group_chat' : 'leave_mimo_chat', { chat_id: roomId });
      if (saved !== true) throw new Error('채팅방 나가기를 확인하지 못했어요. 다시 시도해주세요.');
    },
    messages: (roomId: string, cursor: { before?: number; after?: number } = {}, signal?: AbortSignal) =>
      rpc<Message[]>('get_mimo_messages', { chat_id: roomId, before_seq: cursor.before ?? null, after_seq: cursor.after ?? null }, signal),
    send: (roomId: string, body: string, clientId: string, signal?: AbortSignal) => {
      if (!body.trim() || body.trim().length > 4000) return Promise.reject(new Error('메시지를 1~4000자로 입력해주세요.'));
      return rpc<Message>('send_mimo_message', { chat_id: roomId, message_body: body.trim(), dedupe_id: clientId }, signal);
    },
    read: (roomId: string, seq: number, signal?: AbortSignal) => rpc<void>('read_mimo_chat', { chat_id: roomId, through_seq: seq }, signal),
    sendLink: (roomId: string, body: string, clientId: string, link: MessageLink) =>
      rpc<Message>('send_mimo_link', { chat_id: roomId, message_body: body, dedupe_id: clientId, link_data: link }),
    async sendScreenshot(roomId: string, clientId: string, image: MessageLink) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 30000);
      try { return await rpc<Message>('send_mimo_screenshot', { chat_id: roomId, dedupe_id: clientId, image_data: image }, controller.signal); }
      finally { clearTimeout(timer); }
    },
    sendPhoto: (roomId: string, clientId: string, photo: MessagePhoto) =>
      rpc<Message>('send_mimo_photo', { chat_id: roomId, dedupe_id: clientId, photo_data: photo }),
    async receivedMemories(signal: AbortSignal): Promise<SharedMemoryRow[]> {
      const memories: SharedMemoryRow[] = [];
      let after = 0;
      for (;;) {
        const rows = await rpc<SharedMemoryRow[]>('get_mimo_received_memories', { after_seq: after }, signal);
        const last = rows.at(-1);
        if (!last) return memories;
        if (last.first_message_seq <= after) throw new Error('받은 기억을 불러오지 못했어요.');
        memories.push(...rows);
        after = last.first_message_seq;
      }
    },
    async sharedMemory(id: string, signal: AbortSignal): Promise<SharedMemoryRow | null> {
      const [memory] = await rpc<SharedMemoryRow[]>('get_mimo_shared_memory', { memory_id: id }, signal);
      return memory ?? null;
    },
    recentSharedMemories: (signal: AbortSignal) => rpc<RecentSharedMemory[]>('get_mimo_recent_shared_memories', undefined, signal),
    watch(userId: string, changed: () => void, roomId?: string): () => void {
      if (!client) return () => {};
      const channel = client.channel(`mimo-chat-${userId}-${roomId ?? 'list'}`);
      for (const table of ['mimo_chat_rooms', 'mimo_chat_members', 'mimo_chat_messages']) {
        channel.on('postgres_changes', { event: '*', schema: 'public', table,
          ...(roomId && table !== 'mimo_chat_rooms' ? { filter: `room_id=eq.${roomId}` } : {}) }, changed);
      }
      channel.subscribe(status => { if (status === 'SUBSCRIBED') changed(); });
      return () => { void client.removeChannel(channel); };
    },
  };
}
