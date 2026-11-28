import { useCallback, useEffect, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { AppState, Linking, PermissionsAndroid, Platform, View } from 'react-native';
import { copiedLink } from '../data/copiedLink';
import { overlayShare } from '../data/overlayShare';
import { AppText, Button, styles } from './ui';

export function LinkCopySettings() {
  const [enabled, setEnabled] = useState(false);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [overlay, setOverlay] = useState({ enabled: false, granted: false });
  const refresh = useCallback(() => {
    void copiedLink?.isEnabled().then(setEnabled).catch(() => undefined);
    void overlayShare?.status().then(setOverlay).catch(() => undefined);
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

  async function configureOverlay() {
    if (!overlayShare) return;
    setBusy(true); setMessage('');
    try {
      if (!overlay.granted) await overlayShare.openSettings();
      else await overlayShare.setEnabled(!overlay.enabled);
      refresh();
    } catch { setMessage('다른 앱 위에 표시 설정을 열지 못했어요.'); }
    finally { setBusy(false); }
  }

  return <View style={styles.card}>
    <AppText weight="bold">링크 복사 알림 · {enabled ? '켜짐' : '꺼짐'}</AppText>
    <AppText>접근성을 허용하면 토스트와 팝업의 링크 복사 완료 문구를 확인해요. 팝업 확인을 위해 화면의 접근성 텍스트를 읽으며 화면 내용은 저장하거나 전송하지 않아요. 화면 위 공유를 켜면 MIMO로 돌아오지 않고 친구·태그·메모를 선택해 보낼 수 있어요.</AppText>
    <Button title="접근성 설정 열기" secondary disabled={busy} onPress={() => { void openSetup(); }} />
    {overlayShare ? <>
      <AppText weight="bold">화면 위 공유 · {overlay.enabled && overlay.granted ? '켜짐' : '꺼짐'}</AppText>
      <AppText>복사 감지로 창을 띄우려면 ‘다른 앱 위에 표시’를 허용해 주세요. 로그인 갱신이 필요할 때는 MIMO를 한 번 열어 주세요.</AppText>
      <Button title={!overlay.granted ? '다른 앱 위에 표시 허용' : overlay.enabled ? '화면 위 공유 끄기' : '화면 위 공유 켜기'} secondary disabled={busy} onPress={() => { void configureOverlay(); }} />
      {overlay.enabled && overlay.granted && <Button title="공유 창 열어보기" secondary disabled={busy} onPress={() => {
        void overlayShare?.preview().then(opened => { if (!opened) setMessage('공유 창을 열지 못했어요. 권한을 다시 확인해 주세요.'); })
          .catch(() => setMessage('공유 창을 열지 못했어요. 권한을 다시 확인해 주세요.'));
      }} />}
    </> : <AppText>화면 위 공유를 사용하려면 최신 Android 개발 빌드가 필요해요.</AppText>}
    {!!message && <AppText accessibilityLiveRegion="polite">{message}</AppText>}
  </View>;
}
