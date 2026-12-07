import type { FriendProfile } from '../friends/types.ts';
import type { Screenshot } from '../data/screenshot.ts';
import type { ShareTag } from '../data/linkTags.ts';

export type MessageLink = { url: string; title: string; note: string; tags: ShareTag[]; thumbnailUrl?: string; screenshot?: Screenshot };

export type MessagePhoto = { path: string; title: string; note: string; tags: ShareTag[] };
export type SharedPhotoMessage = Pick<Message, 'seq' | 'room_id' | 'sender_id' | 'created_at'> & { photo_share: MessagePhoto };

export type Chat = {
  id: string; createdAt: string; lastMessage: string | null;
  lastMessageAt: string | null; unreadCount: number; peerReadSeq: number;
} & (
  | { kind?: 'direct'; peer: FriendProfile }
  | { kind: 'group'; participants: FriendProfile[]; lastSenderName: string | null }
);
export type Message = {
  seq: number; room_id: string; sender_id: string; client_id: string; body: string; created_at: string;
  photo_share?: MessagePhoto | null;
  link_share?: MessageLink | null;
  shared_memory_id?: string | null;
  schedule_id?: string | null;
  schedule_proposal_version?: number | null;
  schedule_proposal_start?: number | null;
};
export type SharedMemoryRow = {
  id: string; room_id: string; sender_id: string; first_message_seq: number; link_data: MessageLink; created_at: string;
};
export type RecentSharedMemory = Omit<SharedMemoryRow, 'first_message_seq'> & { peer_name: string | null };
export type PendingMessage = { clientId: string; body: string; createdAt: string; status: 'sending' | 'failed' };
