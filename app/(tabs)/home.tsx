import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { useAuth } from '../../src/auth/AuthProvider';
import type { RecentSharedMemory } from '../../src/chat/types';
import { useRecentMemories } from '../../src/chat/useRecentMemories';
import { AppText, EmptyState, Icon, Loading, Screen, SectionTitle, Touch } from '../../src/components/ui';
import { useApp } from '../../src/data/AppProvider';
import { previewThumbnail } from '../../src/data/linkMetadata';
import type { SavedLink } from '../../src/data/model';
import { useFriends } from '../../src/friends/FriendProvider';
import { FriendAddButton, FriendStrip, SocialStatus } from '../../src/friends/components';
import { useSocialFocus } from '../../src/friends/useSocialFocus';
import { MemoryPhoto } from '../../src/memory/components';
import { useMemoryFlow } from '../../src/memory/MemoryFlowProvider';
import { colors, radii } from '../../src/theme';

const bookmarkIcon = require('../../assets/figma/home-empty-bookmark.svg');
const chatIcon = require('../../assets/figma/home-empty-chat.svg');
const memoryDate = new Intl.DateTimeFormat('ko-KR', { month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' });

export default function HomeScreen() {
  const { session } = useAuth();
  return session ? <AccountHome key={session.userId} userId={session.userId} /> : null;
}

function AccountHome({ userId }: { userId: string }) {
  const { friends, data, ready, loadError, retry } = useApp();
  const social = useFriends();
  const recent = useRecentMemories();
  const { select } = useMemoryFlow();
  useSocialFocus();
  const pendingRequests = social.notices.filter(notice => notice.status === 'pending').length;
  const saved = useMemo(() => [...data.links].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)).slice(0, 2), [data.links]);
  const hasSaved = ready && !loadError && saved.length > 0;
  const latestShare = recent.rows?.[0];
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
      <SectionTitle title="주변에서 발견한 것들" action={hasSaved ? '모두 보기' : undefined} onPress={() => router.push('/saved')} />
      {loadError ? <LoadError title="저장한 링크를 불러오지 못했어요." onRetry={retry} />
        : !ready ? <Loading />
        : hasSaved ? <View style={s.discoveryGrid}>
          {saved.map(memory => <View key={memory.id} style={s.discoveryColumn}>
            <DiscoveryCard memory={memory} onPress={() => {
              select({ memory });
              router.push('/memory');
            }} />
          </View>)}
          {saved.length === 1 && <View style={s.discoveryColumn} />}
        </View>
        : <DiscoveryEmptyCard />}
    </View>
    <View style={s.section}>
      <SectionTitle title="최근에 오간 링크" />
      {!!recent.error && <LoadError title={recent.error} onRetry={recent.retry} />}
      {latestShare ? <RecentMemory key={latestShare.id} item={latestShare} sent={latestShare.sender_id === userId} />
        : !recent.error && (recent.rows === undefined ? <Loading /> : <RecentEmptyCard />)}
    </View>
  </Screen>;
}

function DiscoveryCard({ memory, onPress }: { memory: SavedLink; onPress(): void }) {
  const date = memoryDate.format(new Date(memory.createdAt));
  return <Touch accessibilityLabel={`${memory.title}, 저장 ${date}, 기억 상세 열기`} onPress={onPress}
    style={s.discoveryCard}>
    <AppText weight="medium" numberOfLines={1} style={s.discoveryCaption}>{memory.source}</AppText>
    <AppText weight="bold" numberOfLines={2} style={s.discoveryTitle}>{memory.title}</AppText>
    <MemoryPhoto url={memory.thumbnailUrl} style={s.discoveryPhoto} />
    <AppText numberOfLines={1} style={s.discoveryCaption}>저장 · {date}</AppText>
  </Touch>;
}

function DiscoveryEmptyCard() {
  return <View style={[s.emptyCard, s.discoveryEmpty]}>
    <View style={[s.iconBadge, s.bookmarkBadge]}>
      <Image source={bookmarkIcon} style={s.bookmarkIcon} contentFit="contain" accessible={false} />
    </View>
    <View style={s.emptyCopy}>
      <AppText weight="semibold" style={s.emptyTitle}>첫 기억을 남겨보세요</AppText>
      <AppText style={s.emptyDescription}>마음에 드는 링크를 저장해 두면 언제든 다시 볼 수 있어요.</AppText>
    </View>
    <Touch hitSlop={5} onPress={() => router.push('/save')} style={[s.emptyAction, s.saveAction]}>
      <AppText weight="medium" style={[s.actionLabel, s.saveLabel]}>링크 저장하기</AppText>
    </Touch>
  </View>;
}

