import test from 'node:test';
import assert from 'node:assert/strict';
import { chatLinkHistory, readChatLinkPage } from '../src/chat/linkHistory.ts';
import { createChatService } from '../src/chat/service.ts';

const message = (seq, changes = {}) => ({
  seq, room_id: 'room-a', sender_id: 'me', client_id: `event-${seq}`,
  body: '같이 가자 https://example.com/cafe', created_at: `2026-11-29T01:${String(seq).padStart(2, '0')}:00Z`,
  ...changes,
});
const link = { url: 'https://example.com/cafe', title: '카페', note: '가자', tags: ['가고 싶어'] };

test('both directions, repeated URL events and plain pasted URLs are retained newest first', () => {
  const rows = [message(1, { link_share: link, shared_memory_id: 'same-memory' }),
    message(3, { link_share: { ...link, note: '다시 가자' }, shared_memory_id: 'same-memory' }),
    message(2, { sender_id: 'friend' })];
  const memories = chatLinkHistory(rows, 'room-a', 'me', []);
  assert.deepEqual(memories.map(row => row.id), ['3:0', '2:0', '1:0']);
  assert.deepEqual(memories.map(row => row.direction), ['sent', 'received', 'sent']);
  assert.equal(memories[0].note, '다시 가자');
  assert.equal(memories[0].createdAt, rows[1].created_at);
  assert.equal(memories[2].createdAt, rows[0].created_at);
  assert.equal(memories[0].sharedMemoryId, undefined);
});

test('overlapping message pages dedupe by message seq, never by URL or shared-memory ID', () => {
  const first = message(1, { link_share: link, shared_memory_id: 'memory' });
  const second = message(2, { link_share: link, shared_memory_id: 'memory' });
  assert.equal(chatLinkHistory([first, second, first, second], 'room-a', 'me', []).length, 2);
});

test('room boundaries, schedule attachments, non-web protocols and empty messages are excluded', () => {
  const rows = [message(1, { room_id: 'room-b' }), message(2, { schedule_id: 'schedule' }),
    message(3, { body: 'javascript:alert(1) file:///private' }), message(4, { body: '' })];
  assert.deepEqual(chatLinkHistory(rows, 'room-a', 'me', []), []);
});

test('multiple links in one text message use existing URL parser and saved preview fallback', () => {
  const rows = [message(1, { body: 'https://example.com/a https://example.com/b https://example.com/a' })];
  const saved = [{ id: 'local', url: 'https://example.com/a', title: '저장된 제목', source: 'example.com',
    createdAt: '2020-01-01T00:00:00Z', thumbnailUrl: 'https://example.com/image.jpg' }];
  const memories = chatLinkHistory(rows, 'room-a', 'me', saved);
  assert.equal(memories.length, 2);
  assert.equal(memories[0].title, '저장된 제목');
  assert.equal(memories[0].thumbnailUrl, saved[0].thumbnailUrl);
  assert.equal(memories[0].createdAt, rows[0].created_at);
});

test('bounded RPC pagination keeps scanning possible after a page with zero links', async () => {
  const calls = [];
  const signal = new AbortController().signal;
  const service = createChatService({ rpc(name, args) {
    calls.push([name, args]);
    return { abortSignal(actual) {
      assert.equal(actual, signal);
      return Promise.resolve({ data: args.before_seq === null
        ? Array.from({ length: 50 }, (_, i) => message(100 - i, { body: '일반 대화' })) : [message(50)], error: null });
    } };
  } });
  const fetch = (cursor, abort) => service.messages('room-a', cursor, abort);
  const first = await readChatLinkPage(fetch, undefined, signal);
  assert.equal(first.hasMore, true);
  assert.equal(first.before, 51);
  assert.deepEqual(chatLinkHistory(first.messages, 'room-a', 'me', []), []);
  const second = await readChatLinkPage(fetch, first.before, signal);
  assert.equal(second.hasMore, false);
  assert.equal(chatLinkHistory(second.messages, 'room-a', 'me', []).length, 1);
  assert.deepEqual(calls.map(([, args]) => args), [
    { chat_id: 'room-a', before_seq: null, after_seq: null },
    { chat_id: 'room-a', before_seq: 51, after_seq: null },
  ]);
});

test('permission failures, cancellation and invalid cursors are errors rather than empty history', async () => {
  const signal = new AbortController().signal;
  const service = createChatService({ rpc() { return { abortSignal() { return Promise.resolve({ data: null, error: { code: '42501' } }); } }; } });
  await assert.rejects(readChatLinkPage((cursor, abort) => service.messages('forbidden', cursor, abort), undefined, signal));
  await assert.rejects(readChatLinkPage(async () => [message(50)], 50, signal), /Invalid message cursor/);
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(readChatLinkPage(async () => [], undefined, controller.signal), /Aborted/);
  assert.deepEqual(await readChatLinkPage(async () => [], undefined, signal), { messages: [], before: undefined, hasMore: false });
});
