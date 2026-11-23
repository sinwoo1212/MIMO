import test from 'node:test';
import assert from 'node:assert/strict';
import { createSupabaseAuthService, mapSession } from '../src/auth/supabaseAdapter.ts';
import { createSecureSessionStorage } from '../src/auth/secureStorage.ts';

const rawSession = { user: { id: 'server-user', user_metadata: { username: 'mimo', nickname: '나' } }, expires_at: 2000000000 };
test('Supabase sessions use server identity and seconds are converted to milliseconds', () => {
  assert.deepEqual(mapSession(rawSession), { userId: 'server-user', expiresAt: 2000000000000, username: 'mimo', nickname: '나' });
});
test('signup uses a normalized internal identifier and preserves password exactly', async () => {
  let captured;
  let checked = false;
  const client = { auth: { async signUp(input) { assert(checked); captured=input; return {data: { session: rawSession }, error: null}; } } };
  const service = createSupabaseAuthService(client, async () => {checked=true;});
  assert.equal((await service.signUp({ username: ' MiMo ', password: 'abc123 ', nickname: ' 나 ' })).kind, 'authenticated');
  assert.equal(captured.email, 'mimo@login.mimo.invalid');
  assert.equal(captured.password, 'abc123 ');
  assert.deepEqual(captured.options.data, { username: 'mimo', nickname: '나' });
});
test('unready email confirmation settings block signup before creating an account', async () => {
  let called = false;
  const service = createSupabaseAuthService({auth: {async signUp() {called=true;}}}, async () => {throw Error('configuration required');});
  await assert.rejects(service.signUp({username:'mimo', password:'123456', nickname:'나'}), /configuration required/);
  assert.equal(called, false);
});
test('login translates bad credentials and never fabricates a session', async () => {
  const service = createSupabaseAuthService({auth: {async signInWithPassword() {return { data:{session:null}, error:{code:'invalid_credentials'} };}}}, async()=>{});
  await assert.rejects(service.signIn({username:'mimo',password:'123456'}), /아이디 또는 비밀번호/);
});
test('restore validates a cached session with the server and coalesces concurrent reads', async () => {
  let reads = 0, verified = 0;
  const service = createSupabaseAuthService({auth: {
    async getSession() {reads++;return {data:{session:rawSession},error:null};},
    async getUser() {verified++;return {data:{user:rawSession.user},error:null};},
  }}, async()=>{});
  const results = await Promise.all([service.restoreSession(), service.restoreSession()]);
  assert.equal(reads,1); assert.equal(verified,1); assert.equal(results[0].userId,'server-user');
});
test('encrypted session storage round-trips large Unicode sessions and removes rotated chunks', async () => {
  const values = new Map();
  const store = createSecureSessionStorage({async get(k){return values.get(k)??null;},async set(k,v){values.set(k,v);},async remove(k){values.delete(k);}});
  const value = JSON.stringify({token:'a'.repeat(3000),nickname:'가'.repeat(500)});
  await store.setItem('session',value);
  assert.equal(await store.getItem('session'),value);
  assert([...values.values()].every(v=>Buffer.byteLength(v,'utf8')<=2048));
  await store.setItem('session','next');
  assert.equal(await store.getItem('session'),'next'); assert.equal(values.size,2);
  await store.removeItem('session'); assert.equal(values.size,0);
});
test('revoked refresh tokens return to login while network failures remain retryable', async () => {
  let cleared = 0;
  const revoked = createSupabaseAuthService({auth: {
    async getSession(){return {data:{session:null},error:{code:'refresh_token_not_found'}};},
    async signOut(){cleared++;return {error:null};},
  }},async()=>{});
  assert.equal(await revoked.restoreSession(),null);assert.equal(cleared,1);
  const offline = createSupabaseAuthService({auth: {
    async getSession(){return {data:{session:null},error:{code:'network_failure'}};},
    async signOut(){throw Error('must preserve session');},
  }},async()=>{});
  await assert.rejects(offline.restoreSession());
});
test('failed encrypted storage write preserves the last committed session', async () => {
  const values = new Map(); let fail = false;
  const store = createSecureSessionStorage({async get(k){return values.get(k)??null;},async set(k,v){if(fail&&v==='bad')throw Error('locked');values.set(k,v);},async remove(k){values.delete(k);}});
  await store.setItem('session','good');fail=true;
  await assert.rejects(store.setItem('session','bad'));
  assert.equal(await store.getItem('session'),'good');
});
