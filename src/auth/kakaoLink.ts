import type { SupabaseClient } from '@supabase/supabase-js';
import { mapSession } from './supabaseAdapter.ts';

type Storage = {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
};
type PendingLink = { userId: string; attempt: string; flowId: string; expiresAt: number };
const pendingKey = 'mimo-kakao-link';
const expired = '카카오 연결 요청이 만료됐어요. MY에서 다시 연결해 주세요.';

export function createKakaoLinking(client: SupabaseClient, storage: Storage, now = Date.now) {
  async function requireSession(userId: string) {
    const { data, error } = await client.auth.getSession();
    if (error || data.session?.user.id !== userId) throw new Error('MIMO에 다시 로그인해 주세요.');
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
      if (error || !data.session || data.user?.id !== userId || !data.user.identities?.some(identity => identity.provider === 'kakao')) {
        throw new Error('카카오 연결을 확인하지 못했어요. MY에서 다시 시도해 주세요.');
      }
      return mapSession(data.session, data.user);
    },
  };
}
