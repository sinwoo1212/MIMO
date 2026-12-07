import { router, useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { AppText, Button, EmptyState, Loading, Screen } from '../components/ui';
import { colors } from '../theme';
import { chatService, useChats } from './ChatProvider';
import { chatParticipant, chatTitle, messageDay, messageTime } from './model';
import type { Message } from './types';

export function ChatMessageContext({ id, seq, userId }: { id: string; seq: number; userId: string }) {
  const { chats } = useChats();
  const chat = chats.find(room => room.id === id);
  const [rows, setRows] = useState<Message[]>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const scroll = useRef<ScrollView>(null);
  useFocusEffect(useCallback(() => {
    const request = new AbortController();
    setFailed(false);
    setRows(undefined);
    void chatService.messageContext(id, seq, request.signal).then(result => {
      if (!request.signal.aborted) setRows(result);
    }).catch(() => {
      if (!request.signal.aborted) setFailed(true);
    });
    return () => request.abort();
  }, [id, seq, attempt]));
  return <Screen title={chat ? chatTitle(chat) : '채팅'} scroll={false} action={
    <Button secondary title="채팅방 열기" onPress={() => router.replace({ pathname: '/chat/[id]', params: { id } })} />
  }>
    <ScrollView ref={scroll} contentContainerStyle={s.content}>
      <Button secondary title="검색으로 돌아가기" onPress={() => { if (router.canGoBack()) router.back(); else router.replace('/(tabs)/search'); }} />
      {failed ? <EmptyState title="메시지를 불러오지 못했어요."><Button secondary title="다시 시도" onPress={() => setAttempt(value => value + 1)} /></EmptyState>
        : !rows ? <Loading /> : !rows.length ? <EmptyState title="이 메시지를 볼 수 없어요." /> : rows.map(message => {
          const anchor = message.seq === seq;
          const sender = message.sender_id === userId ? '나' : chatParticipant(chat, message.sender_id)?.name || '참여자';
          return <View key={message.seq} style={[s.message, anchor && s.anchor]} onLayout={anchor ? event => {
            const top = event.nativeEvent.layout.y;
            requestAnimationFrame(() => scroll.current?.scrollTo({ y: Math.max(0, top - 28), animated: false }));
          } : undefined}>
            <AppText weight="semibold">{sender}{anchor ? ' · 검색 근거 메시지' : ''}</AppText>
            <AppText>{[message.link_share?.title ?? message.photo_share?.title, message.body].filter(Boolean).join('\n')}</AppText>
            <AppText style={s.caption}>{messageDay(message.created_at)} {messageTime(message.created_at)}</AppText>
          </View>;
        })}
    </ScrollView>
  </Screen>;
}

const s = StyleSheet.create({
  content: { paddingHorizontal: 24, paddingTop: 12, paddingBottom: 24, gap: 10 },
  message: { padding: 14, gap: 6, backgroundColor: colors.surface, borderRadius: 16 },
  anchor: { borderWidth: 2, borderColor: colors.text },
  caption: { color: colors.muted, fontSize: 12 },
});
