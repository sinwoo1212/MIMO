import test from 'node:test';
import assert from 'node:assert/strict';
import { createSocialStore } from '../src/friends/store.ts';
import { createFriendService } from '../src/friends/service.ts';

function deferred() {
  let resolve, reject;
  const promise = new Promise((a, b) => { resolve = a; reject = b; });
  return { promise, resolve, reject };
}
const empty = () => ({ friends: [], notices: [] });
const profile = id => ({ id, username: id, name: id.toUpperCase(), avatarUrl: null });
const flush = () => new Promise(resolve => setImmediate(resolve));

// A shared fake transport exercises account stores, not SQL authorization.
function transport() {
  let request = null, friend = false;
  const callbacks = new Set();
  let accepts = 0, sends = 0;
  const notify = () => callbacks.forEach(callback => callback());
  return {
    get accepts() { return accepts; }, get sends() { return sends; },
    client(user) {
      return {
        async load() {
          return { friends: friend ? [profile(user === 'a' ? 'b' : 'a')] : [],
            notices: user === 'b' && request ? [{ ...request, sender: profile('a') }] : [] };
        },
        async sendRequest(target) {
          sends++; assert.equal(user, 'a'); assert.equal(target, 'b');
          request ??= { id: 'r1', title: '친구 요청이 왔어요', status: 'pending', createdAt: '2026-11-24T00:00:00Z', acceptedAt: null };
          notify();
        },
        async acceptRequest(id) {
          accepts++; assert.equal(user, 'b'); assert.equal(id, 'r1');
          friend = true; request.status = 'accepted'; request.acceptedAt = '2026-11-24T01:00:00Z'; notify();
        },
        watch(_, callback) { callbacks.add(callback); return () => callbacks.delete(callback); },
      };
    },
  };
}
function fakeTimers() {
  const callbacks = new Set();
  return { callbacks, every(callback, ms) { assert.equal(ms, 15000); callbacks.add(callback); return callback; }, cancel(callback) { callbacks.delete(callback); } };
}

test('request reaches recipient notice; acceptance refreshes both friends and survives new stores', async () => {
  const server = transport();
  const a = createSocialStore('a', server.client('a'), fakeTimers());
  const b = createSocialStore('b', server.client('b'), fakeTimers());
  a.setActive(true); b.setActive(true); await flush();
  await a.sendRequest('b'); await flush();
  assert.equal(b.getSnapshot().notices[0].status, 'pending');
  assert.equal(b.getSnapshot().notices[0].sender.username, 'a');
  assert.deepEqual(a.getSnapshot().friends, []);
  await b.acceptRequest('r1'); await flush();
  assert.deepEqual(a.getSnapshot().friends.map(p => p.id), ['b']);
  assert.deepEqual(b.getSnapshot().friends.map(p => p.id), ['a']);
  assert.equal(b.getSnapshot().notices[0].status, 'accepted');
  a.dispose(); b.dispose();
  const restored = createSocialStore('b', server.client('b'), fakeTimers());
  await restored.refresh();
  assert.equal(restored.getSnapshot().friends[0].id, 'a');
  assert.equal(restored.getSnapshot().notices[0].status, 'accepted'); restored.dispose();
});

test('duplicate accept taps share one server mutation; failure never creates friendship', async () => {
  const pending = deferred(); let calls = 0;
  const store = createSocialStore('b', { async load() { return empty(); }, async acceptRequest() { calls++; await pending.promise; } });
  const first = store.acceptRequest('r1'); const second = store.acceptRequest('r1');
  assert.equal(first, second); assert.equal(calls, 1);
  pending.reject(new Error('offline'));
  await assert.rejects(first, /offline/);
  assert.deepEqual(store.getSnapshot().friends, []);
  assert.deepEqual(store.getSnapshot().notices, []); store.dispose();
});

test('failed acceptance leaves an existing pending request retryable', async () => {
  const notice = { id: 'r1', sender: profile('a'), title: 'request', status: 'pending', acceptedAt: null, createdAt: '2026-11-24T00:00:00Z' };
  let fail = true;
  const store = createSocialStore('b', {
    async load() { return { friends: fail ? [] : [profile('a')], notices: [{ ...notice, status: fail ? 'pending' : 'accepted' }] }; },
    async acceptRequest() { if (fail) throw Error('offline'); },
  });
  await store.refresh(); await assert.rejects(store.acceptRequest('r1'));
  assert.equal(store.getSnapshot().notices[0].status, 'pending');
  fail = false; await store.acceptRequest('r1');
  assert.equal(store.getSnapshot().notices[0].status, 'accepted');
  assert.equal(store.getSnapshot().friends.length, 1); store.dispose();
});

