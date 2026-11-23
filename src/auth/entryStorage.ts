import SQLiteStorage from 'expo-sqlite/kv-store';
export const entryStorage = {
  read: () => SQLiteStorage.getItem('mimo-entry-v1'),
  write: () => SQLiteStorage.setItem('mimo-entry-v1', JSON.stringify({ completed: true })),
};
