import { Image } from 'expo-image';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { FlatList, Keyboard, Modal, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../../src/auth/AuthProvider';
import { chatService, useChats } from '../../src/chat/ChatProvider';
import { readMessageHistory } from '../../src/chat/sync';
import type { Message } from '../../src/chat/types';
import { AppText, Button, EmptyState, Icon, Loading, Screen, Touch } from '../../src/components/ui';
import { useApp } from '../../src/data/AppProvider';
import { memoryFromShare, searchMemories, sharedMemories, type Memory } from '../../src/data/memorySearch';
import { Avatar } from '../../src/friends/components';
import { useFriends } from '../../src/friends/FriendProvider';
import { useMemoryFlow } from '../../src/memory/MemoryFlowProvider';
import { colors, fonts } from '../../src/theme';

const linkIcon = require('../../assets/figma/save-link.svg');
const dateFormat = new Intl.DateTimeFormat('ko-KR', { month: 'numeric', day: 'numeric' });
type History = { roomId: string; messages?: Message[]; failed?: true };

export default function SearchScreen() {
  const { session } = useAuth();
  const userId = session?.userId ?? '';
  return <AccountSearch key={userId} userId={userId} />;
}

function AccountSearch({ userId }: { userId: string }) {
  const { data, ready, loadError, retry } = useApp();
  const { select } = useMemoryFlow();
  const social = useFriends();
  const chats = useChats();
  const [query, setQuery] = useState('');
  const [friendId, setFriendId] = useState<string>();
  const [showFriends, setShowFriends] = useState(false);
  const [history, setHistory] = useState<History>();
  const [received, setReceived] = useState<Memory[]>();
  const [receivedFailed, setReceivedFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const friend = social.friends.find(profile => profile.id === friendId);
  const chat = chats.chats.find(room => room.peer.id === friend?.id);
  const roomId = chat?.id;
  const lastMessageAt = chat?.lastMessageAt;
  const activeHistory = history?.roomId === roomId ? history : undefined;

  useFocusEffect(useCallback(() => {
    if (!userId || friendId) return;
    const request = new AbortController();
    void chatService.receivedMemories(request.signal)
      .then(rows => {
        if (request.signal.aborted) return;
        setReceived(rows.flatMap(row => memoryFromShare(row, userId) ?? []));
        setReceivedFailed(false);
      })
      .catch(() => { if (!request.signal.aborted) setReceivedFailed(true); });
    return () => request.abort();
  }, [userId, friendId, chats.chats, attempt]));

  useFocusEffect(useCallback(() => {
    if (!roomId) { setHistory(undefined); return; }
    const request = new AbortController();
    setHistory(undefined);
    void readMessageHistory((cursor, signal) => chatService.messages(roomId, cursor, signal), request.signal)
      .then(messages => { if (!request.signal.aborted) setHistory({ roomId, messages }); })
      .catch(() => { if (!request.signal.aborted) setHistory({ roomId, failed: true }); });
    return () => request.abort();
  }, [roomId, lastMessageAt, attempt]));

  const messages = activeHistory?.messages;
  const memories = useMemo(() => friend
    ? sharedMemories(messages ?? [], data.links, userId, friend.id)
    : [...data.links, ...(received ?? [])].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)),
  [friend, messages, data.links, received, userId]);
  const results = useMemo(() => searchMemories(memories, query), [memories, query]);
  const loading = friend ? !chats.ready || (!!roomId && !activeHistory) : (!ready && !loadError) || (!!userId && !received && !receivedFailed);
  const failed = friend ? activeHistory?.failed || (!roomId && !!chats.error) : !!loadError || receivedFailed;
  const insets = useSafeAreaInsets();

  function retrySearch() {
    if (friend && !roomId) { void chats.refresh(); return; }
    if (!friend && loadError) retry();
    setAttempt(value => value + 1);
  }

  function selectFriend(id?: string) {
    setFriendId(id);
    setShowFriends(false);
  }

  return <Screen title="기억 검색" scroll={false} action={
    <Touch accessibilityLabel="친구 선택" accessibilityState={{ expanded: showFriends }} style={s.more}
      onPress={() => { Keyboard.dismiss(); setShowFriends(true); }}>
      <View style={s.dots} accessible={false}>
        {[0, 1, 2].map(dot => <View key={dot} style={s.dot} />)}
      </View>
    </Touch>
  }>
    <FlatList
      data={results}
      keyExtractor={memory => memory.id}
      numColumns={2}
      columnWrapperStyle={s.columns}
      contentContainerStyle={s.content}
      keyboardShouldPersistTaps="handled"
      ListHeaderComponent={<>
        <View style={s.search}>
          <Icon name="search" />
          <TextInput accessibilityLabel="기억 검색어" placeholder="찾고 싶은 기억을 입력해 주세요" placeholderTextColor={colors.muted}
            value={query} onChangeText={setQuery} returnKeyType="search" autoCapitalize="none" autoCorrect={false} style={s.input} />
          {!!query && <Touch accessibilityLabel="검색어 지우기" onPress={() => setQuery('')}><AppText style={s.clear}>×</AppText></Touch>}
        </View>
        <View style={s.banner} accessibilityLiveRegion="polite">
          <AppText weight="semibold">{friend ? friend.name + '님과 공유한 기억' : '저장하고 받은 기억'}</AppText>
          <AppText style={s.bannerCaption}>{friend ? 'MIMO 채팅에서 주고받은 링크를 찾아요.' : '저장한 링크와 친구에게 받은 기억을 찾아요.'}</AppText>
        </View>
        <View style={s.heading}>
          <AppText weight="bold" style={s.headingTitle}>찾은 기억</AppText>
          {!loading && !failed && <AppText style={s.caption}>결과 {results.length}개</AppText>}
        </View>
        {failed && results.length > 0 && <Button title="기억 다시 불러오기" secondary onPress={retrySearch} />}
      </>}
      ListEmptyComponent={loading ? <Loading /> : failed
        ? <EmptyState title="기억을 불러오지 못했어요.">
          <Button title="다시 시도" secondary onPress={retrySearch} />
        </EmptyState>
        : query.trim() || friend
          ? <EmptyState title={query.trim() ? '검색 결과가 없어요.' : '아직 주고받은 링크가 없어요.'}
            description={query.trim() ? '다른 제목, 메모, 출처나 주소로 검색해 보세요.' : 'MIMO 채팅에 링크를 보내면 여기서 찾을 수 있어요.'} />
          : <EmptyState title="아직 저장한 링크가 없어요." description="링크를 저장하면 여기서 검색할 수 있어요.">
            <Button title="첫 링크 저장하기" secondary onPress={() => router.push('/save')} />
          </EmptyState>}
      renderItem={({ item }) => <MemoryCard memory={item} friendName={friend?.name ?? chats.chats.find(chat => chat.id === item.roomId)?.peer.name}
        onPress={() => {
          Keyboard.dismiss();
          if (item.sharedMemoryId) {
            router.push({ pathname: '/memory', params: { sharedMemoryId: item.sharedMemoryId } });
          } else {
            select({ memory: item, peer: friend, roomId });
            router.push('/memory');
          }
        }} />}
    />
    <Modal transparent visible={showFriends} animationType="fade" onRequestClose={() => setShowFriends(false)}>
      <View style={s.modal}>
        <Pressable style={StyleSheet.absoluteFill} onPress={() => setShowFriends(false)} accessible={false} />
        <View accessibilityViewIsModal style={[s.sheet, { paddingBottom: Math.max(24, insets.bottom) }]}>
          <View style={s.sheetHeader}>
            <AppText weight="bold" style={s.headingTitle}>친구 선택</AppText>
            <Touch accessibilityLabel="친구 선택 닫기" onPress={() => setShowFriends(false)}><AppText style={s.clear}>×</AppText></Touch>
          </View>
          <FlatList
            data={social.friends}
            keyExtractor={profile => profile.id}
            ListHeaderComponent={
              <Touch style={s.friendRow} accessibilityState={{ selected: !friend }} onPress={() => selectFriend()}>
                <Icon name="save" /><AppText weight="semibold" style={s.friendName}>전체 기억</AppText>
                {!friend && <AppText style={s.caption}>선택됨</AppText>}
              </Touch>
            }
            ListEmptyComponent={!social.ready ? <Loading /> : social.error
              ? <Button title="친구 목록 다시 불러오기" secondary onPress={() => { void social.refresh(); }} />
              : <AppText style={s.noFriends}>아직 등록된 친구가 없어요.</AppText>}
            renderItem={({ item }) => <Touch style={s.friendRow} accessibilityLabel={item.name + ', ' + item.username}
              accessibilityState={{ selected: friend?.id === item.id }} onPress={() => selectFriend(item.id)}>
              <Avatar profile={item} size={36} />
              <View style={s.friendName}>
                <AppText weight="semibold" numberOfLines={1}>{item.name}</AppText>
                <AppText style={s.caption} numberOfLines={1}>@{item.username}</AppText>
              </View>
              {friend?.id === item.id && <AppText style={s.caption}>선택됨</AppText>}
            </Touch>}
          />
        </View>
      </View>
    </Modal>
  </Screen>;
}

