import { useCallback, useRef, useState } from 'react';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { FlatList, Keyboard, KeyboardAvoidingView, Platform, StyleSheet, TextInput, View } from 'react-native';
import { Image } from 'expo-image';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppText, EmptyState, Loading, Touch } from '../../src/components/ui';
import { Avatar } from '../../src/friends/components';
import { useAuth } from '../../src/auth/AuthProvider';
import { useChats } from '../../src/chat/ChatProvider';
import { useRoom } from '../../src/chat/useRoom';
import { chatParticipant, chatTitle, messageDay, messageTime } from '../../src/chat/model';
import type { Message } from '../../src/chat/types';
import { ChatScheduleCard } from '../../src/chat/ChatScheduleCard';
import { ChatMessageContext } from '../../src/chat/ChatMessageContext';
import { ChatPhotoCard } from '../../src/chat/ChatPhotoCard';
import { PhotoViewer } from '../../src/components/PhotoViewer';
import { RoomMenu } from '../../src/chat/RoomMenu';
import { SharedMemoryCard } from '../../src/chat/SharedMemoryCard';
import { sharedLinkPreview } from '../../src/data/memorySearch';
import { useMemoryFlow } from '../../src/memory/MemoryFlowProvider';
import { colors, fonts } from '../../src/theme';

