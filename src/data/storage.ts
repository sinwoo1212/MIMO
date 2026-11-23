import SQLiteStorage from 'expo-sqlite/kv-store';
import type { Storage } from './repository';

export const storage: Storage = {
  async read() { return SQLiteStorage.getItem('mimo-v1'); },
  async write(raw) { await SQLiteStorage.setItem('mimo-v1', raw); },
};
