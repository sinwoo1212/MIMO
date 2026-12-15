import { Alert, Linking, Platform } from 'react-native';

export function openExternalLink(url: string, confirm: boolean) {
  const launch = () => { Linking.openURL(url).catch(() => Alert.alert('링크를 열 수 없어요', '잠시 후 다시 시도해주세요.')); };
  if (!confirm) { launch(); return; }
  if (Platform.OS === 'web') {
    if (window.confirm(`외부 브라우저에서 링크를 열까요?\n${url}`)) launch();
    return;
  }
  Alert.alert('외부 링크 열기', url, [{ text: '취소', style: 'cancel' }, { text: '열기', onPress: launch }]);
}
