import { useCallback, useState } from 'react';
import { Image } from 'expo-image';
import { router, useFocusEffect } from 'expo-router';
import { Keyboard, SectionList, StyleSheet, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppText, EmptyState, Loading, Touch } from '../../src/components/ui';
import { useAuth } from '../../src/auth/AuthProvider';
import { ChatAvatar } from '../../src/chat/ChatAvatar';
import { useChats } from '../../src/chat/ChatProvider';
import { chatTitle, messageTime } from '../../src/chat/model';
import { NewChatModal } from '../../src/chat/NewChatModal';
import type { Chat } from '../../src/chat/types';
import { colors, fonts } from '../../src/theme';

export default function ChatScreen() {
  const { session } = useAuth();
  return <ChatList key={session?.userId} />;
}

function ChatList() {
  const { chats, ready, error, refreshing, refresh } = useChats();
  const [query, setQuery] = useState('');
  const [creating, setCreating] = useState(false);
  const closeNewChat = useCallback(() => setCreating(false), []);
  useFocusEffect(useCallback(() => { void refresh(); }, [refresh]));
  useFocusEffect(useCallback(() => closeNewChat, [closeNewChat]));

  const term = query.trim().toLocaleLowerCase();
  const filtered = chats.filter(chat => {
    const profiles = chat.kind === 'group' ? chat.participants : [chat.peer];
    return [chatTitle(chat), ...profiles.map(profile => profile.username), chat.lastMessage, chat.kind === 'group' ? chat.lastSenderName : null]
      .some(value => value?.toLocaleLowerCase().includes(term));
  });
  const sections = [
    { title: '그룹', data: filtered.filter(chat => chat.kind === 'group') },
    { title: '개인', data: filtered.filter(chat => chat.kind !== 'group') },
  ].filter(section => section.data.length > 0);
  const openRoom = (id: string) => router.push({ pathname: '/chat/[id]', params: { id } });

  return <SafeAreaView edges={['top', 'left', 'right']} style={s.screen}>
    <View style={s.header}>
      <AppText weight="bold" style={s.title}>채팅</AppText>
      <Touch accessibilityLabel="친구 추가" onPress={() => { Keyboard.dismiss(); router.push('/invite'); }}>
        <Image source={require('../../assets/figma/chat-friend-add.png')} style={s.actionIcon} accessible={false} />
      </Touch>
    </View>
    <SectionList<Chat, { title: string }> sections={sections} keyExtractor={item => item.id} contentContainerStyle={s.body}
      stickySectionHeadersEnabled={false} refreshing={refreshing} onRefresh={() => { void refresh(); }}
      keyboardShouldPersistTaps="handled"
      ListHeaderComponent={<>
        <View style={s.search}>
          <Image source={require('../../assets/figma/chat-search.png')} style={s.searchIcon} accessible={false} />
          <TextInput value={query} onChangeText={setQuery} placeholder="친구, 그룹, 대화 검색" placeholderTextColor={colors.muted}
            accessibilityLabel="친구, 그룹, 대화 검색" style={s.input} />
        </View>
        {error ? <View><AppText accessibilityRole="alert" style={{ color: colors.error }}>{error}</AppText>
          <Touch onPress={() => { void refresh(); }} accessibilityLabel="채팅 다시 불러오기"><AppText>다시 불러오기</AppText></Touch></View> : null}
      </>}
      ListEmptyComponent={!ready ? <Loading /> : !error ? <EmptyState large title={term ? '검색 결과가 없어요.' : '친구와 대화를 시작해보세요.'} /> : null}
      renderSectionHeader={({ section }) => <View style={s.section}>
        <AppText accessibilityRole="header" weight="bold" style={s.sectionTitle}>{section.title}</AppText>
        <AppText style={s.muted}>{section.data.length}</AppText>
      </View>}
      renderItem={({ item }) => <ChatRow chat={item} onPress={() => openRoom(item.id)} />}
    />
    <Touch accessibilityLabel="새 채팅" style={s.fab}
      onPress={() => { Keyboard.dismiss(); setCreating(true); }}>
      <Image source={require('../../assets/figma/chat-new.png')} style={s.actionIcon} accessible={false} />
    </Touch>
    {creating && <NewChatModal onClose={closeNewChat} onStarted={id => {
      closeNewChat();
      void refresh();
      openRoom(id);
    }} />}
  </SafeAreaView>;
}

