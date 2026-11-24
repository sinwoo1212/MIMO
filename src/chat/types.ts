import type { FriendProfile } from '../friends/types';

export type Chat = {
  id: string; peer: FriendProfile; createdAt: string; lastMessage: string | null;
  lastMessageAt: string | null; unreadCount: number; peerReadSeq: number;
};
export type Message = {
  seq: number; room_id: string; sender_id: string; client_id: string; body: string; created_at: string;
};
export type PendingMessage = { clientId: string; body: string; createdAt: string; status: 'sending' | 'failed' };
