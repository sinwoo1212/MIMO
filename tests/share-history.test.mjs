import test from 'node:test';
import assert from 'node:assert/strict';
import { matchingShareEvents, shareContentKey, validShareDay } from '../src/memory/shareHistoryModel.ts';
import { createShareHistoryService } from '../src/memory/shareHistoryService.ts';

const link = { url: 'https://example.com/cafe', title: '카페', tags: ['가고 싶어'], note: '' };
const event = (seq, room = 'A', created_at = '2026-12-01T09:00:00Z') => ({
  seq, room_id: room, sender_id: 'me', created_at, link_share: link,
});

test('content identity uses complete URL or immutable image path, never title, recipient or registry ID', () => {
  assert.equal(shareContentKey({ id: 'local', ...link }), shareContentKey({ id: 'registry', ...link }));
  assert.notEqual(shareContentKey({ id: 'one', ...link }), shareContentKey({ id: 'two', ...link, url: link.url + '?item=2' }));
  assert.notEqual(shareContentKey({ id: 'one', photoPath: 'owner/one' }), shareContentKey({ id: 'two', photoPath: 'owner/two' }));
  assert.equal(shareContentKey({ id: 'x', url: 'invalid' }), undefined);
  assert.equal(shareContentKey({ id: 'shot', ...link, screenshot: { path: 'owner/shot.png' } }), 'screenshot:owner/shot.png');
});

test('server timestamp determines latest; equal timestamps use descending event ID, retaining repeated sends', () => {
  const rows = [event(1), event(2, 'B'), event(3, 'C', '2026-12-03T09:00:00Z'), event(4)];
  const result = matchingShareEvents(rows, 'url:' + link.url, 'me');
  assert.deepEqual(result.map(row => row.seq), [3, 4, 2, 1]);
  assert.equal(result.filter(row => row.room_id === 'A').length, 2);
  assert.deepEqual(rows.map(row => row.seq), [1, 2, 3, 4]);
});

test('zero, one and many events; another author or same title at another URL are excluded', () => {
  const key = 'url:' + link.url;
  assert.deepEqual(matchingShareEvents([], key, 'me'), []);
  assert.equal(matchingShareEvents([event(1)], key, 'me').length, 1);
  const many = Array.from({ length: 1200 }, (_, index) => event(index + 1));
  assert.equal(matchingShareEvents(many, key, 'me')[0].seq, 1200);
  assert.equal(matchingShareEvents([{ ...event(1), sender_id: 'other' }, { ...event(2), link_share: { ...link, url: 'https://elsewhere.com/' } }], key, 'me').length, 0);
});

test('calendar days preserve date-only values and reject impossible dates', () => {
  for (const day of ['2028-02-29', '2026-12-10', '1900-01-01']) assert.equal(validShareDay(day), true);
  for (const day of ['2026-02-29', '2026-13-01', '2026-12-32', '2026-00-01', '2026-12-10T00:00:00Z', 'invalid']) assert.equal(validShareDay(day), false);
});

function clientFixture(pages, fail = false) {
  let page = 0;
  const calls = [];
  return { calls, from(table) {
    calls.push(['from', table]);
    const builder = {};
    for (const method of ['select', 'eq', 'is', 'gt', 'order', 'limit', 'in']) builder[method] = (...args) => { calls.push([method, ...args]); return builder; };
    builder.abortSignal = async signal => { assert.ok(signal); return { data: pages[page++] ?? [], error: fail ? { code: '500' } : null }; };
    return builder;
  } };
}

test('history paginates to completion with sender/content filters and abort signal', async () => {
  const client = clientFixture([[event(1)], [event(2)], []]);
  const rows = await createShareHistoryService(client).events('me', 'url:' + link.url, new AbortController().signal);
  assert.deepEqual(rows.map(row => row.seq), [2, 1]);
  assert.ok(client.calls.some(call => call[0] === 'eq' && call[1] === 'sender_id' && call[2] === 'me'));
  assert.ok(client.calls.some(call => call[0] === 'eq' && call[1] === 'link_share->>url' && call[2] === link.url));
  assert.deepEqual(client.calls.filter(call => call[0] === 'gt').map(call => call[2]), [0, 1, 2]);
});

test('history and date query failures surface instead of fabricating an empty history', async () => {
  const service = createShareHistoryService(clientFixture([], true));
  await assert.rejects(service.events('me', 'url:' + link.url, new AbortController().signal), /공유 기록/);
  await assert.rejects(service.dates('me', [1], new AbortController().signal), /개별 날짜/);
  await assert.rejects(createShareHistoryService(null).events('me', 'url:' + link.url, new AbortController().signal), /로그인/);
});

test('date saves carry the event and version; conflict/failure is never reported as success', async () => {
  const calls = [];
  const service = createShareHistoryService({ rpc: async (name, args) => {
    calls.push([name, args]); return { data: { message_seq: args.event_seq, visit_date: args.visit_day, revision: args.expected_revision + 1 } };
  } });
  assert.equal((await service.save(1, '2026-12-15', 0)).visit_date, '2026-12-15');
  assert.equal((await service.save(2, '2026-12-18', 0)).message_seq, 2);
  assert.equal((await service.save(1, null, 1)).visit_date, null);
  assert.deepEqual(calls[2][1], { event_seq: 1, visit_day: null, expected_revision: 1 });
  await assert.rejects(service.save(1, '2026-02-30', 0), /올바른 날짜/);
  await assert.rejects(createShareHistoryService({ rpc: async () => ({ error: { code: 'M0001' } }) }).save(1, null, 0), /다른 화면/);
  await assert.rejects(createShareHistoryService({ rpc: async () => ({ error: { code: '500' } }) }).save(1, null, 0), /저장하지 못/);
});
