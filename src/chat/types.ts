import type { FriendProfile } from '../friends/types';
import type { ShareTag } from '../data/linkTags';

export type MessageLink = { url: string; title: string; note: string; tags: ShareTag[]; thumbnailUrl?: string };

export type Chat = {
  id: string; peer: FriendProfile; createdAt: string; lastMessage: string | null;
  lastMessageAt: string | null; unreadCount: number; peerReadSeq: number;
};
export type Message = {
  seq: number; room_id: string; sender_id: string; client_id: string; body: string; created_at: string;
  link_share?: MessageLink | null;
};
export type PendingMessage = { clientId: string; body: string; createdAt: string; status: 'sending' | 'failed' };
