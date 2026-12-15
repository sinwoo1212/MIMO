import { isShareTag, type ShareTag } from './linkTags.ts';
import { previewThumbnail, type LinkMetadata } from './linkMetadata.ts';
import { normalizeUrl } from './model.ts';
import type { ShareTarget } from './linkShare.ts';

export type OverlayReceipt = ShareTarget & { id: string; url: string; title: string; note: string; tag: ShareTag; metadata?: LinkMetadata };
export function parseOverlayReceipts(raw: string): OverlayReceipt[] {
  const rows: unknown = JSON.parse(raw);
  if (!Array.isArray(rows)) throw new Error('공유 완료 정보를 읽을 수 없어요.');
  return rows.map(row => {
    if (!row || typeof row !== 'object' || typeof row.id !== 'string' || !row.id ||
      typeof row.url !== 'string' || typeof row.title !== 'string' ||
      typeof row.note !== 'string' || row.note.length > 100 || !isShareTag(row.tag)) throw new Error('공유 완료 정보를 읽을 수 없어요.');
    const { id, friendId, roomId, url, title, note, tag } = row;
    const target: ShareTarget | undefined = typeof roomId === 'string' && roomId && friendId === undefined
      ? { roomId } : typeof friendId === 'string' && friendId && roomId === undefined ? { friendId } : undefined;
    if (!target) throw new Error('공유 완료 정보를 읽을 수 없어요.');
    const thumbnailUrl = previewThumbnail(row.thumbnailUrl);
    return { ...target, id, url: normalizeUrl(url), title, note, tag, ...(thumbnailUrl ? { metadata: { thumbnailUrl } } : {}) };
  });
}
