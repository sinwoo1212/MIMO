import assert from 'node:assert/strict';
import test from 'node:test';
import { shareContentKey, matchingShareEvents, firstSharePerRoom } from '../src/memory/shareHistoryModel.ts';
import { createChatService } from '../src/chat/service.ts';

const link = { url: 'https://example.com/place', title: 'Cafe', tags: [] };
const row = (seq, room_id, sender_id = 'me', link_share = link) =>
  ({ seq, room_id, sender_id, link_share, created_at: '2026-12-17T00:00:00Z' });

test('history includes received, sent and group events in recent-first order without merging different places by title', () => {
  const key = shareContentKey({ id: '1', url: 'https://EXAMPLE.com:443/place' });
  const rows = [row(1, 'direct', 'friend'), row(2, 'group'), row(3, 'direct'),
    row(4, 'other', 'me', { ...link, url: link.url + '?branch=2' })];
  const result = matchingShareEvents(rows, key);
  assert.deepEqual(result.map(item => item.seq), [3, 2, 1]);
  assert.deepEqual(firstSharePerRoom(result).map(item => item.seq), [3, 2]);
});

test('photos and screenshots match only the exact attachment path', () => {
  const photo = { ...row(1, 'direct'), link_share: null, photo_share: { path: 'owner/p.jpg' } };
  const screenshot = row(2, 'group', 'friend', { ...link, screenshot: { path: 'owner/p.jpg' } });
  assert.deepEqual(matchingShareEvents([photo, screenshot], 'photo:owner/p.jpg'), [photo]);
  assert.deepEqual(matchingShareEvents([photo, screenshot], 'screenshot:owner/p.jpg'), [screenshot]);
  assert.equal(shareContentKey({ id: 'broken', url: 'not a URL' }), undefined);
});

test('share history reads existing message table with content filter, abort signal and cursor pagination', async () => {
  const calls = [];
  const signal = new AbortController().signal;
  const pages = [[row(1, 'direct', 'friend'), row(2, 'group')], [row(3, 'direct')], []];
  const client = { from(table) {
    calls.push(['from', table]);
    const query = {};
    for (const method of ['select', 'is', 'gt', 'order', 'limit', 'eq']) {
      query[method] = (...args) => { calls.push([method, ...args]); return query; };
    }
    query.abortSignal = value => { assert.equal(value, signal); return Promise.resolve({ data: pages.shift(), error: null }); };
    return query;
  } };
  const found = await createChatService(client).memoryShareHistory('url:' + link.url, signal);
  assert.deepEqual(found.map(item => item.seq), [1, 2, 3]);
  assert.deepEqual(calls.filter(([method]) => method === 'gt'), [['gt', 'seq', 0], ['gt', 'seq', 2], ['gt', 'seq', 3]]);
  assert.deepEqual(calls.filter(([method]) => method === 'eq'), Array(3).fill(['eq', 'link_share->>url', link.url]));
  assert.ok(calls.some(call => call[0] === 'is' && call[1] === 'schedule_id' && call[2] === null));
});
