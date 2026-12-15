import { failure, trace } from './mediaDiagnostics';
import { supabase } from '../auth/supabaseClient';
import { newClientId } from '../chat/model';
import type { MessagePhoto } from '../chat/types';
import type { ShareTarget } from './linkShare';
import { photoBucket, photoBytes, type SharePhoto } from './sharePhoto';

export function createPhotoSender(
  roomFor: (friendId: string) => Promise<string | undefined>,
  send: (roomId: string, clientId: string, photo: MessagePhoto) => Promise<unknown>,
) {
  const drafts = new Map<string, { clientId: string; uploaded: boolean }>();
  return async (target: ShareTarget, photo: SharePhoto, detail: Omit<MessagePhoto, 'path'>) => {
    if (!supabase) throw new Error('로그인 후 다시 시도해 주세요.');
    const { data, error: sessionError } = await supabase.auth.getSession();
    const user = data.session?.user;
    if (sessionError || !user) throw new Error('로그인 후 다시 시도해 주세요.');
    const roomId = target.roomId ?? (target.friendId ? await roomFor(target.friendId) : undefined);
    if (!roomId) throw new Error('채팅방을 찾을 수 없어요. 잠시 후 다시 시도해 주세요.');
    const key = JSON.stringify([user.id, roomId, photo.uri, detail]);
    const attempt = drafts.get(key) ?? { clientId: newClientId(), uploaded: false };
    drafts.set(key, attempt);
    const path = `${user.id}/${attempt.clientId}`;
    if (!attempt.uploaded) {
      const bucket = supabase.storage.from(photoBucket);
      trace("photo.upload");
      const { error } = await bucket.upload(path, await photoBytes(photo), {
        contentType: photo.mime, upsert: false,
      });
      if (error) {
        // A lost response may mean the immutable object already exists.
        const problem = failure("photo.upload", error);
        const confirmation = await bucket.createSignedUrl(path, 60);
        if (confirmation.error) throw problem;
      }
      trace("photo.upload.ok");
      attempt.uploaded = true;
    }
    await send(roomId, attempt.clientId, { ...detail, path });
    return roomId;
  };
}

export async function chatPhotoUrl(path: string) {
  const { data, error } = await supabase?.storage.from(photoBucket).createSignedUrl(path, 3600) ?? {};
  if (error || !data) throw new Error('사진을 불러오지 못했어요.');
  return data.signedUrl;
}