function MemoryCard({ memory, friendName, onPress }: { memory: Memory; friendName?: string; onPress(): void }) {
  const [failedImage, setFailedImage] = useState<string>();
  const activity = memory.direction === 'sent' ? (friendName ? friendName + '에게 보냄' : '공유함')
    : memory.direction === 'received' ? (friendName ? friendName + '에게 받음' : '받은 기억') : '저장함';
  return <Touch onPress={onPress} style={s.card}>
    <AppText numberOfLines={1} style={s.cardCaption}>{memory.source}</AppText>
    <AppText weight="bold" numberOfLines={2} style={s.cardTitle}>{memory.title}</AppText>
    <View style={s.thumbnail}>
      {memory.thumbnailUrl && failedImage !== memory.thumbnailUrl
        ? <Image source={memory.thumbnailUrl} style={StyleSheet.absoluteFill} contentFit="cover" accessible={false}
          onError={() => setFailedImage(memory.thumbnailUrl)} />
        : <Image source={linkIcon} style={s.linkIcon} contentFit="contain" accessible={false} />}
    </View>
    <AppText numberOfLines={1} style={s.cardCaption}>{activity} · {dateFormat.format(new Date(memory.createdAt))}</AppText>
  </Touch>;
}

const s = StyleSheet.create({
  content: { paddingHorizontal: 24, paddingTop: 12, paddingBottom: 28 },
  more: { marginRight: -10 },
  dots: { flexDirection: 'row', gap: 5 },
  dot: { width: 2, height: 2, borderRadius: 1, backgroundColor: colors.text },
  search: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface, borderRadius: 20, paddingLeft: 16 },
  input: { flex: 1, minHeight: 52, paddingHorizontal: 12, fontFamily: fonts.medium, fontSize: 15, color: colors.text },
  clear: { fontSize: 23, lineHeight: 28, color: colors.muted },
  banner: { minHeight: 73, marginTop: 19, paddingHorizontal: 16, justifyContent: 'center', gap: 4, backgroundColor: '#D4D4D4', borderRadius: 20 },
  bannerCaption: { fontSize: 12, lineHeight: 17 },
  caption: { fontSize: 12, lineHeight: 17, color: colors.muted },
  heading: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 23, marginBottom: 14 },
  headingTitle: { fontSize: 18, lineHeight: 25 },
  columns: { gap: 14, marginBottom: 14 },
  card: { flexBasis: '48%', flexShrink: 1, borderRadius: 28, backgroundColor: colors.surface, padding: 14, alignItems: 'stretch', justifyContent: 'flex-start', gap: 9, boxShadow: '0px 3px 12px rgba(0,0,0,0.045)' },
  cardTitle: { fontSize: 15, lineHeight: 19, minHeight: 38 },
  cardCaption: { color: colors.muted, fontSize: 11, lineHeight: 15 },
  thumbnail: { width: '100%', aspectRatio: 1.28, backgroundColor: colors.background, borderRadius: 16, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', marginBottom: 4 },
  linkIcon: { width: 24, height: 24, opacity: 0.5 },
  modal: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.25)' },
  sheet: { maxHeight: '75%', paddingTop: 12, paddingHorizontal: 24, borderTopLeftRadius: 28, borderTopRightRadius: 28, backgroundColor: colors.surface },
  sheetHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 },
  friendRow: { flexDirection: 'row', minHeight: 56, gap: 12, paddingHorizontal: 12, borderBottomWidth: 1, borderBottomColor: colors.line },
  friendName: { flex: 1 },
  noFriends: { paddingVertical: 16, color: colors.muted },
});
