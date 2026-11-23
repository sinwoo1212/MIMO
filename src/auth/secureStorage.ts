type SecureStore = { get(key: string): Promise<string | null>; set(key: string, value: string): Promise<void>; remove(key: string): Promise<void> };
type Manifest = { generation: string; count: number };
function parseManifest(raw: string | null): Manifest | null {
  if (!raw) return null;
  const m = JSON.parse(raw) as Manifest;
  if (!/^[a-z0-9_-]+$/i.test(m.generation) || !Number.isInteger(m.count) || m.count < 1 || m.count > 1000) throw new Error('인증 저장 정보를 읽을 수 없어요.');
  return m;
}
/** Small encrypted chunks avoid platform SecureStore value limits. The manifest
 * is replaced only after every new chunk is durable, preserving the old session
 * if a write fails. No passwords are persisted. */
export function createSecureSessionStorage(store: SecureStore) {
  let pending: Promise<unknown> = Promise.resolve();
  const chunkKey = (key: string, m: Manifest, i: number) => `${key}.${m.generation}.${i}`;
  function serial<T>(operation: () => Promise<T>): Promise<T> {
    const result = pending.then(operation);
    pending = result.catch(() => undefined);
    return result;
  }
  async function removeChunks(key: string, manifest: Manifest | null) {
    if (manifest) await Promise.all(Array.from({ length: manifest.count }, (_, i) => store.remove(chunkKey(key, manifest, i)).catch(() => undefined)));
  }
  return {
    getItem(key: string) { return serial(async () => {
      const manifest = parseManifest(await store.get(key));
      if (!manifest) return null;
      const chunks = await Promise.all(Array.from({ length: manifest.count }, (_, i) => store.get(chunkKey(key, manifest, i))));
      if (chunks.some(chunk => chunk === null)) throw new Error('인증 저장 정보를 읽을 수 없어요. 다시 로그인해주세요.');
      return chunks.join('');
    }); },
    setItem(key: string, value: string) { return serial(async () => {
      const previous = parseManifest(await store.get(key));
      const chunks = value.match(/[\s\S]{1,500}/g) || [''];
      const manifest = { generation: `${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}`, count: chunks.length };
      try {
        for (let i = 0; i < chunks.length; i++) await store.set(chunkKey(key, manifest, i), chunks[i]!);
        await store.set(key, JSON.stringify(manifest));
      } catch (error) { await removeChunks(key, manifest); throw error; }
      await removeChunks(key, previous);
    }); },
    removeItem(key: string) { return serial(async () => {
      const previous = parseManifest(await store.get(key));
      await store.remove(key);
      await removeChunks(key, previous);
    }); },
  };
}
