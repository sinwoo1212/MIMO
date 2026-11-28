import { useState } from 'react';
import { router } from 'expo-router';
import { Switch, TextInput, View } from 'react-native';
import { AppText, Button, Icon, Screen, styles } from '../../src/components/ui';
import { LinkCopySettings } from '../../src/components/LinkCopySettings';
import { KakaoLinkSettings } from '../../src/components/KakaoLinkSettings';
import { useApp } from '../../src/data/AppProvider';
import { useAuth } from '../../src/auth/AuthProvider';
import { colors } from '../../src/theme';

export default function MyScreen() {
  const { data, setName, setConfirmExternalLinks } = useApp();
  const auth = useAuth();
  const displayName = auth.session?.nickname || data.profile.displayName;
  const [name, updateName] = useState(displayName);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  async function commitName() {
    setBusy(true); setMessage('');
    try { if (auth.service.updateNickname) await auth.service.updateNickname(name); else await setName(name); setMessage('이름을 저장했어요.'); } catch { setMessage('저장하지 못했어요. 다시 시도해주세요.'); } finally { setBusy(false); }
  }
  async function toggle(value: boolean) {
    setBusy(true); setMessage('');
    try { await setConfirmExternalLinks(value); } catch { setMessage('설정을 저장하지 못했어요.'); } finally { setBusy(false); }
  }
  return <Screen title="MY">
    <View style={styles.card}>
      <Icon name="user" tint={colors.text} />
      <AppText weight="bold" style={{ fontSize: 18 }}>{displayName || '프로필을 설정해주세요'}</AppText>
      <AppText style={{ color: colors.muted, fontSize: 12 }}>{auth.session?.username ? `아이디: ${auth.session.username}` : '내 프로필 정보예요.'}</AppText>
      <AppText style={styles.label}>이름</AppText>
      <TextInput accessibilityLabel="프로필 이름" placeholder="이름을 입력해주세요" placeholderTextColor={colors.muted} value={name} onChangeText={updateName} maxLength={30} style={styles.input} />
      <Button title={busy ? '저장 중…' : '이름 저장'} disabled={busy || !name.trim() || name.trim() === displayName} onPress={commitName} />
      {message ? <AppText accessibilityLiveRegion="polite">{message}</AppText> : null}
    </View>
    <Button secondary title={`저장한 링크 ${data.links.length}개 보기`} onPress={() => router.push('/saved')} />
    <View style={styles.card}>
      <AppText weight="bold">기본 설정</AppText>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <AppText style={{ flex: 1 }}>외부 링크 열기 전 확인</AppText>
        <Switch accessibilityLabel="외부 링크 열기 전 확인" value={data.settings.confirmExternalLinks} onValueChange={toggle} disabled={busy} trackColor={{ false: colors.line, true: colors.text }} />
      </View>
    </View>
    <KakaoLinkSettings key={auth.session?.userId} />
    <LinkCopySettings />
    <Button secondary title="로그아웃" disabled={busy} onPress={async () => {
      if (busy) return;
      setBusy(true); setMessage('');
      try { await auth.signOut(); } catch { setMessage('로그아웃하지 못했어요. 다시 시도해주세요.'); setBusy(false); }
    }} />
  </Screen>;
}
