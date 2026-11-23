import { router, useLocalSearchParams } from 'expo-router';
import { AppText } from '../../src/components/ui';
import { AuthButton, AuthPage, a } from '../../src/auth/components';
export default function VerifyEmail() {
  const { email } = useLocalSearchParams<{ email?: string }>();
  return <AuthPage fallback="/login"><AppText weight="bold" style={a.title}>이메일을 확인해주세요</AppText><AppText style={a.subtitle}>{email ? `${email}\n` : ''}이메일 인증을 완료한 뒤 로그인해주세요.</AppText><AuthButton title="로그인으로 돌아가기" onPress={() => router.replace('/login')} /></AuthPage>;
}
