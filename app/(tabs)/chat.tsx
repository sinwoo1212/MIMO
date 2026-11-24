import { useCallback, useState } from 'react';
import { router, useFocusEffect } from 'expo-router';
import { FlatList, StyleSheet, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppText, EmptyState, Icon, Loading, Touch } from '../../src/components/ui';
import { Avatar } from '../../src/friends/components';
import { useChats } from '../../src/chat/ChatProvider';
import { messageTime } from '../../src/chat/model';
import { colors, fonts } from '../../src/theme';

export default function ChatScreen() {
  const { chats, ready, error, refreshing, refresh } = useChats();
  const [query, setQuery] = useState('');
  useFocusEffect(useCallback(() => { void refresh(); }, [refresh]));
  const term = query.trim().toLocaleLowerCase();
  const filtered = chats.filter(chat => `${chat.peer.name} ${chat.peer.username} ${chat.lastMessage ?? ''}`.toLocaleLowerCase().includes(term));
  return <SafeAreaView edges={['top', 'left', 'right']} style={s.screen}>
    <View style={s.header}><AppText weight="bold" style={s.title}>채팅</AppText></View>
    <FlatList data={filtered} keyExtractor={item => item.id} contentContainerStyle={s.body}
      refreshing={refreshing} onRefresh={() => { void refresh(); }} keyboardShouldPersistTaps="handled"
      ListHeaderComponent={<View style={{ gap: 20 }}>
        <View style={s.search}><Icon name="search" /><TextInput value={query} onChangeText={setQuery} placeholder="친구, 대화 검색" placeholderTextColor={colors.muted} accessibilityLabel="친구, 대화 검색" style={s.input} /></View>
        {error ? <View><AppText accessibilityRole="alert" style={{ color: colors.error }}>{error}</AppText><Touch onPress={() => { void refresh(); }} accessibilityLabel="채팅 다시 불러오기"><AppText>다시 불러오기</AppText></Touch></View> : null}
        <View style={s.section}><AppText weight="bold" style={{ fontSize: 18 }}>개인</AppText><AppText style={s.muted}>{filtered.length}</AppText></View>
      </View>}
      ListEmptyComponent={!ready ? <Loading /> : !error ? <EmptyState large title={term ? '검색 결과가 없어요.' : '아직 친구와의 대화가 없어요.'} description={term ? '친구 이름이나 최근 메시지로 찾아보세요.' : '친구가 되면 기본 채팅방이 자동으로 만들어져요.'} /> : null}
      renderItem={({ item }) => <Touch accessibilityLabel={`${item.peer.name} 채팅, 읽지 않은 메시지 ${item.unreadCount}개`} onPress={() => router.push({ pathname: '/chat/[id]', params: { id: item.id } })} style={s.row}>
        <View style={{ width: 49, alignItems: 'center' }}><Avatar profile={item.peer} size={44} /></View>
        <View style={{ flex: 1, gap: 4 }}><AppText numberOfLines={1} weight="semibold" style={{ fontSize: 15 }}>{item.peer.name}</AppText><AppText numberOfLines={1} style={s.muted}>{item.lastMessage ?? '친구와 첫 대화를 시작해보세요.'}</AppText></View>
        <View style={{ alignItems: 'flex-end', gap: 6 }}>
          {item.lastMessageAt ? <AppText style={{ color: colors.muted, fontSize: 10 }}>{new Date(item.lastMessageAt).toDateString() === new Date().toDateString() ? messageTime(item.lastMessageAt) : new Date(item.lastMessageAt).toLocaleDateString('ko-KR', { month: 'numeric', day: 'numeric' })}</AppText> : null}
          {item.unreadCount > 0 ? <View style={s.badge}><AppText weight="semibold" style={{ fontSize: 10, lineHeight: 14, color: colors.surface }}>{item.unreadCount > 99 ? '99+' : item.unreadCount}</AppText></View> : null}
        </View>
      </Touch>}
    />
  </SafeAreaView>;
}
const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background }, header: { height: 64, paddingHorizontal: 24, justifyContent: 'center' },
  title: { fontSize: 26, lineHeight: 36.4 }, body: { paddingHorizontal: 24, paddingTop: 8, paddingBottom: 24, gap: 8 },
  search: { height: 48, borderRadius: 20, backgroundColor: colors.surface, paddingLeft: 16, flexDirection: 'row', alignItems: 'center', gap: 10 },
  input: { flex: 1, height: 48, paddingRight: 16, color: colors.text, fontFamily: fonts.regular, fontSize: 14 },
  section: { flexDirection: 'row', gap: 7, alignItems: 'center' }, muted: { color: colors.muted, fontSize: 12, lineHeight: 17 },
  row: { flexDirection: 'row', minHeight: 68, paddingLeft: 10, paddingRight: 12, paddingVertical: 10, gap: 10, borderRadius: 20, backgroundColor: colors.surface },
  badge: { borderRadius: 99, paddingHorizontal: 6, paddingVertical: 1, backgroundColor: colors.text },
});
