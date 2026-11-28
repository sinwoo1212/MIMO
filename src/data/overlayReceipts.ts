import { isShareTag, type ShareTag } from './linkTags.ts';
import { normalizeUrl } from './model.ts';

export type OverlayReceipt = { id: string; friendId: string; url: string; title: string; note: string; tag: ShareTag };
export function parseOverlayReceipts(raw: string): OverlayReceipt[] {
  const rows: unknown = JSON.parse(raw);
  if (!Array.isArray(rows)) throw new Error('공유 완료 정보를 읽을 수 없어요.');
  return rows.map(row => {
    if (!row || typeof row !== 'object' || typeof row.id !== 'string' || !row.id ||
      typeof row.friendId !== 'string' || typeof row.url !== 'string' || typeof row.title !== 'string' ||
      typeof row.note !== 'string' || row.note.length > 100 || !isShareTag(row.tag)) throw new Error('공유 완료 정보를 읽을 수 없어요.');
    return { ...row, url: normalizeUrl(row.url) };
  });
}
