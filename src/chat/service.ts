import { failure, trace } from '../data/mediaDiagnostics.ts';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { MemoryMessage } from '../data/memoryCards.ts';
import type { Chat, Message, MessageLink, MessagePhoto, RecentSharedMemory, SharedMemoryRow, SharedPhotoMessage } from './types.ts';

const memoryColumns = 'seq, room_id, sender_id, created_at, photo_share, link_share, shared_memory_id';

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
    messageContext: (roomId: string, seq: number, signal: AbortSignal) =>
      rpc<Message[]>('get_mimo_message_context', { chat_id: roomId, around_seq: seq }, signal),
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
    async recentSearchMemories(signal: AbortSignal, roomIds?: string[]): Promise<MemoryMessage[]> {
      if (!client) throw new Error('로그인 후 다시 시도해 주세요.');
      if (roomIds?.length === 0) return [];
      const query = client.from('mimo_chat_messages')
        .select(memoryColumns)
        .is('schedule_id', null)
        .or('photo_share.not.is.null,link_share.not.is.null')
        .order('created_at', { ascending: false }).order('seq', { ascending: false }).limit(48);
      const { data, error } = await (roomIds ? query.in('room_id', roomIds) : query).abortSignal(signal);
      if (error) throw new Error('최근 공유한 기억을 불러오지 못했어요.');
      return data ?? [];
    },
    async memoryMessages(seqs: number[], signal: AbortSignal, roomId?: string): Promise<MemoryMessage[]> {
      if (!client || !seqs.length) return [];
      const query = client.from('mimo_chat_messages').select(memoryColumns).in('seq', seqs)
        .is('schedule_id', null).or('photo_share.not.is.null,link_share.not.is.null,shared_memory_id.not.is.null');
      const { data, error } = await (roomId ? query.eq('room_id', roomId) : query).abortSignal(signal);
      if (error) throw error;
      return data ?? [];
    },
    async memoryShareHistory(key: string, signal: AbortSignal): Promise<MemoryMessage[]> {
      if (!client) throw new Error('로그인 후 다시 시도해 주세요.');
      const rows: MemoryMessage[] = [];
      let after = 0;
      for (;;) {
        // The existing message RLS restricts results to currently accessible rooms.
        let query = client.from('mimo_chat_messages').select(memoryColumns)
          .is('schedule_id', null).gt('seq', after).order('seq').limit(200);
        if (key.startsWith('photo:')) query = query.eq('photo_share->>path', key.slice(6));
        else if (key.startsWith('screenshot:')) query = query.eq('link_share->screenshot->>path', key.slice(11));
        else if (key.startsWith('url:')) query = query.eq('link_share->>url', key.slice(4));
        else return [];
        const { data, error } = await query.abortSignal(signal);
        if (error) throw new Error('공유 기록을 불러오지 못했어요.');
        if (!data?.length) return rows;
        const page = data as MemoryMessage[];
        const next = page.at(-1)!.seq;
        if (!Number.isSafeInteger(next) || next <= after) throw new Error('공유 기록 순서를 확인할 수 없어요.');
        rows.push(...page);
        after = next;
      }
    },
    async precedingMemoryMessage(roomId: string, seq: number, from: string, until: string, signal: AbortSignal): Promise<MemoryMessage | undefined> {
      if (!client) return undefined;
      const { data, error } = await client.from('mimo_chat_messages').select(memoryColumns + ', schedule_id')
        .eq('room_id', roomId).lt('seq', seq).gte('created_at', from).lte('created_at', until)
        .order('seq', { ascending: false }).limit(1).abortSignal(signal);
      if (error) throw error;
      const previous = data?.[0] as (MemoryMessage & Pick<Message, 'schedule_id'>) | undefined;
      return previous && !previous.schedule_id && previous.link_share ? previous : undefined;
    },
    async sharedPhotos(signal: AbortSignal): Promise<SharedPhotoMessage[]> {
      if (!client) throw new Error('로그인 후 다시 시도해 주세요.');
      const photos: SharedPhotoMessage[] = [];
      let after = 0;
      for (;;) {
        // The chat message SELECT policy restricts this query to the viewer's rooms.
        const { data, error } = await client.from('mimo_chat_messages')
          .select('seq, room_id, sender_id, created_at, photo_share')
          .not('photo_share', 'is', null).gt('seq', after).order('seq').limit(200).abortSignal(signal);
        const rows = data as SharedPhotoMessage[] | null;
        const last = rows?.at(-1);
        if (error || (last && last.seq <= after)) throw new Error('공유 사진을 불러오지 못했어요.');
        if (!rows?.length || !last) return photos;
        photos.push(...rows);
        after = last.seq;
      }
    },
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