function Room({ id, userId }: { id: string; userId: string }) {
  const { chats, leave } = useChats();
  const chat = chats.find(row => row.id === id);
  const group = chat?.kind === 'group';
  const peer = group ? undefined : chat?.peer;
  const room = useRoom(id, userId);
  const { select } = useMemoryFlow();
  const [draft, setDraft] = useState('');
  const [viewedPhoto, setViewedPhoto] = useState<{ uri: string; title: string }>();
  const [menu, setMenu] = useState(false);
  useFocusEffect(useCallback(() => () => setMenu(false), []));
  const [atBottom, setAtBottom] = useState(true);
  const list = useRef<FlatList<Message>>(null);
  const validDraft = draft.trim().length > 0 && draft.trim().length <= 4000;
  const submit = () => { if (!validDraft) return; const body = draft; setDraft(''); void room.send(body); };
  const renderMessage = (item: Message, index: number) => {
    const scheduleId = item.schedule_id;
    const mine = item.sender_id === userId;
    const sender = mine ? undefined : chatParticipant(chat, item.sender_id);
    const memory = !scheduleId && item.link_share ? sharedLinkPreview(item.link_share) : undefined;
    const photo = !scheduleId && !memory ? item.photo_share : undefined;
    const body = photo?.note ?? (memory ? memory.note : item.body);
    const previous = room.messages[index + 1];
    const dayStart = !previous || new Date(previous.created_at).toDateString() !== new Date(item.created_at).toDateString();
    return <View style={{ gap: 14 }}>
      {dayStart ? <AppText style={s.day}>{messageDay(item.created_at)}</AppText> : null}
      {scheduleId && <ChatScheduleCard id={scheduleId} schedule={room.schedules[scheduleId]} fallback={item.body}
        userId={userId} mine={mine} peer={sender ?? peer} time={messageTime(item.created_at)}
        messageVersion={item.schedule_proposal_version} messageStart={item.schedule_proposal_start}
        read={mine && !!chat && item.seq <= chat.peerReadSeq} />}
      {!scheduleId && !!body && <View style={[s.messageRow, mine && { justifyContent: 'flex-end' }]}>
        {sender ? <Avatar profile={sender} size={32} /> : null}
        <View style={{ maxWidth: '82%', gap: 5, alignItems: mine ? 'flex-end' : 'flex-start' }}>
          {!mine && chat ? <AppText style={s.name}>{sender?.name ?? '이전 참여자'}</AppText> : null}
          <View style={[s.bubbleLine, mine && { flexDirection: 'row-reverse' }]}>
            <View style={[s.bubble, mine ? s.sent : s.received]}><AppText style={{ color: mine ? colors.surface : colors.text }}>{body}</AppText></View>
            <View><AppText style={s.time}>{mine && chat && item.seq <= chat.peerReadSeq ? '읽음' : ''}</AppText><AppText style={s.time}>{messageTime(item.created_at)}</AppText></View>
          </View>
        </View>
      </View>}
      {photo && <ChatPhotoCard photo={photo} mine={mine} time={messageTime(item.created_at)}
        onOpen={(uri, title) => setViewedPhoto({ uri, title })} />}
      {memory && <SharedMemoryCard memory={memory} mine={mine} peerName={mine ? (chat && chatTitle(chat)) : sender?.name} onPress={() => {
        if (item.shared_memory_id) {
          router.push({ pathname: '/memory', params: { sharedMemoryId: item.shared_memory_id } });
        } else {
          select({ memory: { ...memory, id: item.seq + ':0', createdAt: item.created_at, direction: mine ? 'sent' : 'received' },
            peer: mine ? peer : sender, roomId: id });
          router.push('/memory');
        }
      }} />}
    </View>;
  };
  return <SafeAreaView edges={['top', 'left', 'right', 'bottom']} style={s.screen}>
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={s.header}>
        <Touch accessibilityLabel="채팅 목록으로 돌아가기" onPress={() => router.canGoBack() ? router.back() : router.replace('/(tabs)/chat')} style={{ marginLeft: -12 }}><Image source={require('../../assets/onboarding/back.svg')} style={{ width: 24, height: 24 }} contentFit="contain" /></Touch>
        <View style={s.headerTitle}>
          <AppText numberOfLines={1} weight="bold" style={{ fontSize: 18, lineHeight: 25.2 }}>{chat ? chatTitle(chat) : '채팅'}</AppText>
          <AppText numberOfLines={1} style={s.name}>{group ? `그룹 채팅 · ${chat.participants.length + 1}명` : '친구와 나누는 대화'}</AppText>
        </View>
        <Touch testID="chat-room-menu" style={s.menuButton} accessibilityLabel="채팅방 메뉴" accessibilityHint="채팅방 설정을 열어요" accessibilityState={{ expanded: menu }} onPress={() => { Keyboard.dismiss(); setMenu(true); }}>
          <View style={s.dots} accessible={false}>{[0, 1, 2].map(dot => <View key={dot} style={s.dot} />)}</View>
        </Touch>
      </View>
      {room.error ? <View style={{ paddingHorizontal: 24 }}><AppText accessibilityRole="alert" style={{ color: colors.error }}>{room.error}</AppText><Touch accessibilityLabel="메시지 다시 불러오기" onPress={room.retry}><AppText>다시 불러오기</AppText></Touch></View> : null}
      {!room.ready ? <Loading /> : null}
      <FlatList ref={list} inverted data={room.messages} keyExtractor={item => String(item.seq)} style={{ flex: 1 }} contentContainerStyle={s.messages}
        keyboardShouldPersistTaps="handled" maintainVisibleContentPosition={{ minIndexForVisible: 0, autoscrollToTopThreshold: 60 }}
        onContentSizeChange={() => { if (atBottom) list.current?.scrollToOffset({ offset: 0, animated: false }); }}
        onScroll={event => { const value = event.nativeEvent.contentOffset.y < 60; room.setAtBottom(value); setAtBottom(value); }} scrollEventThrottle={100}
        onEndReached={() => { if (room.ready) void room.loadOlder(); }} onEndReachedThreshold={0.2}
        ListFooterComponent={room.loadingOlder ? <Loading /> : room.hasOlder && room.messages.length > 0 ? <Touch accessibilityLabel="이전 메시지 불러오기" onPress={() => { void room.loadOlder(); }}><AppText style={s.name}>이전 메시지 불러오기</AppText></Touch> : null}
        ListEmptyComponent={room.ready && !room.error ? <View><EmptyState title="첫 메시지를 보내보세요." description="친구와의 대화가 여기에 쌓여요." /></View> : null}
        ListHeaderComponent={<View style={{ gap: 10 }}>{room.pending.map(message => <View key={message.clientId} style={{ alignItems: 'flex-end', gap: 3 }}>
          <View style={[s.bubble, s.sent, { maxWidth: '80%', opacity: 0.6 }]}><AppText style={{ color: colors.surface }}>{message.body}</AppText></View>
          {message.status === 'failed' ? <Touch accessibilityLabel="실패한 메시지 다시 전송" onPress={() => { void room.retrySend(message); }}><AppText style={{ color: colors.error, fontSize: 11 }}>전송 실패 · 다시 보내기</AppText></Touch> : <AppText style={s.time}>전송 중…</AppText>}
        </View>)}</View>}
        renderItem={({ item, index }) => renderMessage(item, index)}
      />
      {viewedPhoto && <PhotoViewer {...viewedPhoto} onClose={() => setViewedPhoto(undefined)} />}
      {!atBottom ? <Touch accessibilityLabel="최근 메시지로 이동" onPress={() => list.current?.scrollToOffset({ offset: 0, animated: true })}><AppText style={s.day}>최근 메시지로 이동 ↓</AppText></Touch> : null}
      <View style={s.composer}>
        <TextInput value={draft} onChangeText={setDraft} multiline maxLength={4000} placeholder="메시지를 입력하세요" placeholderTextColor={colors.muted} accessibilityLabel="메시지 입력" style={s.input} />
        <Touch accessibilityLabel="메시지 보내기" accessibilityState={{ disabled: !validDraft || !room.ready }} disabled={!validDraft || !room.ready} onPress={submit} style={s.send}><AppText style={{ color: colors.surface, fontSize: 23, lineHeight: 28 }}>↑</AppText></Touch>
      </View>
    </KeyboardAvoidingView>
    {menu && <RoomMenu peer={peer} group={group ? chat : undefined} onClose={() => setMenu(false)}
      onLinks={() => router.push({ pathname: '/chat/links/[id]', params: { id } })}
      onLeave={() => leave(id, group)} onLeft={() => router.replace('/(tabs)/chat')} />}
  </SafeAreaView>;
}
export default function ChatRoomScreen() {
  const { id, messageSeq } = useLocalSearchParams<{ id: string; messageSeq?: string }>();
  const { session } = useAuth();
  if (!session || typeof id !== 'string' || !/^[0-9a-f-]{36}$/i.test(id)) return <SafeAreaView style={s.screen}><EmptyState title="채팅방을 찾을 수 없어요." /></SafeAreaView>;
  const seq = typeof messageSeq === 'string' && /^\d+$/.test(messageSeq) ? Number(messageSeq) : NaN;
  if (Number.isSafeInteger(seq) && seq > 0) return <ChatMessageContext key={`${session.userId}:${id}:${seq}`} id={id} seq={seq} userId={session.userId} />;
  return <Room key={`${session.userId}:${id}`} id={id} userId={session.userId} />;
}
const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background }, header: { height: 64, paddingLeft: 20, paddingRight: 24, flexDirection: 'row', alignItems: 'center', gap: 14 },
  messages: { paddingHorizontal: 24, paddingTop: 16, paddingBottom: 8, gap: 14 },
  day: { textAlign: 'center', color: colors.muted, fontSize: 11, paddingVertical: 4 }, name: { fontSize: 11, lineHeight: 15.4, color: colors.muted },
  messageRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 }, bubbleLine: { flexDirection: 'row', gap: 6, alignItems: 'flex-end', maxWidth: '100%' },
  bubble: { borderRadius: 18, paddingHorizontal: 14, paddingVertical: 10, flexShrink: 1 }, received: { backgroundColor: colors.surface, borderTopLeftRadius: 4 }, sent: { backgroundColor: colors.text, borderTopRightRadius: 4 },
  time: { color: colors.muted, fontSize: 10, lineHeight: 14, textAlign: 'right' },
  composer: { paddingHorizontal: 20, paddingTop: 12, paddingBottom: 12, backgroundColor: colors.surface, flexDirection: 'row', alignItems: 'flex-end', gap: 12 },
  input: { flex: 1, minHeight: 44, maxHeight: 132, paddingHorizontal: 14, paddingVertical: 12, borderRadius: 18, backgroundColor: colors.background, color: colors.text, fontFamily: fonts.regular, fontSize: 14 },
  send: { minWidth: 40, minHeight: 40, width: 40, height: 40, borderRadius: 99, backgroundColor: colors.text, marginBottom: 2 },
  headerTitle: { flex: 1, minWidth: 0, gap: 2 },
  menuButton: { width: 44, height: 44, flexShrink: 0, alignItems: 'center', justifyContent: 'center' },
  dots: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  dot: { width: 5, height: 5, borderRadius: 2.5, backgroundColor: colors.text },
});
