import { useState } from 'react';
import { useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';
import { AppText } from '../../src/components/ui';
import { AuthButton, AuthPage, Field, RequestMessage, a, useRequestLock } from '../../src/auth/components';
import { useAuth } from '../../src/auth/AuthProvider';
import { usernameError } from '../../src/auth/validation';
export default function AccountHelp() {
  const { kind } = useLocalSearchParams<{ kind?: string }>();
  const reset = kind === 'password';
  const { service } = useAuth();
  const [username, setUsername] = useState(''), [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const lock = useRequestLock();
  async function submit() {
    if (lock.current) return;
    lock.current = true; setBusy(true); setMessage('');
    try { if (reset) await service.resetPassword(username.trim()); else await service.findUsername(); setMessage('안내 요청을 보냈어요.'); }
    catch (cause) { setMessage(cause instanceof Error ? cause.message : '아직 연결되지 않은 기능이에요.'); }
    finally { lock.current = false; setBusy(false); }
  }
  return <AuthPage fallback="/login"><AppText weight="bold" style={a.title}>{reset ? '비밀번호 재설정' : '아이디 찾기'}</AppText>
    <AppText style={a.subtitle}>계정 확인 서비스가 연결되면 이용할 수 있어요.</AppText>
    {reset && <Field label="아이디" placeholder="가입한 아이디" value={username} onChangeText={setUsername} autoCapitalize="none" autoCorrect={false} />}
    <View style={{ gap: 12 }}><AuthButton title={reset ? '재설정 안내 요청' : '아이디 찾기'} onPress={submit} busy={busy} disabled={reset && !!usernameError(username)} /><RequestMessage>{message}</RequestMessage></View>
  </AuthPage>;
}
