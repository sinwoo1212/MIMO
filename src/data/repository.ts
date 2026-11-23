import { emptyData, parseData } from './model.ts';
import type { AppData } from './model.ts';

export type Storage = { read(): Promise<string | null>; write(raw: string): Promise<void> };

/** Serializes writes and publishes a change only after durable storage succeeds. */
export function createRepository(storage: Storage) {
  let current = emptyData();
  let ready = false;
  let pending: Promise<unknown> = Promise.resolve();
  return {
    async load() {
      const next = parseData(await storage.read());
      current = next;
      ready = true;
      return next;
    },
    update(change: (data: AppData) => AppData): Promise<AppData> {
      const operation = pending.then(async () => {
        if (!ready) throw new Error('데이터를 불러온 후 다시 시도해주세요.');
        const next = change(current);
        await storage.write(JSON.stringify(next));
        current = next;
        return next;
      });
      pending = operation.catch(() => undefined);
      return operation;
    },
  };
}
