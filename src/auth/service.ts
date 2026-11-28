import { supabase } from './supabaseClient';
import { createSupabaseAuthService } from './supabaseAdapter';
import { createKakaoLinking } from './kakaoLink';
import { sessionStorage } from './sessionStorage';
import { unconfiguredAuthService, type AuthService } from './types';
export * from './types';

async function checkSignupReady() {
  const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
  const key = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) throw new Error('인증 연결 설정이 없어요.');
  const response = await fetch(`${url}/auth/v1/settings`, { headers: { apikey: key } });
  if (!response.ok) throw new Error('가입 설정을 확인하지 못했어요. 다시 시도해주세요.');
  const settings = await response.json() as { mailer_autoconfirm?: boolean; disable_signup?: boolean; external?: { email?: boolean } };
  if (settings.mailer_autoconfirm !== true || settings.disable_signup || settings.external?.email === false) {
    throw new Error('회원가입 설정이 아직 준비되지 않았어요. 관리자에게 문의해주세요.');
  }
}
export const authService: AuthService = supabase ? {
  ...createSupabaseAuthService(supabase, checkSignupReady),
  ...createKakaoLinking(supabase, sessionStorage),
} : unconfiguredAuthService;
