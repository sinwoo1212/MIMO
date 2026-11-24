import type { SupabaseClient, Session as SupabaseSession, User } from '@supabase/supabase-js';
import type { AuthService, Session } from './types.ts';
import { passwordError } from './validation.ts';
import { normalizeUsername, usernameToEmail } from './username.ts';

export function mapSession(session: SupabaseSession, user: User = session.user): Session {
  if (!session.expires_at || !user.id) throw new Error('로그인 정보를 확인할 수 없어요. 다시 로그인해주세요.');
  return { userId: user.id, expiresAt: session.expires_at * 1000,
    username: typeof user.user_metadata?.username === 'string' ? user.user_metadata.username : undefined,
    nickname: typeof user.user_metadata?.nickname === 'string' ? user.user_metadata.nickname : undefined };
}
function authError(error: { code?: string; message?: string }): Error {
  const messages: Record<string, string> = {
    invalid_credentials: '아이디 또는 비밀번호를 확인해주세요.',
    user_already_exists: '이미 사용 중인 아이디예요.',
    email_exists: '이미 사용 중인 아이디예요.',
    email_not_confirmed: '로그인 설정이 아직 준비되지 않았어요. 관리자에게 문의해주세요.',
    weak_password: '비밀번호를 6자 이상 입력해주세요.',
    signup_disabled: '현재 회원가입을 받을 수 없어요.',
    over_request_rate_limit: '요청이 많아요. 잠시 후 다시 시도해주세요.',
    over_email_send_rate_limit: '현재 가입 설정을 확인하고 있어요. 잠시 후 다시 시도해주세요.',
  };
  return new Error(messages[error.code || ''] || '인증 요청을 완료하지 못했어요. 연결을 확인하고 다시 시도해주세요.');
}
type KakaoBrowser = {
  prepareRedirect(): Promise<string>;
  open(url: string): Promise<unknown>;
};

export function createSupabaseAuthService(
  client: SupabaseClient,
  checkSignupReady: () => Promise<void>,
  kakaoBrowser?: KakaoBrowser,
): AuthService {
  let restoring: Promise<Session | null> | null = null;
  async function restore() {
    const { data, error } = await client.auth.getSession();
    if (error) {
      if (['refresh_token_not_found', 'refresh_token_already_used', 'session_expired', 'session_not_found', 'bad_jwt'].includes(error.code || '')) {
        await client.auth.signOut({ scope: 'local' });
        return null;
      }
      throw authError(error);
    }
    if (!data.session) return null;
    const verified = await client.auth.getUser(data.session.access_token);
    if (verified.error) {
      if (verified.error.status === 401 || verified.error.status === 403) { await client.auth.signOut({ scope: 'local' }); return null; }
      throw authError(verified.error);
    }
    return mapSession(data.session, verified.data.user);
  }
  return {
    restoreSession() {
      if (!restoring) restoring = restore().finally(() => { restoring = null; });
      return restoring;
    },
    async signIn({ username, password }) {
      const problem = passwordError(password);
      if (problem) throw new Error(problem);
      const { data, error } = await client.auth.signInWithPassword({ email: usernameToEmail(username), password });
      if (error) throw authError(error);
      if (!data.session) throw new Error('로그인 정보를 확인할 수 없어요.');
      return mapSession(data.session);
    },
    async signUp({ username, password, nickname }) {
      const normalized = normalizeUsername(username);
      const problem = passwordError(password);
      if (problem) throw new Error(problem);
      if (!nickname.trim()) throw new Error('닉네임을 입력해주세요.');
      // Do not create an unusable account with an internal, non-mailbox address.
      await checkSignupReady();
      const { data, error } = await client.auth.signUp({ email: usernameToEmail(normalized), password,
        options: { data: { username: normalized, nickname: nickname.trim() } } });
      if (error) throw authError(error);
      if (!data.session) throw new Error('가입 설정이 아직 준비되지 않았어요. 관리자에게 문의해주세요.');
      return { kind: 'authenticated', session: mapSession(data.session) };
    },
    async signOut() { const { error } = await client.auth.signOut({ scope: 'local' }); if (error) throw authError(error); },
    async updateNickname(nickname) {
      if (!nickname.trim()) throw new Error('닉네임을 입력해주세요.');
      const { error } = await client.auth.updateUser({ data: { nickname: nickname.trim() } });
      if (error) throw authError(error);
    },
    subscribe(listener) {
      const { data } = client.auth.onAuthStateChange((event, session) => {
        // Initial storage is untrusted until restoreSession verifies it remotely.
        if (event === 'INITIAL_SESSION') return;
        if (event === 'SIGNED_OUT') listener(null);
        else if (session && ['SIGNED_IN', 'TOKEN_REFRESHED', 'USER_UPDATED'].includes(event)) listener(mapSession(session));
      });
      return () => data.subscription.unsubscribe();
    },
    setForeground(active) { if (active) client.auth.startAutoRefresh(); else client.auth.stopAutoRefresh(); },
    async startKakao() {
      if (!kakaoBrowser) throw new Error('카카오 로그인 연결 설정이 없어요.');
      const redirectTo = await kakaoBrowser.prepareRedirect();
      const { data, error } = await client.auth.signInWithOAuth({
        provider: 'kakao',
        options: { redirectTo, skipBrowserRedirect: true },
      });
      if (error) throw authError(error);
      if (!data.url || !/[?&]code_challenge_method=s256(?:&|$)/i.test(data.url)) {
        throw new Error('카카오 로그인을 안전하게 시작하지 못했어요.');
      }
      try {
        await kakaoBrowser.open(data.url);
      } catch {
        throw new Error('카카오 로그인 브라우저를 열지 못했어요. 다시 시도해주세요.');
      }
    },
    async completeKakao(code) {
      if (!code.trim()) throw new Error('카카오 인증 코드가 없어요. 다시 로그인해주세요.');
      const { data, error } = await client.auth.exchangeCodeForSession(code);
      if (error) throw authError(error);
      if (!data.session) throw new Error('카카오 로그인 정보를 확인할 수 없어요.');
      return mapSession(data.session);
    },
    async findUsername() { throw new Error('아이디 찾기는 준비 중이에요.'); },
    async resetPassword() { throw new Error('비밀번호 재설정은 준비 중이에요.'); },
  };
}
