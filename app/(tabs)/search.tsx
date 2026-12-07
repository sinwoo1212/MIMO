import { router, useFocusEffect } from "expo-router";
import { useCallback, useMemo, useState } from "react";
import { FlatList, Keyboard, Modal, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAuth } from "../../src/auth/AuthProvider";
import { chatService, useChats } from "../../src/chat/ChatProvider";
import { chatTitle } from "../../src/chat/model";
import { AppText, Button, EmptyState, Icon, Loading, Screen, Touch } from "../../src/components/ui";
import { useApp } from "../../src/data/AppProvider";
import { localNaturalMatches } from "../../src/data/localNaturalSearch";
import { entryFromMessage, groupMemoryCards, type MemoryCardEntry, type MemoryCardGroup } from "../../src/data/memoryCards";
import type { SearchSelection } from "../../src/data/naturalSearch";
import { useNaturalSearch } from "../../src/data/useNaturalSearch";
import { Avatar } from "../../src/friends/components";
import { useFriends } from "../../src/friends/FriendProvider";
import { NaturalSearchResults } from "../../src/memory/NaturalSearchResults";
import { MemoryCards } from "../../src/memory/MemoryCards";
import { memoryCardRoute } from "../../src/memory/memoryCardRoute";
import { useMemoryCardResults } from "../../src/memory/useMemoryCardResults";
import { useMemoryFlow } from "../../src/memory/MemoryFlowProvider";
import { colors, fonts } from "../../src/theme";

const secondaryText = "#60656E";

export default function SearchScreen() {
  const { session } = useAuth();
  const userId = session?.userId ?? "";
  return <AccountSearch key={userId} userId={userId} />;
}

