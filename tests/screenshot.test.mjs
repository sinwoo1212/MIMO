import assert from 'node:assert/strict';
import test from 'node:test';
import { validAnalysis, validScreenshot, screenshotMemory, screenshotUrl, screenshotMatches } from '../src/data/screenshot.ts';
import { emptyData, parseData } from '../src/data/model.ts';
import { memoryFromShare, searchMemories, sharedMemories } from '../src/data/memorySearch.ts';
import { chatLinkHistory } from '../src/chat/linkHistory.ts';
import { createShareInbox } from '../src/data/pendingShare.ts';
import { createChatService } from '../src/chat/service.ts';

const path = '00000000-0000-0000-0000-000000000001/11111111-1111-4111-8111-111111111111.png';
const screenshot = { path, title: '흰색 운동화', description: '흰색 운동화 상품 화면', keywords: ['신발', '스니커즈'], text: 'ABC RUNNER 79000원' };
const createdAt = '2026-12-01T00:00:00.000Z';
const memory = screenshotMemory(screenshot, 'one', createdAt);
const link = { url: memory.url, title: screenshot.title, note: '', tags: ['사고 싶어'], screenshot };

test('screenshot validation rejects malformed AI output and paths', () => {
  assert.equal(validAnalysis(screenshot), true);
  for (const bad of [null, {}, { ...screenshot, title: '' }, { ...screenshot, text: 'x'.repeat(12001) }, { ...screenshot, keywords: [42] }]) assert.equal(validAnalysis(bad), false);
  assert.equal(validScreenshot({ ...screenshot, path: '../other.png' }), false);
  assert.throws(() => screenshotMemory({ ...screenshot, description: null }, 'id', createdAt));
});
test('original path, editable analysis and OCR survive existing repository roundtrip', () => {
  const data = { ...emptyData(), links: [memory] };
  assert.deepEqual(parseData(JSON.stringify(data)).links, [memory]);
  assert.throws(() => parseData(JSON.stringify({ ...data, links: [memory, memory] })));
  assert.throws(() => parseData(JSON.stringify({ ...data, links: [{ ...memory, url: 'https://other.test' }] })));
});
test('existing memory search finds OCR, synonyms and Korean natural requests', () => {
  for (const query of ['79000원', 'ABC runner', '스니커즈', '전에 저장한 흰색 운동화 사진 찾아줘', '신발을 보여줘']) assert.deepEqual(searchMemories([memory], query), [memory]);
  assert.equal(screenshotMatches(screenshot, '빨간 가방'), false);
});
test('shared registry, chat history and re-share preserve original and analysis', () => {
  const row = { id: 'share', room_id: 'room', sender_id: 'peer', link_data: link, created_at: createdAt };
  const received = memoryFromShare(row, 'me');
  assert.deepEqual(received.screenshot, screenshot);
  assert.equal(received.source, '스크린샷');
  assert.deepEqual(searchMemories([received], '사고 싶어'), [received]);
  assert.deepEqual(searchMemories([received], '79000원'), [received]);
  const msg = { seq: 1, room_id: 'room', sender_id: 'peer', client_id: 'retry', body: screenshotUrl(path), link_share: link, shared_memory_id: 'share', created_at: createdAt };
  assert.equal(sharedMemories([msg, { ...msg, seq: 2 }], [], 'me', 'peer').length, 1);
  assert.equal(chatLinkHistory([msg], 'room', 'me', [])[0].screenshot.path, path);
  assert.equal(memoryFromShare({ ...row, link_data: { ...link, url: 'https://other.test' } }, 'me'), undefined);
});
test('image inbox persists across authentication/remount and acknowledges one item', async () => {
  let raw = null;
  const store = { read: async () => raw, write: async value => { raw = value; } };
  const image = { id: 'native', photo: { uri: 'file:///private/screenshot.image', mime: 'image/png' } };
  await createShareInbox(store).add(image);
  const inbox = createShareInbox(store);
  assert.deepEqual(await inbox.peek(), image);
  await inbox.acknowledge(image.id);
  assert.equal(await inbox.peek(), undefined);
});
test('screenshot RPC reuses authenticated chat service and retry identity', async () => {
  const calls = [];
  const service = createChatService({ rpc(name, args) { calls.push([name, args]); return { abortSignal: () => Promise.resolve({ data: { seq: 1 }, error: null }) }; } });
  await service.sendScreenshot('room', 'stable-retry', link);
  await service.sendScreenshot('room', 'stable-retry', link);
  assert.deepEqual(calls[0], calls[1]);
  assert.equal(calls[0][0], 'send_mimo_screenshot');
  assert.deepEqual(calls[0][1].image_data.screenshot, screenshot);
});

test('device upload identifiers match deployed Storage policy for each supported MIME', async () => {
  const { screenshotPath } = await import('../src/data/screenshot.ts');
  const { newClientId } = await import('../src/chat/model.ts');
  const owner = crypto.randomUUID(), id = crypto.randomUUID();
  for (const [mime, ext] of [['image/png','png'], ['image/jpeg','jpg'], ['image/webp','webp']]) {
    assert.equal(screenshotPath(owner, id, mime), owner + '/' + id + '.' + ext);
  }
  assert.throws(() => screenshotPath(owner, newClientId(), 'image/png'));
});
