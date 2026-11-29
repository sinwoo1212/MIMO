import SQLiteStorage from 'expo-sqlite/kv-store';
import type { Storage } from './repository';

export function storageForKey(key: string): Storage {
  return {
    async read() { return SQLiteStorage.getItem(key); },
    async write(raw) { await SQLiteStorage.setItem(key, raw); },
  };
}

export const storage = storageForKey('mimo-v1');
