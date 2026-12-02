import assert from 'node:assert/strict';
import test from 'node:test';
import { connectKakaoFriend, searchKakaoContacts } from '../src/data/kakaoContacts.ts';
import { createKakaoMessages, KakaoDeliveryUnknown } from '../src/data/kakaoMessage.ts';

const friendRow = { id: 42, uuid: 'fresh-uuid', profile_nickname: '민수' };
const draft = { url: 'https://www.youtube.com/watch?v=abc&start=2', title: '추천 영상', note: '같이 볼래?' };

test('a selected Kakao user gets one private profile and past outgoing messages are searchable', () => {
  const friend = { id: '42', uuid: 'discard-from-storage', name: '민수', avatarUrl: null };
  const contacts = connectKakaoFriend([], friend, '2026-11-30T00:00:00Z');
  contacts[0].sent.push({ ...draft, id: 'sent', source: '유튜브', createdAt: '2026-11-30T00:00:00Z' });
  const updated = connectKakaoFriend(contacts, { ...friend, name: '김민수' }, '2026-12-01T00:00:00Z');
  assert.equal(updated.length, 1);
  assert.equal(updated[0].connectedAt, contacts[0].connectedAt);
  assert.equal(Object.hasOwn(updated[0], 'uuid'), false);
  assert.deepEqual(searchKakaoContacts(updated, '민수 같이'), updated);
  assert.deepEqual(searchKakaoContacts(updated, '다른 친구'), []);
});

test('known recipients are looked up again and receive the original link and message', async () => {
  const calls = [];
  const request = async (url, options) => {
    calls.push({ url, options });
    if (!options.body) return Response.json({ elements: [friendRow] });
    return Response.json({ successful_receiver_uuids: ['fresh-uuid'] });
  };
  const result = await createKakaoMessages(request).send('token', '42', draft, 'https://mimo.example/shared-link');
  assert.equal(result.name, '민수');
  assert.equal(calls.length, 2);
  const body = new URLSearchParams(calls[1].options.body);
  assert.deepEqual(JSON.parse(body.get('receiver_uuids')), ['fresh-uuid']);
  const message = JSON.parse(body.get('template_object'));
  assert.equal(new URL(message.link.mobile_web_url).searchParams.get('url'), draft.url);
  assert.equal(message.text, '추천 영상\n같이 볼래?');
});

test('an untrusted pagination URL is rejected without forwarding a token', async () => {
  let requests = 0;
  const api = createKakaoMessages(async () => {
    requests++;
    return Response.json({ elements: [friendRow], after_url: 'https://another.example/friends' });
  });
  await assert.rejects(api.list('token'), /친구 목록 주소/);
  assert.equal(requests, 1);
});

test('a missing friend or ambiguous send is not counted as delivered', async () => {
  let sends = 0;
  const api = createKakaoMessages(async (_url, options) => {
    if (!options.body) return Response.json({ elements: [friendRow] });
    sends++;
    return Response.json({ successful_receiver_uuids: 'fresh-uuid' });
  });
  await assert.rejects(api.send('token', '777', draft), /보낼 수 없는 친구/);
  assert.equal(sends, 0);
  await assert.rejects(api.send('token', '42', draft), KakaoDeliveryUnknown);
  assert.equal(sends, 1);
});

test('friend lookup distinguishes missing user consent from missing app access', async () => {
  const client = code => createKakaoMessages(async () => Response.json({ code }, { status: 403 }));
  await assert.rejects(client(-402).list('token'), /친구 목록 항목에 동의.*-402/);
  await assert.rejects(client(-5).list('token'), /MIMO 앱 멤버.*-5/);
});
