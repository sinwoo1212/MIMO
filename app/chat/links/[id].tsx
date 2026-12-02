import { useCallback, useMemo, useRef, useState } from 'react';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { FlatList, StyleSheet, View } from 'react-native';
import { useAuth } from '../../../src/auth/AuthProvider';
import { chatService, useChats } from '../../../src/chat/ChatProvider';
import { chatLinkHistory, readChatLinkPage } from '../../../src/chat/linkHistory';
import { mergeMessages } from '../../../src/chat/model';
import type { Message } from '../../../src/chat/types';
import { AppText, Button, EmptyState, Loading, Screen, Touch } from '../../../src/components/ui';
import { useApp } from '../../../src/data/AppProvider';
import { MemoryPhoto } from '../../../src/memory/components';
import { useMemoryFlow } from '../../../src/memory/MemoryFlowProvider';
import { colors } from '../../../src/theme';

const sharedDate = new Intl.DateTimeFormat('ko-KR', {
  year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit',
});

function RoomLinks({ id, userId }: { id: string; userId: string }) {
  const { chats } = useChats();
  const chat = chats.find(chat => chat.id === id);
  const peer = chat?.kind === 'group' ? undefined : chat?.peer;
  const { data } = useApp();
  const { select } = useMemoryFlow();
  const [messages, setMessages] = useState<Message[]>([]);
  const [loading, setLoading] = useState(true);
  const [hasMore, setHasMore] = useState(true);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const request = useRef<AbortController | null>(null);
  const cursor = useRef<number | undefined>(undefined);

  const load = useCallback(async (reset = false) => {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setLoading(true); setError('');
    try {
      const page = await readChatLinkPage((position, signal) => chatService.messages(id, position, signal),
        reset ? undefined : cursor.current, controller.signal);
      if (controller.signal.aborted) return;
      setMessages(current => mergeMessages(reset ? [] : current, page.messages));
      cursor.current = page.before;
      setHasMore(page.hasMore);
    } catch {
      if (!controller.signal.aborted) setError('공유한 링크를 불러오지 못했어요. 연결과 채팅방 접근 권한을 확인해 주세요.');
    } finally {
      if (request.current === controller) {
        request.current = null;
        if (!controller.signal.aborted) setLoading(false);
      }
    }
  }, [id]);

  useFocusEffect(useCallback(() => {
    // Reopen/return from detail: refresh the newest page, without touching chat read cursors.
    cursor.current = undefined;
    setMessages([]); setHasMore(true);
    void load(true);
    return () => { request.current?.abort(); request.current = null; };
  }, [load, revision]));

  const links = useMemo(() => chatLinkHistory(messages, id, userId, data.links), [messages, id, userId, data.links]);
  return <Screen title="공유한 링크" back scroll={false} detail action={
    <Touch accessibilityLabel="공유 링크 새로고침" disabled={loading} onPress={() => setRevision(value => value + 1)}>
      <AppText style={s.caption}>새로고침</AppText>
    </Touch>
  }>
    <FlatList data={links} keyExtractor={item => item.id} contentContainerStyle={s.content}
      ListHeaderComponent={<AppText style={s.caption}>{peer ? `${peer.name}님과 주고받은 링크` : '이 채팅방에서 주고받은 링크'} · 최신 공유순</AppText>}
      ListEmptyComponent={!loading && !error ? <EmptyState
        title={hasMore ? '불러온 메시지에 링크가 없어요.' : '아직 공유한 링크가 없어요.'}
        description={hasMore ? '이전 메시지에서 링크를 더 찾아볼 수 있어요.' : '채팅에서 주고받은 링크가 여기에 표시돼요.'} /> : null}
      ListFooterComponent={<View style={s.footer}>
        {!!error && <><AppText accessibilityRole="alert" style={s.error}>{error}</AppText>
          <Button title="다시 불러오기" secondary onPress={() => { void load(); }} /></>}
        {loading ? <Loading /> : !error && hasMore ? <Button title="이전 메시지에서 링크 더 찾기" secondary onPress={() => { void load(); }} /> : null}
      </View>}
      renderItem={({ item }) => {
        const author = item.direction === 'sent' ? '나' : peer?.name ?? '친구';
        const date = sharedDate.format(new Date(item.createdAt));
        return <Touch style={s.card} accessibilityLabel={`${item.title}, ${author} 공유, ${date}, 기억 상세 열기`}
          onPress={() => { select({ memory: item, peer, roomId: id }); router.push('/memory'); }}>
          <MemoryPhoto url={item.thumbnailUrl} style={s.photo} />
          <View style={s.info}>
            <AppText style={s.caption}>{item.source}</AppText>
            <AppText weight="semibold" numberOfLines={2}>{item.title}</AppText>
            <AppText style={s.caption} numberOfLines={1}>{item.url}</AppText>
            <AppText style={s.caption}>{author} 공유 · {date}</AppText>
          </View>
        </Touch>;
      }} />
  </Screen>;
}

export default function ChatLinksScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { session } = useAuth();
  if (!session || typeof id !== 'string' || !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(id)) {
    return <Screen title="공유한 링크" back><EmptyState title="채팅방을 찾을 수 없어요." /></Screen>;
  }
  return <RoomLinks key={`${session.userId}:${id}`} id={id} userId={session.userId} />;
}

const s = StyleSheet.create({
  content: { paddingHorizontal: 24, paddingTop: 12, paddingBottom: 24, gap: 14 },
  caption: { color: colors.muted, fontSize: 11, lineHeight: 16 },
  card: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 14, borderRadius: 24, backgroundColor: colors.surface },
  photo: { width: 82, height: 88, borderRadius: 16 },
  info: { flex: 1, minWidth: 0, gap: 5 },
  footer: { gap: 12, paddingVertical: 12 },
  error: { color: colors.error, fontSize: 13 },
});
