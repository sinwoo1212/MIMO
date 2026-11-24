import test from 'node:test';
import assert from 'node:assert/strict';
import { createFriendService } from '../src/friends/service.ts';

test('empty and invalid searches never call the server', async () => {
  const service = createFriendService({ rpc() { throw Error('unexpected request'); } });
  for (const value of ['', ' ', '%', 'a,b', '한글', 'a'.repeat(33)]) assert.deepEqual(await service.search(value), []);
});

test('search normalizes a one-letter ID and passes cancellation to Supabase', async () => {
  const controller = new AbortController();
  const candidate = { id: 'u2', username: 'mimo_day', nickname: '미모', request_status: 'none' };
  let received;
  const service = createFriendService({ rpc(name, args) {
    received = { name, args };
    return { abortSignal(signal) { assert.equal(signal, controller.signal); return Promise.resolve({ data: [candidate], error: null }); } };
  } });
  assert.deepEqual(await service.search(' M ', controller.signal), [candidate]);
  assert.deepEqual(received, { name: 'search_mimo_users', args: { search_term: 'm' } });
});

test('underscore is passed as a literal prefix, not a wildcard query', async () => {
  const service = createFriendService({ rpc(name, args) {
    assert.equal(args.search_term, 'mimo_'); return Promise.resolve({ data: [], error: null });
  } });
  assert.deepEqual(await service.search('mimo_'), []);
});

test('a missing migration and network errors are errors, not empty results', async () => {
  for (const code of ['PGRST202', '42P01', 'network']) {
    const service = createFriendService({ rpc() { return Promise.resolve({ data: null, error: { code } }); } });
    await assert.rejects(service.search('m'));
  }
});

test('friend request uses only the target; sender identity belongs to the server', async () => {
  const service = createFriendService({ rpc(name, args) {
    assert.equal(name, 'send_mimo_friend_request');
    assert.deepEqual(args, { target_id: 'u2' });
    return Promise.resolve({ error: null });
  } });
  await service.sendRequest('u2');
});

test('failed request and unconfigured client never report success', async () => {
  await assert.rejects(createFriendService(null).sendRequest('u2'));
  await assert.rejects(createFriendService(null).search('m'));
  const service = createFriendService({ rpc() { return Promise.resolve({ error: { code: '42501' } }); } });
  await assert.rejects(service.sendRequest('u2'));
});