function AccountSearch({ userId }: { userId: string }) {
  const { data, ready, loadError, retry } = useApp();
  const { chats, ready: chatsReady, error: chatsError, refresh: refreshChats } = useChats();
  const { setOpenedCard } = useMemoryFlow();
  const social = useFriends();
  const insets = useSafeAreaInsets();
  const [query, setQuery] = useState("");
  const [searchSelection, setSearchSelection] = useState<SearchSelection>({});
  const [friendId, setFriendId] = useState<string>();
  const [showFriends, setShowFriends] = useState(false);
  const [shared, setShared] = useState<MemoryCardEntry[]>();
  const [sharedFailed, setSharedFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const friend = social.friends.find(profile => profile.id === friendId);
  const allowedRooms = useMemo(() => new Map(chats.filter(chat => !friendId ||
    (chat.kind === "group" ? chat.participants.some(person => person.id === friendId) : chat.peer.id === friendId),
  ).map(chat => [chat.id, chatTitle(chat)])), [chats, friendId]);
  const natural = useNaturalSearch();
  const result = natural.state?.kind === "results" ? natural.state : undefined;
  const localLinks = useMemo(() => friendId ? [] : data.links, [data.links, friendId]);
  const resolved = useMemoryCardResults(result, localLinks, userId);
  const recentEntries = useMemo<MemoryCardEntry[]>(() => [
    ...localLinks.map(link => ({ memory: link, target: { kind: "local" as const, id: link.id } })),
    ...(shared ?? []).filter(({ memory }) => memory.roomId && allowedRooms.has(memory.roomId)),
  ].sort((a, b) => Date.parse(b.memory.createdAt) - Date.parse(a.memory.createdAt)), [allowedRooms, localLinks, shared]);
  const recent = useMemo(() => groupMemoryCards(recentEntries).slice(0, 24), [recentEntries]);
  const results = useMemo(() => {
    if (!result || !resolved.entries) return [];
    const matches: MemoryCardEntry[] = [
      ...resolved.entries.filter(({ memory }) => !memory.roomId || allowedRooms.has(memory.roomId)),
      ...localNaturalMatches(localLinks, result.plan, result.range, result.local)
        .map(link => ({ memory: link, target: { kind: "local" as const, id: link.id } })),
    ];
    const matchedKeys = new Set(groupMemoryCards(matches).map(group => group.key));
    return groupMemoryCards([...matches, ...recentEntries]).filter(group => matchedKeys.has(group.key));
  }, [allowedRooms, localLinks, recentEntries, resolved.entries, result]);
  const canSearch = !!userId && !!query.trim() && natural.state?.kind !== "loading";

  useFocusEffect(useCallback(() => {
    if (!userId) return;
    const request = new AbortController();
    void chatService.recentSearchMemories(request.signal, friendId ? [...allowedRooms.keys()] : undefined).then(rows => {
      if (request.signal.aborted) return;
      setShared(rows.flatMap(row => entryFromMessage(row, userId) ?? []));
      setSharedFailed(false);
    }).catch(() => { if (!request.signal.aborted) setSharedFailed(true); });
    return () => request.abort();
  }, [allowedRooms, attempt, friendId, userId]));

  function openCard(group: MemoryCardGroup) {
    setOpenedCard({ userId, group });
    router.push(memoryCardRoute(group.primary.target));
  }

  function updateQuery(value: string) {
    natural.reset();
    setSearchSelection({});
    setQuery(value);
  }

  function submit(selection: SearchSelection = searchSelection, more = false) {
    if (!canSearch) return;
    Keyboard.dismiss();
    void natural.run(query, friend?.id, selection, undefined, more);
  }

  function selectFriend(id?: string) {
    if (id !== friendId) setShared(undefined);
    setFriendId(id);
    setShowFriends(false);
    setSearchSelection({});
    natural.reset(true);
  }

  return (
    <Screen title="기억 검색" scroll={false} action={
      <Touch accessibilityLabel="친구 필터" accessibilityState={{ expanded: showFriends }}
        style={s.more} onPress={() => { Keyboard.dismiss(); setShowFriends(true); }}>
        <View style={s.dots} accessible={false}>
          {[0, 1, 2].map(dot => <View key={dot} style={s.dot} />)}
        </View>
      </Touch>
    }>
      <View style={s.searchHeader}>
        <View style={s.search}>
          <TextInput accessibilityLabel="기억 검색어" placeholder="키워드나 질문을 입력하세요" placeholderTextColor={secondaryText}
            value={query} onChangeText={updateQuery} onSubmitEditing={() => submit()} returnKeyType="search"
            autoCapitalize="none" autoCorrect={false} maxLength={500} style={s.input} />
          {!!query && <Touch accessibilityLabel="검색어 지우기" onPress={() => updateQuery("")}>
            <AppText style={s.clear}>×</AppText>
          </Touch>}
          <Touch accessibilityLabel="검색" testID="memory-search-submit" disabled={!canSearch} onPress={() => submit()} style={s.submit}>
            <Icon name="search" />
          </Touch>
        </View>
        {friend && <View style={s.searchStatus}>
          {friend && <Touch accessibilityLabel={friend.name + " 필터 해제"} style={s.filter} onPress={() => selectFriend()}>
            <AppText style={s.filterLabel}>{friend.name} ×</AppText>
          </Touch>}
        </View>}
      </View>
      <ScrollView style={s.scroll} contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
        {natural.state ? <NaturalSearchResults state={natural.state} groups={results}
          loading={!!result && (!resolved.entries || (!chatsReady && !chatsError) || (!!result.local && !ready && !loadError))}
          failed={!!resolved.failed} onOpen={openCard} onRetry={() => submit()} onMore={() => submit(searchSelection, true)}
          onChoice={(field, id) => {
            const next = { ...searchSelection, [field]: id };
            setSearchSelection(next);
            submit(next);
          }} /> : <View style={s.recentBody}>
            <MemoryCards groups={recent} onOpen={openCard} />
            {(sharedFailed || !!loadError || !!chatsError) ? <View style={s.recentBody}>
              <AppText accessibilityRole="alert">일부 기억을 불러오지 못했어요.</AppText>
              <Button title="기억 다시 불러오기" secondary onPress={() => {
                if (loadError) retry();
                if (chatsError) void refreshChats();
                setAttempt(value => value + 1);
              }} />
            </View> : !recent.length && (!ready || (!!userId && (!chatsReady || shared === undefined))) ? <Loading /> : !recent.length ?
              <EmptyState title={friend ? "이 친구와 공유한 최근 기억이 없어요." : "아직 저장하거나 공유한 기억이 없어요."} /> : null}
          </View>}
        {!!loadError && result?.local && <AppText accessibilityRole="alert">이 기기에 저장된 기억을 불러오지 못했어요.</AppText>}
      </ScrollView>
      <Modal
        transparent
        visible={showFriends}
        animationType="fade"
        onRequestClose={() => setShowFriends(false)}
      >
        <View style={s.modal}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setShowFriends(false)}
            accessible={false}
          />
          <View
            accessibilityViewIsModal
            style={[s.sheet, { paddingBottom: Math.max(24, insets.bottom) }]}
          >
            <View style={s.sheetHeader}>
              <AppText weight="bold" style={s.headingTitle}>
                친구 선택
              </AppText>
              <Touch
                accessibilityLabel="친구 선택 닫기"
                onPress={() => setShowFriends(false)}
              >
                <AppText style={s.clear}>×</AppText>
              </Touch>
            </View>
            <FlatList
              data={social.friends}
              keyExtractor={(profile) => profile.id}
              ListHeaderComponent={
                <Touch
                  style={s.friendRow}
                  accessibilityState={{ selected: !friend }}
                  onPress={() => selectFriend()}
                >
                  <Icon name="save" />
                  <AppText weight="semibold" style={s.friendName}>
                    전체 기억
                  </AppText>
                  {!friend && <AppText style={s.caption}>선택됨</AppText>}
                </Touch>
              }
              ListEmptyComponent={
                !social.ready ? (
                  <Loading />
                ) : social.error ? (
                  <Button
                    title="친구 목록 다시 불러오기"
                    secondary
                    onPress={() => {
                      void social.refresh();
                    }}
                  />
                ) : (
                  <AppText style={s.noFriends}>
                    아직 등록된 친구가 없어요.
                  </AppText>
                )
              }
              renderItem={({ item }) => (
                <Touch
                  style={s.friendRow}
                  accessibilityLabel={item.name + ", " + item.username}
                  accessibilityState={{ selected: friend?.id === item.id }}
                  onPress={() => selectFriend(item.id)}
                >
                  <Avatar profile={item} size={36} />
                  <View style={s.friendName}>
                    <AppText weight="semibold" numberOfLines={1}>
                      {item.name}
                    </AppText>
                    <AppText style={s.caption} numberOfLines={1}>
                      @{item.username}
                    </AppText>
                  </View>
                  {friend?.id === item.id && (
                    <AppText style={s.caption}>선택됨</AppText>
                  )}
                </Touch>
              )}
            />
          </View>
        </View>
      </Modal>
    </Screen>
  );
}

