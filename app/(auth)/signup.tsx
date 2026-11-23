import { useRef, useState } from 'react';
import { router } from 'expo-router';
import { Keyboard, TextInput, View } from 'react-native';
import { AppText } from '../../src/components/ui';
import { AuthButton, AuthPage, Field, RequestMessage, a, useRequestLock } from '../../src/auth/components';
import { useAuth } from '../../src/auth/AuthProvider';
import { hasErrors, signupErrors } from '../../src/auth/validation';

export default function Signup() {
  const auth = useAuth();
  const [nickname, setNickname] = useState(''), [username, setUsername] = useState(''), [password, setPassword] = useState(''), [confirm, setConfirm] = useState('');
  const [shown, setShown] = useState(false), [confirmShown, setConfirmShown] = useState(false);
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false), [message, setMessage] = useState('');
  const usernameRef = useRef<TextInput>(null), passwordRef = useRef<TextInput>(null), confirmRef = useRef<TextInput>(null);
  const lock = useRequestLock();
  const errors = signupErrors(nickname, username, password, confirm);
  function blur(key: string) { setTouched(value => ({ ...value, [key]: true })); }
  async function submit() {
    if (lock.current) return;
    setTouched({ nickname: true, username: true, password: true, confirm: true });
    if (hasErrors(errors)) return;
    lock.current = true; setBusy(true); setMessage(''); Keyboard.dismiss();
    try {
      const result = await auth.service.signUp({ nickname: nickname.trim(), username: username.trim(), password });
      setPassword(''); setConfirm('');
      if (result.kind === 'authenticated') { auth.acceptSession(result.session); router.replace('/home'); }
      else router.replace({ pathname: '/verify-email', params: { email: result.email } });
    } catch (cause) { setMessage(cause instanceof Error ? cause.message : '가입하지 못했어요. 다시 시도해주세요.'); }
    finally { lock.current = false; setBusy(false); }
  }
  return <AuthPage signup fallback="/login" footer={<View style={{ gap: 12 }}><RequestMessage>{message}</RequestMessage><AuthButton title="동의하고 가입하기" onPress={submit} disabled={hasErrors(errors)} busy={busy} /></View>}>
    <View style={{ gap: 8 }}><AppText weight="bold" style={a.title}>회원가입</AppText><AppText style={a.subtitle}>나와 우리의 취향을 모으는 첫걸음.</AppText></View>
    <View style={{ gap: 12 }}>
      <Field compact label="닉네임" placeholder="사용할 닉네임을 입력해 주세요" value={nickname} onChangeText={setNickname} onBlur={() => blur('nickname')} error={touched.nickname ? errors.nickname : ''} autoComplete="nickname" returnKeyType="next" onSubmitEditing={() => usernameRef.current?.focus()} blurOnSubmit={false} editable={!busy} />
      <Field compact inputRef={usernameRef} label="아이디" placeholder="사용할 아이디를 입력해 주세요" value={username} onChangeText={setUsername} onBlur={() => blur('username')} error={touched.username ? errors.username : ''} autoCapitalize="none" autoCorrect={false} autoComplete="username" textContentType="username" returnKeyType="next" onSubmitEditing={() => passwordRef.current?.focus()} blurOnSubmit={false} editable={!busy} />
      <Field compact inputRef={passwordRef} label="비밀번호" placeholder="비밀번호를 입력해 주세요" value={password} onChangeText={setPassword} onBlur={() => blur('password')} error={touched.password ? errors.password : ''} hint="6자 이상 입력해주세요 (문자 조합 제한 없음)" secureTextEntry={!shown} shown={shown} onToggle={() => setShown(v => !v)} autoCapitalize="none" autoCorrect={false} autoComplete="new-password" textContentType="newPassword" returnKeyType="next" onSubmitEditing={() => confirmRef.current?.focus()} blurOnSubmit={false} editable={!busy} />
      <Field compact inputRef={confirmRef} label="비밀번호 확인" placeholder="비밀번호를 다시 입력해 주세요" value={confirm} onChangeText={setConfirm} onBlur={() => blur('confirm')} error={touched.confirm ? errors.confirm : ''} secureTextEntry={!confirmShown} shown={confirmShown} onToggle={() => setConfirmShown(v => !v)} autoCapitalize="none" autoCorrect={false} autoComplete="new-password" textContentType="newPassword" returnKeyType="done" onSubmitEditing={submit} editable={!busy} />
    </View>
  </AuthPage>;
}
