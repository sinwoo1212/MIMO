import test from 'node:test';
import assert from 'node:assert/strict';
import { createLinkSender, mergeSharedLink, recipientLabel, shareBody } from '../src/data/linkShare.ts';
import { classifySharedContent } from '../src/data/sharedLink.ts';
import { createShareInbox } from '../src/data/pendingShare.ts';
import { createLink, emptyData, parseData } from '../src/data/model.ts';
import { searchMemories, sharedMemories } from '../src/data/memorySearch.ts';
import { createChatService } from '../src/chat/service.ts';

const draft = { friendId: 'friend', url: 'https://example.com/', title: '장소', note: ' 같이 가자! ', tag: '가고 싶어' };
function harness(overrides = {}) {
  const sent = [], saved = [];
  let ids = 0;
  const sender = createLinkSender({
    roomFor: async friend => friend === 'friend' ? 'room' : undefined,
    save: async value => { saved.push(value); },
    send: async (...args) => { sent.push(args); },
    newId: () => `identity-${++ids}`,
    ...overrides,
  });
  return { sender, sent, saved };
}
test('recipient buttons use the selected real name; memo and link form one message', () => {
  assert.equal(recipientLabel('지연'), '지연에게 보내기');
  assert.equal(recipientLabel(), '친구를 선택해 주세요');
  assert.equal(shareBody(draft.url, draft.note), '같이 가자!\nhttps://example.com/');
  assert.equal(shareBody(draft.url, '  '), 'https://example.com/');
  assert.throws(() => shareBody(draft.url, '가'.repeat(101)));
});
test('missing or invalid tag, friend and oversized memo never save or send', async () => {
  const h = harness();
  for (const changes of [{ tag: undefined }, { tag: 'invalid' }, { friendId: '' }, { friendId: 'removed' }, { note: '가'.repeat(101) }]) {
    await assert.rejects(h.sender.send({ ...draft, ...changes }));
  }
  assert.equal(h.saved.length, 0); assert.equal(h.sent.length, 0);
});
test('rapid taps coalesce; success cannot send the same message again', async () => {
  const h = harness();
  const first = h.sender.send(draft), second = h.sender.send(draft);
  assert.equal(first, second);
  assert.equal(await first, 'room');
  await h.sender.send(draft);
  assert.equal(h.sent.length, 1);
  assert.deepEqual(h.sent[0], ['room', '같이 가자!\nhttps://example.com/', 'identity-1', { url: draft.url, title: draft.title, note: '같이 가자!', tags: [draft.tag] }]);
  assert.equal(h.saved[0].tag, draft.tag);
});
test('a group link goes to the selected room and has its own retry identity', async () => {
  const h = harness();
  const { friendId, ...content } = draft;
  await h.sender.send({ ...content, roomId: 'group-room' });
  await h.sender.send({ ...content, roomId: 'group-room' });
  await h.sender.send({ ...content, friendId });
  assert.deepEqual(h.sent.map(([room, , id]) => [room, id]), [
    ['group-room', 'identity-1'], ['room', 'identity-2'],
  ]);
});
test('ambiguous server failure retries with the same id even after editing then restoring memo', async () => {
  let fail = true;
  const calls = [];
  const h = harness({ send: async (...args) => { calls.push(args); if (fail) throw Error('connection lost after commit'); } });
  await assert.rejects(h.sender.send(draft));
  fail = false;
  await h.sender.send({ ...draft, note: '다른 메모' });
  await h.sender.send(draft);
  assert.equal(calls[0][2], calls[2][2]);
  assert.notEqual(calls[0][2], calls[1][2]);
});
test('local storage failure blocks chat send; retry can succeed', async () => {
  let fail = true;
  const h = harness({ save: async () => { if (fail) throw Error('disk full'); } });
  await assert.rejects(h.sender.send(draft));
  assert.equal(h.sent.length, 0);
  fail = false;
  await h.sender.send({ ...draft, note: '' });
  assert.equal(h.sent[0][1], draft.url);
});
test('late automatic preview metadata cannot change an ambiguous retry identity or payload', async () => {
  const calls = [];
  let fail = true;
  const h = harness({ send: async (...args) => { calls.push(args); if (fail) throw Error('lost response'); } });
  await assert.rejects(h.sender.send(draft));
  fail = false;
  await h.sender.send({ ...draft, metadata: { title: 'late title', thumbnailUrl: 'https://example.com/image.jpg' } });
  assert.deepEqual(calls[0], calls[1]);
});
test('the server RPC saves structured tags, and recipient search reads metadata without a local copy', async () => {
  const link = { url: draft.url, title: draft.title, note: '같이 가자!', tags: [draft.tag] };
  let request;
  const service = createChatService({ rpc(name, args) { request = { name, args }; return Promise.resolve({ data: { seq: 1, link_share: link }, error: null }); } });
  await service.sendLink('room', shareBody(draft.url, draft.note), 'link-identity', link);
  assert.deepEqual(request, { name: 'send_mimo_link', args: { chat_id: 'room', message_body: '같이 가자!\nhttps://example.com/', dedupe_id: 'link-identity', link_data: link } });
  const memories = sharedMemories([{ seq: 1, sender_id: 'friend', body: '같이 가자!\nhttps://example.com/', link_share: link, created_at: '2026-11-28T00:00:00Z' }], [], 'me', 'friend');
  assert.equal(memories[0].title, draft.title);
  assert.deepEqual(memories[0].tags, [draft.tag]);
  assert.equal(searchMemories(memories, '가고 싶어').length, 1);
});
test('tags and notes survive reload for old and new links and are searchable', () => {
  const original = createLink(draft.url, '이전 제목', [], 'saved', '2026-11-28T00:00:00Z');
  const saved = mergeSharedLink(original, draft.tag, draft.note);
  const restored = parseData(JSON.stringify({ ...emptyData(), links: [saved] }));
  assert.deepEqual(restored.links[0].tags, ['가고 싶어']);
  assert.equal(restored.links[0].note, '같이 가자!');
  assert.equal(restored.links[0].id, original.id);
  assert.equal(restored.links[0].createdAt, original.createdAt);
  assert.equal(searchMemories(restored.links, '가고 싶어').length, 1);
  assert.deepEqual(parseData(JSON.stringify({ ...emptyData(), links: [original] })).links, [original]);
  assert.throws(() => parseData(JSON.stringify({ ...emptyData(), links: [{ ...saved, tags: ['bad'] }] })));
});
test('signed-out share inbox survives a new runtime and only consumes acknowledged shares', async () => {
  let raw = null;
  const storage = { read: async () => raw, write: async value => { raw = value; } };
  const first = createShareInbox(storage);
  await Promise.all([first.add({ id: 'one', url: draft.url }), first.add({ id: 'two', error: 'no-link' })]);
  const afterLogin = createShareInbox(storage);
  assert.deepEqual(await afterLogin.peek(), { id: 'one', url: draft.url });
  await afterLogin.acknowledge('one');
  assert.deepEqual(await createShareInbox(storage).peek(), { id: 'two', error: 'no-link' });
  await afterLogin.acknowledge('two');
  assert.equal(await afterLogin.peek(), undefined);
});
test('failed inbox writes remain retryable without clearing an earlier share', async () => {
  let raw = JSON.stringify([{ id: 'old', url: draft.url }]), fail = true;
  const inbox = createShareInbox({ read: async () => raw, write: async value => { if (fail) throw Error('disk full'); raw = value; } });
  await assert.rejects(inbox.add({ id: 'new', url: draft.url }));
  assert.equal((await inbox.peek()).id, 'old');
  fail = false;
  await inbox.add({ id: 'new', url: draft.url });
  await inbox.acknowledge('old');
  assert.equal((await inbox.peek()).id, 'new');
});

