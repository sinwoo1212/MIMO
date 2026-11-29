import type { Storage } from './repository';
export function storageForKey(key: string): Storage {
  return {
    async read() { return localStorage.getItem(key); },
    async write(raw) { localStorage.setItem(key, raw); },
  };
}

export const storage = storageForKey('mimo-v1');
