import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { useAuth } from '../../src/auth/AuthProvider';
import { AppText, Icon, Screen, SectionTitle, Touch } from '../../src/components/ui';
import { useApp } from '../../src/data/AppProvider';
import { useFriends } from '../../src/friends/FriendProvider';
import { FriendAddButton, FriendStrip, SocialStatus } from '../../src/friends/components';
import { useSocialFocus } from '../../src/friends/useSocialFocus';
import { NearbyContent } from '../../src/memory/NearbyPlaces';
import { useNearbyWishes } from '../../src/memory/useNearbyWishes';
import { defaultNearbyRadius, homeNearbyLimit } from '../../src/data/nearby';
import { colors } from '../../src/theme';
import { TasteRecommendations } from '../../src/memory/TasteRecommendations';
import { useTasteRecommendations } from '../../src/memory/useTasteRecommendations';


export default function HomeScreen() {
  const { session } = useAuth();
  return session ? <AccountHome key={session.userId} userId={session.userId} /> : null;
}

function AccountHome({ userId }: { userId: string }) {
  const { friends } = useApp();
  const social = useFriends();
  const nearby = useNearbyWishes(userId, defaultNearbyRadius, homeNearbyLimit);
  const recommendation = useTasteRecommendations(userId, nearby.coords);
  useSocialFocus();
  const pendingRequests = social.notices.filter(notice => notice.status === 'pending').length;
  return <Screen headerHeight={69} action={<Touch accessibilityLabel={pendingRequests ? `알림, 받은 친구 요청 ${pendingRequests}개` : '알림'} onPress={() => router.push('/notifications')} style={s.bell}><Icon name="bell" />{pendingRequests > 0 && <View style={s.badge}><AppText style={s.badgeText}>{pendingRequests > 99 ? '99+' : pendingRequests}</AppText></View>}</Touch>}>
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
      <SectionTitle title="주변에서 발견한 것들" action="모두 보기" onPress={() => router.push('/nearby')} />
      <NearbyContent nearby={nearby} widen={() => router.push({ pathname: '/nearby', params: { radius: '10' } })} />
    </View>
    <TasteRecommendations recommendation={recommendation} enableLocation={nearby.status === 'permission' || nearby.status === 'disabled' ? nearby.enable : undefined} />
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
