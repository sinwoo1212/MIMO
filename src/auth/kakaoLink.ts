import type { SupabaseClient } from '@supabase/supabase-js';
import { mapSession } from './supabaseAdapter.ts';

type Storage = {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
};
type PendingLink = { userId: string; attempt: string; flowId: string; expiresAt: number };
const pendingKey = 'mimo-kakao-link';
export const kakaoTokenKey = (userId: string, identityId: string) => 'mimo-kakao-access.' + userId + '.' + identityId;
const expired = '카카오 연결 요청이 만료됐어요. MY에서 다시 연결해 주세요.';

export function createKakaoLinking(client: SupabaseClient, storage: Storage, now = Date.now) {
  async function requireSession(userId: string) {
    const { data, error } = await client.auth.getSession();
    if (error || data.session?.user.id !== userId) throw new Error('MIMO에 다시 로그인해 주세요.');
    return data.session;
  }

  return {
    async beginKakaoLink(userId: string, attempt: string, redirectTo: string) {
      await requireSession(userId);
      const { data, error } = await client.auth.linkIdentity({
        provider: 'kakao',
        options: { redirectTo, skipBrowserRedirect: true, scopes: 'friends,talk_message' },
      });
      if (error?.code === 'manual_linking_disabled' || error?.code === 'provider_disabled') {
        throw new Error('Supabase에서 카카오 제공자와 계정 연결 설정을 켜 주세요.');
      }
      if (error || !data.url || !data.flowId) throw new Error('카카오 연결을 시작하지 못했어요. 잠시 후 다시 시도해 주세요.');
      const pending: PendingLink = { userId, attempt, flowId: data.flowId, expiresAt: now() + 10 * 60_000 };
      await storage.setItem(pendingKey, JSON.stringify(pending));
      return data.url;
    },
    async completeKakaoLink(userId: string, attempt: string, code?: string, callbackError?: string) {
      const raw = await storage.getItem(pendingKey);
      const pending = raw ? JSON.parse(raw) as PendingLink : null;
      if (pending?.attempt !== attempt || pending.userId !== userId || pending.expiresAt <= now()) {
        throw new Error(expired);
      }
      await requireSession(userId);
      await storage.removeItem(pendingKey);
      if (callbackError === 'identity_already_exists') throw new Error('이미 다른 MIMO 계정에 연결된 카카오 계정이에요.');
      if (typeof code !== 'string' || !code || code.length > 2048 || callbackError) {
        throw new Error('카카오 연결을 완료하지 못했어요. 동의 화면과 카카오 앱 설정을 확인해 주세요.');
      }

      const { data, error } = await client.auth.exchangeCodeForSession(code, { flowId: pending.flowId });
      if (error?.code === 'identity_already_exists') throw new Error('이미 다른 MIMO 계정에 연결된 카카오 계정이에요.');
      const identity = data.user?.identities?.find(item => item.provider === 'kakao');
      if (error || !data.session || data.user?.id !== userId || !identity) {
        throw new Error('카카오 연결을 확인하지 못했어요. MY에서 다시 시도해 주세요.');
      }
      if (identity.identity_id && data.session.provider_token) {
        await storage.setItem(kakaoTokenKey(userId, identity.identity_id), data.session.provider_token);
      }
      return mapSession(data.session, data.user);
    },
    async disconnectKakao(userId: string) {
      const session = await requireSession(userId);
      const { data, error } = await client.auth.getUser(session.access_token);
      const identities = data.user?.identities ?? [];
      if (error || data.user?.id !== userId || !identities.some(identity => identity.provider === 'email')) {
        throw new Error('MIMO 아이디로 로그인할 수 있는 계정에서 카카오 연결을 해제해 주세요.');
      }
      const identity = identities.find(item => item.provider === 'kakao');
      if (!identity) throw new Error('연결된 카카오 계정을 찾지 못했어요.');
      await requireSession(userId);
      const result = await client.auth.unlinkIdentity(identity);
      if (result.error) throw new Error('카카오 계정 연결을 해제하지 못했어요.');
      await storage.removeItem(kakaoTokenKey(userId, identity.identity_id));
      return mapSession(session, { ...data.user, identities: identities.filter(item => item !== identity) });
    },
  };
}
