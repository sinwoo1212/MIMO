import { useRef, useState } from 'react';
import { router } from 'expo-router';
import { Keyboard, TextInput, View } from 'react-native';
import { AppText, Touch } from '../../src/components/ui';
import { AuthButton, AuthPage, Field, RequestMessage, a, useRequestLock } from '../../src/auth/components';
import { useAuth } from '../../src/auth/AuthProvider';
import { hasErrors, loginErrors } from '../../src/auth/validation';

export default function Login() {
  const auth = useAuth();
  const [username, setUsername] = useState(''), [password, setPassword] = useState('');
  const [touched, setTouched] = useState({ username: false, password: false });
  const [busy, setBusy] = useState(false), [message, setMessage] = useState('');
  const lock = useRequestLock();
  const passwordRef = useRef<TextInput>(null);
  const errors = loginErrors(username, password);
  async function submit(kakao = false) {
    if (lock.current) return;
    if (!kakao && hasErrors(errors)) { setTouched({ username: true, password: true }); return; }
    lock.current = true; setBusy(true); setMessage(''); Keyboard.dismiss();
    try {
      if (kakao) { await auth.service.startKakao(); return; }
      const session = await auth.service.signIn({ username: username.trim(), password });
      auth.acceptSession(session); setPassword(''); router.replace('/home');
    } catch (cause) { setMessage(cause instanceof Error ? cause.message : '로그인하지 못했어요. 다시 시도해주세요.'); }
    finally { lock.current = false; setBusy(false); }
  }
  return <AuthPage footer={<View style={{ flexDirection: 'row', gap: 8, justifyContent: 'center', alignItems: 'center', paddingVertical: 8 }}><AppText style={{ color: '#626773' }}>아직 계정이 없나요?</AppText><Touch accessibilityLabel="회원가입" disabled={busy} onPress={() => router.navigate('/signup')}><AppText weight="semibold">회원가입</AppText></Touch></View>}>
    <View style={{ gap: 8 }}><AppText weight="bold" style={a.title}>다시 만나 반가워요</AppText><AppText style={a.subtitle}>저장해 둔 취향을 이어서 만나보세요.</AppText></View>
    <View style={{ gap: 20 }}>
      <View style={{ gap: 16 }}>
        <Field label="아이디" placeholder="아이디를 입력해 주세요" value={username} onChangeText={setUsername} autoCapitalize="none" autoCorrect={false} autoComplete="username" textContentType="username" returnKeyType="next" blurOnSubmit={false} onSubmitEditing={() => passwordRef.current?.focus()} onBlur={() => setTouched(t => ({ ...t, username: true }))} error={touched.username ? errors.username : ''} editable={!busy} />
        <Field inputRef={passwordRef} label="비밀번호" placeholder="비밀번호를 입력해 주세요" value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none" autoCorrect={false} autoComplete="current-password" textContentType="password" returnKeyType="done" onSubmitEditing={() => submit()} onBlur={() => setTouched(t => ({ ...t, password: true }))} error={touched.password ? errors.password : ''} editable={!busy} />
      </View>
      <RequestMessage>{message}</RequestMessage>
      <AuthButton title="로그인" onPress={() => submit()} busy={busy} disabled={hasErrors(errors)} />
      <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 12, alignItems: 'center' }}>
        <Touch accessibilityLabel="아이디 찾기" onPress={() => router.push('/help?kind=username')} disabled={busy}><AppText weight="medium" style={{ fontSize: 13, color: '#626773' }}>아이디 찾기</AppText></Touch>
        <AppText style={{ color: '#737781' }}>·</AppText>
        <Touch accessibilityLabel="비밀번호 재설정" onPress={() => router.push('/help?kind=password')} disabled={busy}><AppText weight="medium" style={{ fontSize: 13, color: '#626773' }}>비밀번호 재설정</AppText></Touch>
      </View>
    </View>
    <View style={{ gap: 18 }}>
      <View style={{ flexDirection: 'row', gap: 14, alignItems: 'center' }}><View style={{ flex: 1, height: 1, backgroundColor: '#E2E3E8' }} /><AppText style={{ color: '#737781', fontSize: 12 }}>또는</AppText><View style={{ flex: 1, height: 1, backgroundColor: '#E2E3E8' }} /></View>
      <AuthButton title="카카오로 시작하기" variant="kakao" onPress={() => submit(true)} disabled={busy} />
    </View>
  </AuthPage>;
}