test('out-of-order snapshots cannot overwrite newer friends or acceptance', async () => {
  const old = deferred(); let loads = 0;
  const store = createSocialStore('b', {
    load() { return ++loads === 1 ? old.promise : Promise.resolve({ friends: [profile('a')], notices: [] }); },
    async acceptRequest() {},
  });
  const stale = store.refresh(); await store.acceptRequest('r1');
  old.resolve(empty()); await stale;
  assert.equal(store.getSnapshot().friends[0].id, 'a'); store.dispose();
});

test('logout clears data and cancels requests, timers and subscriptions; late response is ignored', async () => {
  const old = deferred(), accept = deferred(), timers = fakeTimers();
  let unsubscribed = 0, searchSignal, mutationSignal;
  const store = createSocialStore('a', {
    load(signal) { searchSignal = signal; return old.promise; },
    acceptRequest(_, signal) { mutationSignal = signal; return accept.promise; },
    watch() { return () => { unsubscribed++; }; },
  }, timers);
  store.setActive(true); const mutation = store.acceptRequest('r1');
  assert.equal(timers.callbacks.size, 1); store.dispose();
  assert.equal(timers.callbacks.size, 0); assert.equal(unsubscribed, 1);
  assert.equal(searchSignal.aborted, true); assert.equal(mutationSignal.aborted, true);
  old.resolve({ friends: [profile('b')], notices: [] }); accept.resolve();
  await mutation; await flush();
  assert.deepEqual(store.getSnapshot().friends, []);
  const next = createSocialStore('c', { async load() { return empty(); } });
  assert.deepEqual(next.getSnapshot().friends, []); assert.deepEqual(next.getSnapshot().notices, []); next.dispose();
});

test('foreground resumes polling and refresh even when Realtime is unavailable', async () => {
  const timers = fakeTimers(); let loads = 0;
  const store = createSocialStore('a', { async load() { loads++; return empty(); }, watch() { throw Error('publication unavailable'); } }, timers);
  store.setActive(true); await flush(); assert.equal(loads, 1);
  timers.callbacks.forEach(callback => callback()); await flush(); assert.equal(loads, 2);
  store.setActive(false); assert.equal(timers.callbacks.size, 0);
  store.setActive(true); await flush(); assert.equal(loads, 3); store.dispose();
});

test('effect cleanup/restart does not reuse a disposed mutation or stop future refreshes', async () => {
  const stale = deferred(); let accepts = 0;
  const store = createSocialStore('b', { async load() { return empty(); }, async acceptRequest() { if (++accepts === 1) await stale.promise; } });
  const pending = store.acceptRequest('r1'); store.dispose(); store.resume();
  await store.acceptRequest('r1'); stale.resolve(); await pending;
  assert.equal(accepts, 2); assert.equal(store.getSnapshot().ready, true); store.dispose();
});

test('accept RPC derives recipient from auth and passes only request ID', async () => {
  const service = createFriendService({ rpc(name, args) {
    assert.equal(name, 'accept_mimo_friend_request'); assert.deepEqual(args, { request_id: 'r1' });
    return Promise.resolve({ error: null });
  } });
  await service.acceptRequest('r1');
  await assert.rejects(createFriendService(null).acceptRequest('r1'));
});

test('missing social-state RPC is an error, never a successful empty account', async () => {
  const service = createFriendService({ rpc() { return Promise.resolve({ data: null, error: { code: 'PGRST202' } }); } });
  await assert.rejects(service.load());
});

test('search preserves server relationship states including accepted friendship', async () => {
  for (const request_status of ['none', 'sent', 'received', 'friend']) {
    const service = createFriendService({ rpc() { return Promise.resolve({ data: [{ id: 'b', username: 'b', nickname: 'B', request_status }], error: null }); } });
    assert.equal((await service.search('b'))[0].request_status, request_status);
  }
});