function ChatRow({ chat, onPress }: { chat: Chat; onPress(): void }) {
  const title = chatTitle(chat);
  const group = chat.kind === 'group';
  const preview = chat.lastMessage
    ? group && chat.lastSenderName ? `${chat.lastSenderName}: ${chat.lastMessage}` : chat.lastMessage
    : '첫 메시지를 보내보세요.';
  const date = chat.lastMessageAt ? new Date(chat.lastMessageAt) : null;
  return <Touch accessibilityLabel={`${title}, ${group ? '그룹' : '개인'} 채팅, 읽지 않은 메시지 ${chat.unreadCount}개`}
    onPress={onPress} style={s.row}>
    <ChatAvatar chat={chat} />
    <View style={s.preview}>
      <View style={s.rowTitle}>
        <AppText numberOfLines={1} weight="semibold" style={s.name}>{title}</AppText>
        {group && <AppText style={s.muted}>{chat.participants.length + 1}</AppText>}
      </View>
      <AppText numberOfLines={1} style={s.muted}>{preview}</AppText>
    </View>
    <View style={s.meta}>
      {date && chat.lastMessageAt && <AppText style={s.time}>{date.toDateString() === new Date().toDateString()
        ? messageTime(chat.lastMessageAt) : date.toLocaleDateString('ko-KR', { month: 'numeric', day: 'numeric' })}</AppText>}
      {chat.unreadCount > 0 && <View style={s.badge}><AppText weight="semibold" style={s.badgeText}>
        {chat.unreadCount > 99 ? '99+' : chat.unreadCount}
      </AppText></View>}
    </View>
  </Touch>;
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  header: { height: 64, paddingHorizontal: 24, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  title: { fontSize: 26, lineHeight: 36.4 },
  body: { paddingHorizontal: 24, paddingTop: 8, paddingBottom: 96 },
  search: { height: 48, borderRadius: 20, backgroundColor: colors.surface, paddingLeft: 16, flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 0 },
  input: { flex: 1, height: 48, paddingRight: 16, color: colors.text, fontFamily: fonts.regular, fontSize: 14 },
  searchIcon: { width: 20, height: 20 },
  section: { flexDirection: 'row', gap: 7, alignItems: 'center', marginTop: 20, marginBottom: 8 },
  sectionTitle: { fontSize: 18, lineHeight: 25 },
  muted: { color: colors.muted, fontSize: 12, lineHeight: 17 },
  row: { flexDirection: 'row', minHeight: 68, paddingHorizontal: 12, paddingVertical: 10, gap: 8, borderRadius: 20, backgroundColor: colors.surface, marginBottom: 8 },
  preview: { flex: 1, minWidth: 0, gap: 4 },
  rowTitle: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  name: { flexShrink: 1, fontSize: 15 },
  meta: { alignItems: 'flex-end', alignSelf: 'stretch', justifyContent: 'center', gap: 6 },
  time: { color: colors.muted, fontSize: 10, lineHeight: 14 },
  badge: { borderRadius: 99, minWidth: 16, alignItems: 'center', paddingHorizontal: 4, paddingVertical: 1, backgroundColor: colors.text },
  badgeText: { fontSize: 10, lineHeight: 14, color: colors.surface },
  actionIcon: { width: 24, height: 24 },
  fab: { position: 'absolute', right: 24, bottom: 24, width: 56, height: 56, borderRadius: 20, backgroundColor: colors.text },
});
