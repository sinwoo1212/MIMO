import { supabase } from './supabaseClient';
import { createSupabaseAuthService } from './supabaseAdapter';
import { unconfiguredAuthService } from './types';
import { kakaoRedirect, openKakaoLogin } from './kakaoBrowser';
export * from './types';

type AuthSettings = { mailer_autoconfirm?: boolean; disable_signup?: boolean; external?: { email?: boolean; kakao?: boolean } };

async function readAuthSettings(failureMessage: string): Promise<AuthSettings> {
  const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
  const key = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) throw new Error('인증 연결 설정이 없어요.');
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10_000);
  try {
    const response = await fetch(`${url.replace(/\/+$/, '')}/auth/v1/settings`, {
      headers: { apikey: key },
      signal: controller.signal,
    });
    if (!response.ok) throw new Error();
    const settings: AuthSettings = await response.json();
    if (!settings || typeof settings !== 'object') throw new Error();
    return settings;
  } catch {
    throw new Error(failureMessage);
  } finally {
    clearTimeout(timeout);
  }
}

async function checkSignupReady() {
  const settings = await readAuthSettings('가입 설정을 확인하지 못했어요. 연결을 확인하고 다시 시도해주세요.');
  if (settings.mailer_autoconfirm !== true || settings.disable_signup || settings.external?.email === false) {
    throw new Error('회원가입 설정이 아직 준비되지 않았어요. 관리자에게 문의해주세요.');
  }
}

export const authService = supabase ? createSupabaseAuthService(supabase, checkSignupReady, {
  async prepareRedirect() {
    const settings = await readAuthSettings('카카오 로그인 설정을 확인하지 못했어요. 연결을 확인하고 다시 시도해주세요.');
    if (settings.external?.kakao !== true) throw new Error('카카오 로그인 연결이 아직 활성화되지 않았어요.');
    return kakaoRedirect();
  },
  open: openKakaoLogin,
}) : unconfiguredAuthService;
