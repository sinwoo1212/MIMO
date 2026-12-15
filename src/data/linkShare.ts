import { normalizeUrl, type SavedLink } from './model.ts';
import type { LinkMetadata } from './linkMetadata.ts';
import { linkSource } from './linkMetadata.ts';
import type { MessageLink } from '../chat/types.ts';

import { isShareTag, type ShareTag } from './linkTags.ts';
export function recipientLabel(name?: string) { return name ? `${name}에게 보내기` : '친구를 선택해 주세요'; }
export function shareBody(url: string, note: string) {
  const address = normalizeUrl(url);
  if (note.length > 100) throw new Error('메모는 100자 이내로 적어 주세요.');
  const body = [note.trim(), address].filter(Boolean).join('\n');
  if (body.length > 4000) throw new Error('링크와 메모를 4000자 이내로 줄여 주세요.');
  return body;
}
export type ShareTarget = { friendId: string; roomId?: never } | { roomId: string; friendId?: never };
export type ShareDraft = ShareTarget & { url: string; title: string; note: string; tag?: ShareTag; metadata?: LinkMetadata };
type Dependencies = {
  roomFor(friendId: string): Promise<string | undefined>;
  save(draft: ShareDraft & { tag: ShareTag }): Promise<void>;
  send(roomId: string, body: string, clientId: string, link: MessageLink): Promise<unknown>;
  newId(): string;
};

/** One draft owns its retry identities, including an ambiguous network failure. */
export function createLinkSender(deps: Dependencies) {
  const identities = new Map<string, { id: string; delivered: boolean; link: MessageLink }>();
  let inFlight: Promise<string> | undefined;
  return {
    send(draft: ShareDraft): Promise<string> {
      if (inFlight) return inFlight;
      const work = async () => {
        if (!draft.friendId && !draft.roomId) throw new Error('받는 사람을 선택해 주세요.');
        if (!isShareTag(draft.tag)) throw new Error('태그를 하나 선택해 주세요.');
        const body = shareBody(draft.url, draft.note);
        const roomId = draft.roomId ?? (draft.friendId ? await deps.roomFor(draft.friendId) : undefined);
        if (!roomId) throw new Error('채팅방을 찾을 수 없어요. 잠시 후 다시 시도해 주세요.');
        const link: MessageLink = {
          url: normalizeUrl(draft.url), title: (draft.title.trim() || draft.metadata?.title?.trim() || linkSource(new URL(draft.url))).slice(0, 120),
          note: draft.note.trim(), tags: [draft.tag],
          ...(draft.metadata?.thumbnailUrl ? { thumbnailUrl: draft.metadata.thumbnailUrl } : {}),
        };
        // Optional preview metadata can finish loading between an uncertain
        // response and a retry. Keep the original payload for that same intent.
        const key = JSON.stringify([roomId, body, draft.tag, draft.title.trim()]);
        const identity = identities.get(key) ?? { id: deps.newId(), delivered: false, link };
        identities.set(key, identity);
        await deps.save({ ...draft, tag: draft.tag });
        if (!identity.delivered) {
          try { await deps.send(roomId, body, identity.id, identity.link); }
          catch (cause) { throw new Error(`링크는 저장됐어요. ${cause instanceof Error ? cause.message : '전송 상태를 확인하지 못했으니 다시 시도해 주세요.'}`); }
          identity.delivered = true;
        }
        return roomId;
      };
      inFlight = work().finally(() => { inFlight = undefined; });
      return inFlight;
    },
  };
}

export function mergeSharedLink(existing: SavedLink, tag: ShareTag, note: string): SavedLink {
  return { ...existing, tags: [tag], note: note.trim() };
}
