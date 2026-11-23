import { Alert, Linking, Platform, View } from 'react-native';
import type { SavedLink } from '../data/model';
import { useApp } from '../data/AppProvider';
import { AppText, Touch, styles } from './ui';
import { colors } from '../theme';

export function LinkList({ links }: { links: SavedLink[] }) {
  const { data } = useApp();
  function open(link: SavedLink) {
    const launch = () => { Linking.openURL(link.url).catch(() => Alert.alert('링크를 열 수 없어요', '잠시 후 다시 시도해주세요.')); };
    if (!data.settings.confirmExternalLinks) { launch(); return; }
    if (Platform.OS === 'web') { if (window.confirm(`외부 브라우저에서 링크를 열까요?\n${link.url}`)) launch(); }
    else Alert.alert('외부 링크 열기', link.url, [{ text: '취소', style: 'cancel' }, { text: '열기', onPress: launch }]);
  }
  return <View style={{ gap: 12 }}>{links.map(link => <Touch key={link.id} accessibilityLabel={`${link.title} 링크 열기`} onPress={() => open(link)} style={[styles.card, { alignItems: 'stretch' }]}>
    <AppText weight="semibold" numberOfLines={2} style={{ fontSize: 16, lineHeight: 23 }}>{link.title}</AppText>
    <AppText numberOfLines={2} style={{ color: colors.muted, fontSize: 12 }}>{link.url}</AppText>
    <AppText style={{ color: colors.muted, fontSize: 11 }}>{new Date(link.createdAt).toLocaleDateString('ko-KR')} 저장</AppText>
  </Touch>)}</View>;
}
