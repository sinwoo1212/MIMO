import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { AppText, EmptyState, Icon, Screen, SectionTitle, Touch } from '../../src/components/ui';
import { useApp } from '../../src/data/AppProvider';
import { colors } from '../../src/theme';
import { useFriends } from '../../src/friends/FriendProvider';
import { FriendAddButton, FriendStrip, SocialStatus } from '../../src/friends/components';
import { useSocialFocus } from '../../src/friends/useSocialFocus';

export default function HomeScreen() {
  const { friends, discoveries, sharedLinks } = useApp();
  const social = useFriends();
  useSocialFocus();
  const pendingRequests = social.notices.filter(notice => notice.status === 'pending').length;
  return <Screen action={<Touch accessibilityLabel={pendingRequests ? `알림, 받은 친구 요청 ${pendingRequests}개` : '알림'} onPress={() => router.push('/notifications')} style={s.bell}><Icon name="bell" />{pendingRequests > 0 && <View style={s.badge}><AppText style={s.badgeText}>{pendingRequests > 99 ? '99+' : pendingRequests}</AppText></View>}</Touch>}>
    <Touch accessibilityLabel="검색으로 이동" onPress={() => router.navigate('/search')} style={s.search}>
      <Icon name="search" /><AppText weight="medium" style={{ fontSize: 16, lineHeight: 22.4, color: colors.muted }}>어떤게 궁금해?</AppText>
    </Touch>
    <View style={s.section}>
      <SectionTitle title="나의 친구" action="친구 관리" onPress={() => router.push('/friends')} />
      <SocialStatus ready={social.ready} refreshing={social.refreshing} error={social.error} retry={() => void social.refresh()} />
      {friends.length > 0 ? <FriendStrip friends={friends} /> : social.ready && !social.error ? <View style={s.friendRow}>
        <View style={{ flex: 1, gap: 6 }}><AppText weight="medium">아직 추가한 친구가 없어요.</AppText><AppText style={s.description}>친구를 초대하고 취향을 나눠보세요.</AppText></View>
        <FriendAddButton />
      </View> : <FriendAddButton />}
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
  badge: { position: 'absolute', top: 0, right: 0, minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 4, backgroundColor: colors.text, alignItems: 'center', justifyContent: 'center' },
  badgeText: { color: colors.surface, fontSize: 10, lineHeight: 14 },
  search: { flexDirection: 'row', justifyContent: 'flex-start', gap: 10, paddingHorizontal: 16, paddingVertical: 17, backgroundColor: colors.surface, borderRadius: 20 },
  section: { gap: 10 },
  friendRow: { minHeight: 88, flexDirection: 'row', alignItems: 'center', gap: 10 },
  description: { fontSize: 12, lineHeight: 18, color: colors.muted },
});
