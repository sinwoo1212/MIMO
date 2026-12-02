import assert from 'node:assert/strict';
import test from 'node:test';
import { validAnalysis, validScreenshot, screenshotMemory, screenshotUrl, screenshotMatches } from '../src/data/screenshot.ts';
import { emptyData, parseData } from '../src/data/model.ts';
import { memoryFromShare, searchMemories, sharedMemories } from '../src/data/memorySearch.ts';
import { chatLinkHistory } from '../src/chat/linkHistory.ts';
import { createShareInbox } from '../src/data/pendingShare.ts';
import { createChatService } from '../src/chat/service.ts';
import { readPhotoShareSuggestion } from '../src/data/shareSuggestions.ts';
import { shareTags } from '../src/data/linkTags.ts';

const path = '00000000-0000-0000-0000-000000000001/11111111-1111-4111-8111-111111111111.png';
const screenshot = { path, title: '흰색 운동화', description: '흰색 운동화 상품 화면', keywords: ['신발', '스니커즈'], text: 'ABC RUNNER 79000원' };
const createdAt = '2026-12-01T00:00:00.000Z';
const memory = screenshotMemory(screenshot, 'one', createdAt);
const link = { url: memory.url, title: screenshot.title, note: '', tags: ['사고 싶어'], screenshot };

test('photo share suggestions use names and supported tags only', () => {
  assert.deepEqual(readPhotoShareSuggestion({ name: 'ABC RUNNER 구매 추천', subject: 'product' }), { title: 'ABC RUNNER', tag: shareTags[0] });
  assert.deepEqual(readPhotoShareSuggestion({ name: '눈꽃 체인 목걸이\nLOVELY PLAY LP925', subject: 'product' }),
    { title: '눈꽃 체인 목걸이 LOVELY PLAY LP925', tag: shareTags[0] });
  assert.deepEqual(readPhotoShareSuggestion({ name: '카페 모모', subject: 'place' }), { title: '카페 모모', tag: shareTags[1] });
  assert.deepEqual(readPhotoShareSuggestion({ name: '사진', subject: 'product' }), { title: undefined, tag: shareTags[0] });
  assert.deepEqual(readPhotoShareSuggestion({ name: '블로그 화면', subject: 'content' }), { title: undefined, tag: shareTags[2] });
  assert.deepEqual(readPhotoShareSuggestion({ name: '주말에 읽는 서울 건축 이야기', subject: 'content' }),
    { title: '주말에 읽는 서울 건축 이야기', tag: shareTags[2] });
  assert.deepEqual(readPhotoShareSuggestion({ name: null, subject: null }), { title: undefined, tag: undefined });
});

test('photo share uses the transcribed listing heading ahead of a generic description', () => {
  const suggestion = { name: '여자 은목걸이', subject: 'product', product_heading: '[N배송] 실버925 눈꽃\n이태리 체인 목걸이 LP925' };
  assert.deepEqual(readPhotoShareSuggestion(suggestion, '대표 이미지\n[N배송] 실버925 눈꽃 이태리 체인 목걸이 LP925\n51,000원'),
    { title: '실버925 눈꽃 이태리 체인 목걸이 LP925', tag: shareTags[0] });
  assert.deepEqual(readPhotoShareSuggestion(suggestion, '여자 은목걸이\n51,000원'),
    { title: '여자 은목걸이', tag: shareTags[0] });
});

test('incomplete and older photo analysis can still suggest a grounded title and tag', () => {
  assert.deepEqual(readPhotoShareSuggestion({ name: '눈꽃 체인 목걸이', subject: null }, '장바구니\n51,000원'),
    { title: '눈꽃 체인 목걸이', tag: shareTags[0] });
  assert.deepEqual(readPhotoShareSuggestion({ product_heading: '눈꽃 체인 목걸이' }, '눈꽃 체인 목걸이'),
    { title: '눈꽃 체인 목걸이', tag: shareTags[0] });
  assert.deepEqual(readPhotoShareSuggestion(undefined, '가격 51,000원', { title: '눈꽃 체인 목걸이' }),
    { title: '눈꽃 체인 목걸이', tag: shareTags[0] });
  assert.equal(readPhotoShareSuggestion(undefined, '', { title: '이미지' }), undefined);
});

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
