import type { SharePhoto } from './sharePhoto.ts';
import { normalizeUrl } from './model.ts';

export type PendingShare = { id: string; url?: string; title?: string; intent?: 'save'; photo?: SharePhoto; error?: 'no-link' | 'no-copied-link' | 'photo-read' };
type Storage = { read(): Promise<string | null>; write(value: string): Promise<void> };

/** Persist before clearing the native share payload, even while signed out. */
export function createShareInbox(storage: Storage) {
  let chain: Promise<unknown> = Promise.resolve();
  function run<T>(work: (items: PendingShare[]) => Promise<T>) {
    const next = chain.then(async () => {
      const raw = await storage.read();
      const items: PendingShare[] = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(items) || items.some(item => !item || typeof item.id !== 'string' ||
        (item.url !== undefined && (typeof item.url !== 'string' || normalizeUrl(item.url) !== item.url)) ||
        (item.title !== undefined && (!item.url || typeof item.title !== 'string' || item.title.length > 120)) ||
        (item.intent !== undefined && item.intent !== 'save') ||
        (item.photo !== undefined && (typeof item.photo.uri !== 'string' || !item.photo.uri.startsWith('file:') || typeof item.photo.mime !== 'string')) ||
        (!item.url && !item.photo && item.error !== 'no-link' && item.error !== 'no-copied-link' && item.error !== 'photo-read'))) throw new Error('공유 대기 정보를 읽을 수 없어요.');
      return work(items);
    });
    chain = next.catch(() => undefined);
    return next;
  }
  return {
    peek: () => run(async items => items[0]),
    add: (item: PendingShare) => run(async items => {
      if (!items.some(existing => existing.id === item.id)) await storage.write(JSON.stringify([...items, item]));
    }),
    acknowledge: (id: string) => run(async items => { await storage.write(JSON.stringify(items.filter(item => item.id !== id))); }),
  };
}
