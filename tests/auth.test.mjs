import test from 'node:test';
import assert from 'node:assert/strict';
import { entryDestination, parseOnboarding } from '../src/auth/entry.ts';
import { unconfiguredAuthService as authService, NOT_CONNECTED, validSession } from '../src/auth/types.ts';
import { usernameError, passwordError, loginErrors, signupErrors, hasErrors } from '../src/auth/validation.ts';
import { normalizeUsername, usernameToEmail } from '../src/auth/username.ts';

test('first launch, incomplete onboarding, completed onboarding, and valid session route independently', () => {
  assert.equal(entryDestination(false, null), '/welcome');
  assert.equal(entryDestination(true, null), '/login');
  assert.equal(entryDestination(false, { userId: 'real-user', expiresAt: 200 }, 100), '/home');
  assert.equal(entryDestination(true, { userId: 'real-user', expiresAt: 99 }, 100), '/login');
});
test('onboarding persistence accepts a completed flag and refuses corrupt data', () => {
  assert.equal(parseOnboarding(null), false);
  assert.equal(parseOnboarding('{"completed":false}'), false);
  assert.equal(parseOnboarding('{"completed":true}'), true);
  for (const raw of ['{broken', '{}', '{"completed":"true"}', 'null']) assert.throws(() => parseOnboarding(raw));
});
test('expired, empty, and malformed sessions cannot unlock protected screens', () => {
  assert.equal(validSession(null, 100), false);
  assert.equal(validSession({ userId: '', expiresAt: 200 }, 100), false);
  assert.equal(validSession({ userId: 'a', expiresAt: NaN }, 100), false);
  assert.equal(validSession({ userId: 'a', expiresAt: 100 }, 100), false);
});
test('username login uses simple IDs and six-character passwords without composition rules', () => {
  assert.equal(usernameError(' mimo_1 '), '');
  for (const value of ['', 'a b', 'a@b.com', 'x'.repeat(33)]) assert(usernameError(value));
  assert.equal(hasErrors(loginErrors('mimo', '123456')), false);
  assert.equal(hasErrors(loginErrors('mimo', '12345')), true);
  assert.equal(normalizeUsername(' MiMo_1 '), 'mimo_1');
  assert.equal(usernameToEmail(' MiMo_1 '), 'mimo_1@login.mimo.invalid');
});
test('signup permits simple six-character strings, with confirmation compared verbatim', () => {
  for (const value of ['123456', 'abcdef', '가나다라마바사']) assert.equal(passwordError(value), '');
  for (const value of ['', '1234', '12345', '😀😀😀']) assert(passwordError(value));
  assert.equal(hasErrors(signupErrors(' 이름 ', 'mimo', '123456', '123456')), false);
  assert.equal(hasErrors(signupErrors('   ', 'mimo', '123456', '123456')), true);
  assert.equal(hasErrors(signupErrors('이름', 'mimo', '123456 ', '123456')), true);
});
test('unconfigured authentication never fabricates sessions or signup success', async () => {
  assert.equal(await authService.restoreSession(), null);
  const actions = [
    () => authService.signIn({ username: 'mimo', password: '123456' }),
    () => authService.signUp({ nickname: '이름', username: 'mimo', password: '123456' }),
    () => authService.startKakao(), () => authService.findUsername(), () => authService.resetPassword('mimo'),
  ];
  for (const action of actions) await assert.rejects(action, { message: NOT_CONNECTED });
});