function RecentEmptyCard() {
  return <View style={[s.emptyCard, s.recentEmpty]}>
    <View style={s.recentPrompt}>
      <View style={[s.iconBadge, s.chatBadge]}>
        <Image source={chatIcon} style={s.chatIcon} contentFit="contain" accessible={false} />
      </View>
      <AppText weight="semibold" style={s.recentPromptText}>아직 주고받은 링크가 없어요</AppText>
    </View>
    <Touch hitSlop={5} onPress={() => router.push({ pathname: '/save', params: { intent: 'share' } })} style={[s.emptyAction, s.shareAction]}>
      <AppText weight="medium" style={s.actionLabel}>친구에게 보내기</AppText>
    </Touch>
  </View>;
}

function RecentMemory({ item, sent }: { item: RecentSharedMemory; sent: boolean }) {
  const peer = item.peer_name || '친구';
  const activity = `${peer}${sent ? '에게 보냄' : '에게 받음'} · ${memoryDate.format(new Date(item.created_at))}`;
  return <Touch accessibilityLabel={`${item.link_data.title}, ${activity}, 기억 상세 열기`} style={s.recentRow}
    onPress={() => router.push({ pathname: '/memory', params: { sharedMemoryId: item.id } })}>
    <MemoryPhoto url={previewThumbnail(item.link_data.thumbnailUrl)} style={s.recentPhoto} />
    <View style={s.recentInfo}>
      <AppText weight="semibold" numberOfLines={1}>{item.link_data.title}</AppText>
      <AppText numberOfLines={1} style={s.recentCaption}>{activity}</AppText>
    </View>
  </Touch>;
}

function LoadError({ title, onRetry }: { title: string; onRetry(): void }) {
  return <EmptyState title={title}>
    <Touch onPress={onRetry}><AppText weight="semibold">다시 시도</AppText></Touch>
  </EmptyState>;
}

const s = StyleSheet.create({
  bell: { marginRight: -11 },
  badge: { position: 'absolute', top: 0, right: 0, minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 4, backgroundColor: colors.text, alignItems: 'center', justifyContent: 'center' },
  badgeText: { color: colors.surface, fontSize: 10, lineHeight: 14 },
  search: { flexDirection: 'row', justifyContent: 'flex-start', gap: 10, paddingHorizontal: 16, paddingVertical: 17, backgroundColor: colors.surface, borderRadius: 20 },
  section: { gap: 10 },
  friendRow: { minHeight: 88, flexDirection: 'row', alignItems: 'center', gap: 10 },
  description: { fontSize: 12, lineHeight: 18, color: colors.muted },
  discoveryGrid: { flexDirection: 'row', alignItems: 'stretch', gap: 16 },
  discoveryColumn: { flex: 1, minWidth: 0 },
  discoveryCard: { flex: 1, alignItems: 'stretch', justifyContent: 'flex-start', gap: 10, padding: 14, borderRadius: radii.card,
    backgroundColor: colors.surface, boxShadow: '0px 3px 6px rgba(0, 0, 0, 0.05)' },
  discoveryTitle: { minHeight: 50.4, fontSize: 18, lineHeight: 25.2 },
  discoveryPhoto: { aspectRatio: 136 / 106, borderRadius: radii.small },
  discoveryCaption: { fontSize: 10, lineHeight: 14, color: '#73777E' },
  emptyCard: { backgroundColor: colors.surface, paddingHorizontal: 16 },
  discoveryEmpty: { paddingVertical: 16, gap: 12, borderRadius: radii.card },
  recentEmpty: { paddingVertical: 12, gap: 8, borderRadius: 24 },
  iconBadge: { width: 42, height: 42, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background },
  bookmarkBadge: { borderRadius: 14 },
  chatBadge: { borderRadius: 12 },
  bookmarkIcon: { width: 20, height: 20 },
  chatIcon: { width: 24, height: 24 },
  emptyCopy: { gap: 4 },
  emptyTitle: { fontSize: 16, lineHeight: 22.4 },
  emptyDescription: { fontSize: 13, lineHeight: 18.2, color: '#737880' },
  emptyAction: { alignSelf: 'flex-start', minWidth: 120, minHeight: 35, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 7 },
  actionLabel: { fontSize: 14, lineHeight: 19.6 },
  saveAction: { backgroundColor: colors.text },
  saveLabel: { color: colors.surface },
  shareAction: { backgroundColor: colors.background },
  recentPrompt: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  recentPromptText: { flex: 1, lineHeight: 19.6 },
  recentRow: { flexDirection: 'row', justifyContent: 'flex-start', gap: 10, minHeight: 52 },
  recentPhoto: { width: 52, height: 52, borderRadius: radii.small },
  recentInfo: { flex: 1, gap: 3 },
  recentCaption: { fontSize: 12, lineHeight: 17, color: colors.muted },
});
