import type { Storage } from './repository';
export const storage: Storage = {
  async read() { return localStorage.getItem('mimo-v1'); },
  async write(raw) { localStorage.setItem('mimo-v1', raw); },
};
