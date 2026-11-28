import { useCallback, useEffect, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { AppState, Linking, PermissionsAndroid, Platform, View } from 'react-native';
import { copiedLink } from '../data/copiedLink';
import { AppText, Button, styles } from './ui';

export function LinkCopySettings() {
  const [enabled, setEnabled] = useState(false);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const refresh = useCallback(() => {
    void copiedLink?.isEnabled().then(setEnabled).catch(() => undefined);
  }, []);
  useFocusEffect(refresh);
  useEffect(() => {
    if (!copiedLink) return;
    const listener = AppState.addEventListener('change', state => { if (state === 'active') refresh(); });
    return () => listener.remove();
  }, [refresh]);
  if (!copiedLink || Platform.OS !== 'android') return null;
  const service = copiedLink;

  async function openSetup() {
    setBusy(true);
    setMessage('');
    try {
      if (Number(Platform.Version) >= 33 && !enabled) {
        const permission = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
        if (permission === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN) {
          setMessage('기기 설정에서 MIMO 알림을 허용한 다음 다시 눌러 주세요.');
          await Linking.openSettings();
          return;
        }
        if (permission !== PermissionsAndroid.RESULTS.GRANTED) {
          setMessage('복사 알림을 받으려면 MIMO 알림을 허용해 주세요.');
          return;
        }
      }
      await service.openSettings();
    } catch {
      setMessage('기기 설정을 열지 못했어요. 설정에서 접근성을 열어 주세요.');
    } finally {
      setBusy(false);
    }
  }

  return <View style={styles.card}>
    <AppText weight="bold">링크 복사 알림 · {enabled ? '켜짐' : '꺼짐'}</AppText>
    <AppText>브라우저나 앱에서 링크 복사 완료 문구가 감지되면 알림을 보내요. 알림을 눌러 MIMO를 열면 복사한 링크를 확인할 수 있어요.</AppText>
    <Button title="접근성 설정 열기" secondary disabled={busy} onPress={() => { void openSetup(); }} />
    {!!message && <AppText accessibilityLiveRegion="polite">{message}</AppText>}
  </View>;
}
