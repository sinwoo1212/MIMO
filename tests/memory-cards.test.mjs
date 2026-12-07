import assert from 'node:assert/strict';
import test from 'node:test';
import { entryFromEvidence, entryFromMessage, groupMemoryCards, memoryCardPreview } from '../src/data/memoryCards.ts';
import { memoryCardRoute } from '../src/memory/memoryCardRoute.ts';

const date = '2026-12-01T12:00:00Z';
const link = { url: 'https://example.com/place', title: 'Cafe', note: 'shared memo', tags: [] };
const message = { seq: 12, room_id: 'room', sender_id: 'peer', created_at: date, link_share: link };
const photo = { path: 'owner/client.jpg', title: 'Cafe', note: 'photo memo', tags: ['가고 싶어'] };
const evidence = { kind: 'message', id: '12', room_id: 'room', created_at: date, title: 'AI text', snippet: 'private chat body' };

test('the same URL groups local, sent and received memories while keeping independent original records', () => {
  const saved = { ...link, url: 'https://EXAMPLE.com:443/place', id: 'local', source: 'example', createdAt: date,
    note: 'personal memo', tags: ['가고 싶어'] };
  const local = { memory: saved, target: { kind: 'local', id: saved.id } };
  const received = entryFromMessage(message, 'viewer');
  const sent = entryFromMessage({ ...message, seq: 13, room_id: 'group', sender_id: 'viewer',
    link_share: { ...link, thumbnailUrl: 'https://ldb-phinf.pstatic.net/cover.jpg' } }, 'viewer');
  const different = entryFromMessage({ ...message, seq: 14, link_share: { ...link, url: link.url + '?branch=other' } }, 'viewer');
  const groups = groupMemoryCards([local, received, sent, different]);
  assert.equal(groups.length, 2);
  assert.deepEqual(groups[0].entries.map(entry => entry.memory.note), ['personal memo', 'shared memo', 'shared memo']);
  assert.deepEqual(groups[0].entries.map(entry => entry.target), [local.target, received.target, sent.target]);
  assert.equal(memoryCardPreview(groups[0]).thumbnail, 'https://ldb-phinf.pstatic.net/cover.jpg');
  assert.equal(groups[1].primary.memory.title, saved.title);
});

test('photos group by attachment path and always target a specific authorized message record', () => {
  const first = entryFromMessage({ ...message, link_share: null, photo_share: photo }, 'viewer');
  const second = entryFromMessage({ ...message, seq: 13, link_share: null, photo_share: photo }, 'viewer');
  const distinct = entryFromMessage({ ...message, seq: 14, link_share: null,
    photo_share: { ...photo, path: 'owner/other.jpg' } }, 'viewer');
  const groups = groupMemoryCards([first, second, distinct]);
  assert.equal(groups.length, 2);
  assert.equal(groups[0].entries.length, 2);
  assert.deepEqual(memoryCardPreview(groups[0]), { photoPath: photo.path });
  assert.deepEqual(first.target, { kind: 'attachment', roomId: 'room', seq: 12 });
  assert.deepEqual(memoryCardRoute(first.target), { pathname: '/memory', params: { chatRoomId: 'room', messageSeq: '12' } });
  assert.equal(first.memory.note, photo.note);
  assert.deepEqual(first.memory.tags, photo.tags);
});

test('AI evidence needs an authorized backing record and never supplies display text', () => {
  const sources = { shared: new Map(), saved: new Map(), schedules: new Map(), local: new Map(),
    messages: new Map([[12, message]]) };
  const matched = entryFromEvidence(evidence, sources, 'viewer');
  assert.equal(matched.memory.title, link.title);
  assert.equal(matched.memory.note, link.note);
  assert.equal(entryFromEvidence({ ...evidence, room_id: 'restricted' }, sources, 'viewer'), undefined);
  assert.equal(entryFromEvidence({ ...evidence, id: '99', source_url: link.url }, sources, 'viewer'), undefined);
  assert.equal(entryFromEvidence({ ...evidence, kind: 'saved', source_url: link.url }, sources, 'viewer'), undefined);
  sources.messages.set(12, { ...message, link_share: null });
  assert.equal(entryFromEvidence(evidence, sources, 'viewer'), undefined);
  sources.messages.set(12, { ...message, link_share: null, photo_share: photo });
  assert.equal(entryFromEvidence(evidence, sources, 'viewer').memory.photoPath, photo.path);
});

test('a contextual wish may point to a real preceding shared link in the same room', () => {
  const sources = { shared: new Map(), saved: new Map(), schedules: new Map(), local: new Map(),
    messages: new Map(), preceding: new Map([[12, { ...message, seq: 11 }]]) };
  const match = { ...evidence, event: 'wish', source_url: link.url };
  assert.equal(entryFromEvidence(match, sources, 'viewer').target.seq, 11);
  assert.equal(entryFromEvidence({ ...match, room_id: 'another-room' }, sources, 'viewer'), undefined);
  assert.equal(entryFromEvidence({ ...match, source_url: link.url + '?different' }, sources, 'viewer'), undefined);
});