const s = StyleSheet.create({
  scroll: { flex: 1 },
  content: { paddingHorizontal: 24, paddingTop: 12, paddingBottom: 28 },
  recentBody: { gap: 12 },
  more: { marginRight: -10 },
  dots: { flexDirection: "row", gap: 5 },
  dot: { width: 2, height: 2, borderRadius: 1, backgroundColor: colors.text },
  search: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    minHeight: 51,
    backgroundColor: colors.surface,
    borderRadius: 20,
    paddingLeft: 14,
    marginBottom: 12,
  },
  input: {
    flex: 1,
    minWidth: 0,
    minHeight: 51,
    paddingLeft: 0,
    paddingRight: 14,
    fontFamily: fonts.medium,
    fontSize: 15,
    color: colors.text,
  },
  clear: { fontSize: 23, lineHeight: 28, color: colors.muted },
  caption: { fontSize: 12, lineHeight: 17, color: colors.muted },
  searchStatus: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    minHeight: 32,
    marginBottom: 12,
  },
  filter: {
    flexDirection: "row",
    flexShrink: 1,
    gap: 6,
    minHeight: 32,
    paddingHorizontal: 12,
    borderRadius: 16,
    backgroundColor: "#E8E9ED",
  },
  filterLabel: { flexShrink: 1, fontSize: 12, lineHeight: 17 },
  headingTitle: { fontSize: 18, lineHeight: 25 },
  searchHeader: { paddingHorizontal: 24, paddingTop: 12 },
  submit: { paddingHorizontal: 14, minHeight: 48 },
  modal: {
    flex: 1,
    justifyContent: "flex-end",
    backgroundColor: "rgba(0,0,0,0.25)",
  },
  sheet: {
    maxHeight: "75%",
    paddingTop: 12,
    paddingHorizontal: 24,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    backgroundColor: colors.surface,
  },
  sheetHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 6,
  },
  friendRow: {
    flexDirection: "row",
    minHeight: 56,
    gap: 12,
    paddingHorizontal: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  friendName: { flex: 1 },
  noFriends: { paddingVertical: 16, color: colors.muted },
});
