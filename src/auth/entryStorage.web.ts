export const entryStorage = {
  async read() { return localStorage.getItem('mimo-entry-v1'); },
  async write() { localStorage.setItem('mimo-entry-v1', JSON.stringify({ completed: true })); },
};
