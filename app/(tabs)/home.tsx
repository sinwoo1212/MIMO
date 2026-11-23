import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { AppText, EmptyState, Icon, Screen, SectionTitle, Touch } from '../../src/components/ui';
import { useApp } from '../../src/data/AppProvider';
import { colors } from '../../src/theme';

export default function HomeScreen() {
  const { friends, discoveries, sharedLinks } = useApp();
  return <Screen action={<Touch accessibilityLabel="알림" onPress={() => router.push('/notifications')} style={s.bell}><Icon name="bell" /></Touch>}>
    <Touch accessibilityLabel="검색으로 이동" onPress={() => router.navigate('/search')} style={s.search}>
      <Icon name="search" /><AppText weight="medium" style={{ fontSize: 16, lineHeight: 22.4, color: colors.muted }}>어떤게 궁금해?</AppText>
    </Touch>
    <View style={s.section}>
      <SectionTitle title="나의 친구" action="친구 관리" onPress={() => router.push('/friends')} />
      {friends.length === 0 ? <View style={s.friendRow}>
        <View style={{ flex: 1, gap: 6 }}><AppText weight="medium">아직 추가한 친구가 없어요.</AppText><AppText style={s.description}>친구를 초대하고 취향을 나눠보세요.</AppText></View>
        <Touch accessibilityLabel="친구 초대" onPress={() => router.push('/invite')} style={{ gap: 6, width: 58 }}><View style={s.invite}><Icon name="plus" /></View><AppText weight="medium" style={{ fontSize: 12, lineHeight: 17 }}>초대</AppText></Touch>
      </View> : <View style={{ gap: 10 }}>{friends.map(friend => <AppText key={friend.id}>{friend.name}</AppText>)}</View>}
    </View>
    <View style={[s.section, { gap: 12 }]}>
      <SectionTitle title="주변에서 발견한 것들" action="모두 보기" onPress={() => router.push('/saved')} />
      {discoveries.length === 0 ? <EmptyState large title="아직 발견한 기록이 없어요." description="마음에 드는 링크를 저장해보세요." /> : discoveries.map(item => <AppText key={item.id}>{item.title}</AppText>)}
    </View>
    <View style={s.section}>
      <SectionTitle title="최근에 오간 링크" />
      {sharedLinks.length === 0 ? <EmptyState title="아직 주고받은 링크가 없어요." description="친구와 링크를 공유하면 여기에 모여요." /> : sharedLinks.map(item => <AppText key={item.id}>{item.title}</AppText>)}
    </View>
  </Screen>;
}
const s = StyleSheet.create({
  bell: { marginRight: -11 },
  search: { flexDirection: 'row', justifyContent: 'flex-start', gap: 10, paddingHorizontal: 16, paddingVertical: 17, backgroundColor: colors.surface, borderRadius: 20 },
  section: { gap: 10 },
  friendRow: { minHeight: 88, flexDirection: 'row', alignItems: 'center', gap: 10 },
  invite: { width: 52, height: 52, borderRadius: 26, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  description: { fontSize: 12, lineHeight: 18, color: colors.muted },
});
