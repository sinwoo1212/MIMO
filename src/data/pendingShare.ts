import { normalizeUrl } from './model.ts';

export type PendingShare = { id: string; url?: string; error?: 'no-link' | 'no-copied-link' };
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
        (!item.url && item.error !== 'no-link' && item.error !== 'no-copied-link'))) throw new Error('공유 대기 정보를 읽을 수 없어요.');
      return work(items);
    });
    chain = next.catch(() => undefined);
    return next;
  }
  return {
    peek: () => run(async items => items[0]),
    add: (item: PendingShare) => run(async items => { await storage.write(JSON.stringify([...items, item])); }),
    acknowledge: (id: string) => run(async items => { await storage.write(JSON.stringify(items.filter(item => item.id !== id))); }),
  };
}
