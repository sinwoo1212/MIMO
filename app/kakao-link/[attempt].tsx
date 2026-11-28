import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../../src/auth/AuthProvider';
import type { Session } from '../../src/auth/types';
import { AppText, Button, Screen } from '../../src/components/ui';

export default function KakaoLinkCallback() {
  const params = useLocalSearchParams<{ attempt: string; code?: string; error_code?: string }>();
  const { service, session, acceptSession } = useAuth();
  const userId = session?.userId;
  const pending = useRef<Promise<Session> | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!userId || !service.completeKakaoLink || !params.attempt) return;
    let active = true;
    pending.current ??= service.completeKakaoLink(userId, params.attempt, params.code, params.error_code);
    void pending.current.then(result => {
      if (!active) return;
      acceptSession(result);
      router.replace('/my');
    }).catch(cause => {
      if (active) setError(cause instanceof Error ? cause.message : '카카오 연결을 확인하지 못했어요.');
    });
    return () => { active = false; };
  }, [acceptSession, params.attempt, params.code, params.error_code, service, userId]);

  return <Screen title="카카오 계정 연결">
    {error
      ? <><AppText accessibilityRole="alert">{error}</AppText><Button title="MY로 돌아가기" secondary onPress={() => router.replace('/my')} /></>
      : <AppText accessibilityLiveRegion="polite">카카오 계정 연결을 확인하고 있어요.</AppText>}
  </Screen>;
}
