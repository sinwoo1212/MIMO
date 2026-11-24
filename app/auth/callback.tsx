import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator } from 'react-native';
import { useAuth } from '../../src/auth/AuthProvider';
import { AuthButton, AuthPage, RequestMessage } from '../../src/auth/components';
import type { Session } from '../../src/auth/types';
import { AppText } from '../../src/components/ui';

export default function KakaoCallback() {
  const { code, error, error_code } = useLocalSearchParams();
  const { session, service, acceptSession } = useAuth();
  const [failure, setFailure] = useState('');
  const exchange = useRef<{ code: string; request: Promise<Session> } | null>(null);
  const callbackError = error === 'access_denied' || error_code === 'access_denied'
    ? '카카오 로그인이 취소됐어요.'
    : error || error_code || typeof code !== 'string' || !code
      ? '카카오 로그인을 완료하지 못했어요. 다시 시도해주세요.'
      : '';

  useEffect(() => {
    if (session || callbackError || typeof code !== 'string') return;
    if (exchange.current?.code !== code) exchange.current = { code, request: service.completeKakao(code) };
    let active = true;
    exchange.current.request.then(value => {
      if (active) acceptSession(value);
    }).catch(cause => {
      if (active) setFailure(cause instanceof Error ? cause.message : '카카오 로그인을 완료하지 못했어요.');
    });
    return () => { active = false; };
  }, [session, callbackError, code, service, acceptSession]);

  if (session) return <Redirect href="/home" />;
  const message = callbackError || failure;
  return <AuthPage fallback="/login" footer={message ? <AuthButton title="로그인으로 돌아가기" onPress={() => router.replace('/login')} /> : undefined}>
    {message ? <RequestMessage>{message}</RequestMessage> : <>
      <ActivityIndicator accessibilityLabel="카카오 로그인 확인 중" />
      <AppText>카카오 로그인을 확인하고 있어요.</AppText>
    </>}
  </AuthPage>;
}
