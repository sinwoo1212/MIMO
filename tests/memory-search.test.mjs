import assert from 'node:assert/strict';
import test from 'node:test';
import { readMessageHistory } from '../src/chat/sync.ts';
import { searchMemories, sharedMemories } from '../src/data/memorySearch.ts';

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
