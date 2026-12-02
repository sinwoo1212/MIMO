import { randomUUID } from 'expo-crypto';
import { useRef, useState } from 'react';
import { Alert, Linking, Platform, View } from 'react-native';
import { useAuth } from '../auth/AuthProvider';
import { AppText, Button, styles } from './ui';

export function KakaoLinkSettings() {
  const { service, session, acceptSession } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const opening = useRef(false);
  if (!session) return null;
  const { userId, kakaoLinked } = session;

  async function connect() {
    if (opening.current || !service.beginKakaoLink) return;
    opening.current = true;
    setBusy(true);
    setError('');
    try {
      const attempt = randomUUID();
      const path = 'kakao-link/' + attempt;
      const redirect = Platform.OS === 'web' ? new URL(path, window.location.origin).href : 'mimo://' + path;
      const url = await service.beginKakaoLink(userId, attempt, redirect);
      if (Platform.OS === 'web') window.location.assign(url);
      else await Linking.openURL(url).catch(() => { throw new Error('카카오 로그인 화면을 열지 못했어요.'); });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '카카오 연결을 시작하지 못했어요.');
    } finally {
      opening.current = false;
      setBusy(false);
    }
  }

  function confirmDisconnect() {
    Alert.alert('카카오 계정 연결 해제', 'MY에서 다시 연결하면 카카오톡 전송 권한을 새로 받을 수 있어요.', [
      { text: '취소', style: 'cancel' },
      { text: '연결 해제', style: 'destructive', onPress: async () => {
        if (opening.current || !service.disconnectKakao) return;
        opening.current = true;
        setBusy(true);
        setError('');
        try { acceptSession(await service.disconnectKakao(userId)); }
        catch (cause) { setError(cause instanceof Error ? cause.message : '연결을 해제하지 못했어요.'); }
        finally { opening.current = false; setBusy(false); }
      } },
    ]);
  }

  return <View style={styles.card}>
    <AppText weight="bold">카카오 계정</AppText>
    {kakaoLinked
      ? <><AppText>현재 MIMO 계정에 카카오 계정이 연결됐어요.</AppText>
        {Platform.OS !== 'web' && <Button title="카카오 연결 해제" secondary disabled={busy || !service.disconnectKakao} onPress={confirmDisconnect} />}</>
      : <Button title={busy ? '카카오 열기 중…' : '카카오 계정 연결'} secondary disabled={busy || !service.beginKakaoLink}
        onPress={() => { void connect(); }} />}
    {!!error && <AppText accessibilityRole="alert">{error}</AppText>}
  </View>;
}
