export type FriendProfile = { id: string; username: string; name: string; avatarUrl: string | null };
export type FriendNotice = {
  id: string; title: string; sender: FriendProfile; createdAt: string;
  status: 'pending' | 'accepted'; acceptedAt: string | null;
};
export type SocialData = { friends: FriendProfile[]; notices: FriendNotice[] };
export type SocialState = SocialData & { ready: boolean; refreshing: boolean; error: string; revision: number };
export type SocialService = {
  load(signal?: AbortSignal): Promise<SocialData>;
  sendRequest(targetId: string, signal?: AbortSignal): Promise<void>;
  acceptRequest(requestId: string, signal?: AbortSignal): Promise<void>;
  watch(userId: string, changed: () => void): () => void;
};
