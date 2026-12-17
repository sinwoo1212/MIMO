import test from 'node:test';
import assert from 'node:assert/strict';
import { readCurrentPosition } from '../src/data/currentLocation.ts';

const fix = (overrides = {}) => ({ coords: { latitude: 35.1796, longitude: 129.0756, accuracy: 20 }, timestamp: Date.now(), ...overrides });
function adapter({ cached = null, subscribe } = {}) {
  let removed = 0;
  let options;
  const api = {
    Accuracy: { Balanced: 3, High: 4 },
    async getLastKnownPositionAsync() { return cached; },
    async watchPositionAsync(value, callback) {
      options = value;
      subscribe?.(callback);
      return { remove() { removed++; } };
    },
  };
  return { api, removed: () => removed, options: () => options };
}

test('Android requests high-accuracy foreground GPS and stops after first valid fix', async () => {
  const expected = fix();
  const mock = adapter({ subscribe: callback => callback(expected) });
  assert.equal(await readCurrentPosition(mock.api, new AbortController().signal, true, 50), expected);
  await Promise.resolve();
  assert.equal(mock.options().accuracy, 4);
  assert.equal(mock.options().mayShowUserSettingsDialog, false);
  assert.equal(mock.removed(), 1);
});

test('fresh last-known location is a fallback when native updates time out', async () => {
  const cached = fix();
  const mock = adapter({ cached });
  assert.equal(await readCurrentPosition(mock.api, new AbortController().signal, true, 10), cached);
  assert.equal(mock.removed(), 1);
});

test('stale, invalid, or inaccurate cached fixes never fabricate a recommended location', async () => {
  for (const cached of [
    fix({ timestamp: Date.now() - 120000 }),
    fix({ coords: { latitude: 99, longitude: 129, accuracy: 20 } }),
    fix({ coords: { latitude: 35, longitude: 129, accuracy: 3000 } }),
  ]) {
    const mock = adapter({ cached });
    await assert.rejects(readCurrentPosition(mock.api, new AbortController().signal, true, 10), /Location timeout/);
    assert.equal(mock.removed(), 1);
  }
});

test('leaving the screen cancels the location read and removes a late subscription', async () => {
  const controller = new AbortController();
  const mock = adapter();
  const outcome = readCurrentPosition(mock.api, controller.signal, true, 100);
  controller.abort();
  await assert.rejects(outcome, /Location cancelled/);
  await Promise.resolve();
  assert.equal(mock.removed(), 1);
});