test('image shares take precedence over text links, including generic image attachments', () => {
  const link = { shareType: 'text', value: '공유: https://example.com/' };
  assert.deepEqual(classifySharedContent([link, { shareType: 'file', mimeType: 'image/png', value: 'file:///cache/photo.png' }]),
    { kind: 'photo', uri: 'file:///cache/photo.png' });
  assert.deepEqual(classifySharedContent([link]), { kind: 'link', url: 'https://example.com/' });
  assert.deepEqual(classifySharedContent([link, { shareType: 'image' }]), { kind: 'photo', uri: undefined });
});

test('photo and copied-link drafts persist in order and repeated delivery uses one request', async () => {
  let value;
  const storage = { read: async () => value ?? null, write: async (next) => { value = next; } };
  const photo = { id: 'image-1', photo: { uri: 'file:///cache/photo.png', mime: 'image/png' } };
  const copy = { id: 'link-1', url: 'https://example.com/', intent: 'save' };
  const first = createShareInbox(storage);
  await Promise.all([first.add(photo), first.add(photo), first.add(copy)]);
  const restarted = createShareInbox(storage);
  assert.deepEqual(await restarted.peek(), photo);
  await restarted.acknowledge(photo.id);
  assert.deepEqual(await restarted.peek(), copy);
  await restarted.acknowledge(copy.id);
  assert.equal(await restarted.peek(), undefined);
});
