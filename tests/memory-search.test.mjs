import assert from 'node:assert/strict';
import test from 'node:test';
import { readMessageHistory } from '../src/chat/sync.ts';
import { memoryFromShare, searchMemories, sharedMemories } from '../src/data/memorySearch.ts';

const roomId = 'direct';
const userId = 'me';
const friendId = 'friend';
const createdAt = '2026-11-21T00:00:00.000Z';
const cafeUrl = 'https://map.naver.com/p/cafe';
const videoUrl = 'https://youtu.be/test';
const message = (seq, sender_id, body) => ({ seq, sender_id, body, room_id: roomId, client_id: '' + seq, created_at: createdAt });

test('friend searches use confirmed messages and enrich links with saved previews', () => {
  const cafe = {
    id: 'cafe', url: cafeUrl, title: '성수 카페', source: '네이버지도', createdAt: '2026-11-20T00:00:00.000Z',
    note: '개인 메모', thumbnailUrl: 'https://example.pstatic.net/cafe.jpg',
  };
  const shares = sharedMemories([
    message(4, userId, '디저트 후보\n' + cafeUrl),
    message(3, friendId, '강릉 여행 ' + videoUrl),
    message(2, friendId, '링크 없이 남긴 메모'),
    message(1, 'other', 'https://example.com/unrelated'),
  ], [cafe, { ...cafe, id: 'unshared', url: 'https://example.com/unshared' }], userId, friendId);

  assert.deepEqual(shares.map(memory => [memory.url, memory.direction]), [[cafeUrl, 'sent'], [videoUrl, 'received']]);
  assert.equal(shares[0].createdAt, createdAt);
  assert.equal(shares[0].thumbnailUrl, cafe.thumbnailUrl);
  assert.equal(shares[1].title, '강릉 여행');
  assert.deepEqual(searchMemories(shares, '카페   디저트'), [shares[0]]);
  assert.deepEqual(searchMemories(shares, '개인 메모'), []);
  assert.deepEqual(searchMemories([cafe], '개인 메모'), [cafe]);
});

test('links in older chat history and multiple URLs in a message remain searchable', async () => {
  const recent = Array.from({ length: 50 }, (_, index) => message(51 - index, userId, '텍스트'));
  const oldest = message(1, friendId, '  여행 ' + cafeUrl + ', ' + videoUrl + '  ');
  const cursors = [];
  const history = await readMessageHistory(async cursor => {
    cursors.push(cursor.before);
    return cursor.before ? [oldest] : recent;
  }, new AbortController().signal);

  assert.deepEqual(cursors, [undefined, 2]);
  const matches = searchMemories(sharedMemories(history, [], userId, friendId), '여행');
  assert.deepEqual(matches.map(memory => memory.url), [cafeUrl, videoUrl]);
});

test('received memories and repeated chat shares resolve to the original searchable record', () => {
  const id = 'shared-memory-id';
  const payload = { url: cafeUrl, title: '성수 카페', note: '같이 가자!', tags: ['가고 싶어'] };
  const row = { id, room_id: roomId, sender_id: friendId, first_message_seq: 1, created_at: createdAt, link_data: payload };
  const memory = memoryFromShare(row, userId);
  const share = (seq, link_share) => ({ ...message(seq, friendId, cafeUrl), shared_memory_id: id, link_share });
  const result = sharedMemories([share(2, { ...payload, title: '다시 보낸 카드' }), share(1, payload)], [], userId, friendId);
  assert.deepEqual(result, [memory]);
  assert.equal(memory.direction, 'received');
  assert.equal(memory.sharedMemoryId, id);
  assert.deepEqual(searchMemories([memory], '성수 가고 같이'), [memory]);
  assert.equal(memoryFromShare(row, friendId).direction, 'sent');
});
