import test from 'node:test';
import assert from 'node:assert/strict';
import { createKakaoLinking, kakaoTokenKey } from '../src/auth/kakaoLink.ts';

const userId = 'mimo-user';
const attempt = 'first-attempt';
const redirectTo = 'mimo://kakao-link/' + attempt;
const authorizeUrl = 'https://kauth.kakao.com/oauth/authorize';
const flowId = 'flow-12345678';
const code = 'authorization-code';
const user = { id: userId, identities: [{ provider: 'kakao', identity_id: 'kakao-identity' }] };

function fixture() {
  const records = new Map();
  const calls = [];
  const storage = {
    async getItem(key) { return records.get(key) ?? null; },
    async setItem(key, value) { records.set(key, value); },
    async removeItem(key) { records.delete(key); },
  };
  const client = { auth: {
    async getSession() { return { data: { session: { user: { id: userId } } }, error: null }; },
    async linkIdentity(input) {
      calls.push(input);
      return { data: { url: authorizeUrl, flowId }, error: null };
    },
    async exchangeCodeForSession(...input) {
      calls.push(input);
      return { data: { user, session: { user, expires_at: 2_000_000_000, provider_token: 'provider-token' } }, error: null };
    },
  } };
  return { calls, client, records, linking: createKakaoLinking(client, storage) };
}

test('Kakao identity linking requests messaging consent and keeps the signed-in MIMO identity', async () => {
  const { calls, linking, records } = fixture();
  assert.equal(await linking.beginKakaoLink(userId, attempt, redirectTo), authorizeUrl);
  assert.deepEqual(calls[0], { provider: 'kakao', options: { redirectTo, skipBrowserRedirect: true, scopes: 'friends,talk_message' } });
  const result = await linking.completeKakaoLink(userId, attempt, code);
  assert.equal(result.userId, userId);
  assert.equal(result.kakaoLinked, true);
  assert.equal(records.get(kakaoTokenKey(userId, 'kakao-identity')), 'provider-token');
  assert.deepEqual(calls[1], [code, { flowId }]);
  await assert.rejects(linking.completeKakaoLink(userId, attempt, code), /만료/);
  assert.equal(calls.length, 2);
});

test('Kakao callbacks for another account or attempt never exchange an authorization code', async () => {
  const { calls, client, linking } = fixture();
  await linking.beginKakaoLink(userId, attempt, redirectTo);
  await assert.rejects(linking.completeKakaoLink('other-user', attempt, code), /만료/);
  await assert.rejects(linking.completeKakaoLink(userId, 'old-attempt', code), /만료/);
  client.auth.getSession = async () => ({ data: { session: { user: { id: 'other-user' } } }, error: null });
  await assert.rejects(linking.completeKakaoLink(userId, attempt, code), /다시 로그인/);
  assert.equal(calls.length, 1);
});
