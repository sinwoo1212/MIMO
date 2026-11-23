import { router, usePathname } from 'expo-router';
import { View, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppText, Icon, Touch } from './ui';
import { colors } from '../theme';

const tabs = [
  { title: '홈', path: '/home', icon: 'home' },
  { title: '검색', path: '/search', icon: 'searchTab' },
  { title: '저장', path: '/save', icon: 'save' },
  { title: '채팅', path: '/chat', icon: 'chat' },
  { title: 'MY', path: '/my', icon: 'user' },
] as const;
export function BottomTabBar() {
  const insets = useSafeAreaInsets();
  const pathname = usePathname();
  return <View accessibilityRole="tablist" style={[s.bar, { paddingBottom: Math.max(insets.bottom, 8), paddingLeft: Math.max(insets.left, 16), paddingRight: Math.max(insets.right, 16) }]}>
    {tabs.map(tab => {
      const active = pathname === tab.path;
      const save = tab.path === '/save';
      return <Touch key={tab.path} accessibilityRole={save ? 'button' : 'tab'} accessibilityLabel={save ? '링크 저장' : `${tab.title} 탭`} accessibilityState={{ selected: active }}
        onPress={() => save ? router.push('/save') : router.navigate(tab.path)} style={s.item}>
        <View style={s.iconSlot}>{save ? <View style={s.save}><Icon name="save" /></View> : <Icon name={tab.icon} tint={active ? colors.text : colors.inactive} />}</View>
        <AppText weight={active ? 'bold' : 'medium'} style={{ fontSize: 10, lineHeight: 14, color: active ? colors.text : colors.muted }}>{tab.title}</AppText>
      </Touch>;
    })}
  </View>;
}
const s = StyleSheet.create({
  bar: { backgroundColor: colors.surface, flexDirection: 'row', justifyContent: 'space-between', paddingTop: 7 },
  item: { width: 56, minHeight: 48, gap: 3 },
  iconSlot: { height: 30, justifyContent: 'center', alignItems: 'center' },
  save: { width: 40, height: 30, backgroundColor: colors.black, borderRadius: 12, justifyContent: 'center', alignItems: 'center' },
});
