import { Platform } from 'react-native';
import { sessionStorage } from './sessionStorage';
import { supabase } from './supabaseClient';
import { kakaoTokenKey } from './kakaoLink';

export async function kakaoAccessToken(userId: string) {
  if (Platform.OS === 'web') throw new Error('카카오톡 친구 조회와 전송은 모바일 MIMO 앱에서 이용해 주세요.');
  if (!supabase) throw new Error('MIMO에 다시 로그인해 주세요.');
  const { data: { session } } = await supabase.auth.getSession();
  if (session?.user.id !== userId) throw new Error('MIMO에 다시 로그인해 주세요.');
  const { data: { user }, error } = await supabase.auth.getUser(session.access_token);
  if (error || user?.id !== userId) throw new Error('MIMO 로그인 상태를 확인하지 못했어요.');
  const identity = user.identities?.find(item => item.provider === 'kakao');
  if (!identity) {
    throw new Error('MY에서 카카오 계정을 연결해 주세요.');
  }
  const previous = session.user.identities?.some(item => item.identity_id === identity.identity_id && item.provider === 'kakao');
  const token = await sessionStorage.getItem(kakaoTokenKey(userId, identity.identity_id)) || (previous && session.provider_token);
  if (!token) throw new Error('MY에서 카카오 계정을 다시 연결해 주세요.');
  return token;
}
