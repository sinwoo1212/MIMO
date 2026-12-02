import { router, useFocusEffect } from "expo-router";
import { useCallback, useMemo, useState } from "react";
import {
  FlatList,
  Keyboard,
  Modal,
  Pressable,
  StyleSheet,
  TextInput,
  View,
  useWindowDimensions,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAuth } from "../../src/auth/AuthProvider";
import { chatService, useChats } from "../../src/chat/ChatProvider";
import { chatTitle, directChat } from "../../src/chat/model";
import { readMessageHistory } from "../../src/chat/sync";
import type { Message } from "../../src/chat/types";
import {
  AppText,
  Button,
  EmptyState,
  Icon,
  Loading,
  Screen,
  Touch,
} from "../../src/components/ui";
import { useApp } from "../../src/data/AppProvider";
import {
  memoryFromShare,
  searchMemories,
  sharedMemories,
  type Memory,
} from "../../src/data/memorySearch";
import { Avatar } from "../../src/friends/components";
import { useFriends } from "../../src/friends/FriendProvider";
import { MemoryPhoto } from "../../src/memory/components";
import { useMemoryFlow } from "../../src/memory/MemoryFlowProvider";
import { colors, fonts } from "../../src/theme";

const columnGap = 12;
const secondaryText = "#60656E";
type History = { roomId: string; messages?: Message[]; failed?: true };

export default function SearchScreen() {
  const { session } = useAuth();
  const userId = session?.userId ?? "";
  return <AccountSearch key={userId} userId={userId} />;
}

function AccountSearch({ userId }: { userId: string }) {
  const { data, ready, loadError, retry } = useApp();
  const { select } = useMemoryFlow();
  const social = useFriends();
  const chats = useChats();
  const [query, setQuery] = useState("");
  const [friendId, setFriendId] = useState<string>();
  const [showFriends, setShowFriends] = useState(false);
  const [history, setHistory] = useState<History>();
  const [received, setReceived] = useState<Memory[]>();
  const [receivedFailed, setReceivedFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const friend = social.friends.find((profile) => profile.id === friendId);
  const chat = directChat(chats.chats, friend?.id);
  const roomId = chat?.id;
  const lastMessageAt = chat?.lastMessageAt;
  const activeHistory = history?.roomId === roomId ? history : undefined;
  const hasFriendFilter = friend !== undefined;

  useFocusEffect(
    useCallback(() => {
      if (!userId || hasFriendFilter) return;
      const request = new AbortController();
      void chatService
        .receivedMemories(request.signal)
        .then((rows) => {
          if (request.signal.aborted) return;
          setReceived(
            rows.flatMap((row) => memoryFromShare(row, userId) ?? []),
          );
          setReceivedFailed(false);
        })
        .catch(() => {
          if (!request.signal.aborted) setReceivedFailed(true);
        });
      return () => request.abort();
    }, [userId, hasFriendFilter, chats.chats, attempt]),
  );

  useFocusEffect(
    useCallback(() => {
      if (!roomId) {
        setHistory(undefined);
        return;
      }
      const request = new AbortController();
      setHistory(undefined);
      void readMessageHistory(
        (cursor, signal) => chatService.messages(roomId, cursor, signal),
        request.signal,
      )
        .then((messages) => {
          if (!request.signal.aborted) setHistory({ roomId, messages });
        })
        .catch(() => {
          if (!request.signal.aborted) setHistory({ roomId, failed: true });
        });
      return () => request.abort();
    }, [roomId, lastMessageAt, attempt]),
  );

  const messages = activeHistory?.messages;
  const memories = useMemo(
    () =>
      friend
        ? sharedMemories(messages ?? [], data.links, userId, friend.id)
        : [...data.links, ...(received ?? [])].sort(
            (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt),
          ),
    [friend, messages, data.links, received, userId],
  );
  const results = useMemo(
    () => searchMemories(memories, query),
    [memories, query],
  );
  const loading = friend
    ? !chats.ready || (!!roomId && !activeHistory)
    : (!ready && !loadError) || (!!userId && !received && !receivedFailed);
  const failed = friend
    ? activeHistory?.failed || (!roomId && !!chats.error)
    : !!loadError || receivedFailed;
  const insets = useSafeAreaInsets();

  function retrySearch() {
    if (friend && !roomId) {
      void chats.refresh();
      return;
    }
    if (!friend && loadError) retry();
    setAttempt((value) => value + 1);
  }

  function selectFriend(id?: string) {
    setFriendId(id);
    setShowFriends(false);
  }

  return (
    <Screen
      title="기억 검색"
      scroll={false}
      action={
        <Touch
          accessibilityLabel="친구 선택"
          accessibilityState={{ expanded: showFriends }}
          style={s.more}
          onPress={() => {
            Keyboard.dismiss();
            setShowFriends(true);
          }}
        >
          <View style={s.dots} accessible={false}>
            {[0, 1, 2].map((dot) => (
              <View key={dot} style={s.dot} />
            ))}
          </View>
        </Touch>
      }
    >
      <FlatList
        data={results}
        keyExtractor={(memory) => memory.id}
        numColumns={2}
        columnWrapperStyle={s.columns}
        contentContainerStyle={s.content}
        keyboardShouldPersistTaps="handled"
        ListHeaderComponent={
          <>
            <View style={s.search}>
              <Icon name="search" />
              <TextInput
                accessibilityLabel="기억 검색어"
                placeholder="기억을 검색해 보세요"
                placeholderTextColor={secondaryText}
                value={query}
                onChangeText={setQuery}
                returnKeyType="search"
                autoCapitalize="none"
                autoCorrect={false}
                style={s.input}
              />
              {!!query && (
                <Touch
                  accessibilityLabel="검색어 지우기"
                  onPress={() => setQuery("")}
                >
                  <AppText style={s.clear}>×</AppText>
                </Touch>
              )}
            </View>
            {(friend || (!loading && !failed)) && (
              <View style={s.searchStatus}>
                {friend && (
                  <Touch
                    accessibilityLabel={`${friend.name} 조건 해제`}
                    hitSlop={{ top: 6, bottom: 6 }}
                    onPress={() => selectFriend()}
                    style={s.filter}
                  >
                    <AppText
                      weight="medium"
                      numberOfLines={1}
                      style={s.filterLabel}
                    >
                      {friend.name}
                    </AppText>
                    <AppText weight="medium" style={s.filterClear}>
                      ×
                    </AppText>
                  </Touch>
                )}
                {!loading && !failed && (
                  <AppText
                    weight="medium"
                    accessibilityLiveRegion="polite"
                    style={[s.resultCount, friend && s.filteredCount]}
                  >
                    기억 {results.length}개
                  </AppText>
                )}
              </View>
            )}
            {failed && results.length > 0 && (
              <Button
                title="기억 다시 불러오기"
                secondary
                onPress={retrySearch}
              />
            )}
          </>
        }
        ListEmptyComponent={
          loading ? (
            <Loading />
          ) : failed ? (
            <EmptyState title="기억을 불러오지 못했어요.">
              <Button title="다시 시도" secondary onPress={retrySearch} />
            </EmptyState>
          ) : query.trim() || friend ? (
            <EmptyState
              title={
                query.trim()
                  ? "검색 결과가 없어요."
                  : "아직 주고받은 링크가 없어요."
              }
              description={
                query.trim()
                  ? "다른 제목, 메모, 출처나 주소로 검색해 보세요."
                  : "MIMO 채팅에 링크를 보내면 여기서 찾을 수 있어요."
              }
            />
          ) : (
            <EmptyState
              title="아직 저장한 링크가 없어요."
              description="링크를 저장하면 여기서 검색할 수 있어요."
            >
              <Button
                title="첫 링크 저장하기"
                secondary
                onPress={() => router.push("/save")}
              />
            </EmptyState>
          )
        }
        renderItem={({ item }) => {
          const sourceChat = chats.chats.find(
            (chat) => chat.id === item.roomId,
          );
          return (
            <MemoryCard
              memory={item}
              friendName={friend?.name ?? (sourceChat && chatTitle(sourceChat))}
              onPress={() => {
                Keyboard.dismiss();
                if (item.sharedMemoryId) {
                  router.push({
                    pathname: "/memory",
                    params: { sharedMemoryId: item.sharedMemoryId },
                  });
                } else {
                  select({ memory: item, peer: friend, roomId });
                  router.push("/memory");
                }
              }}
            />
          );
        }}
      />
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

function MemoryCard({
  memory,
  friendName,
  onPress,
}: {
  memory: Memory;
  friendName?: string;
  onPress(): void;
}) {
  const { fontScale } = useWindowDimensions();
  const activity =
    memory.direction === "sent"
      ? friendName
        ? friendName + "에게 보냄"
        : "공유함"
      : memory.direction === "received"
        ? friendName
          ? friendName + "에게 받음"
          : "받은 기억"
        : "저장함";
  return (
    <View style={s.column}>
      <Touch
        accessibilityLabel={`${memory.title}, ${memory.source}, ${activity}, 기억 상세 열기`}
        onPress={onPress}
        style={s.card}
      >
        <MemoryPhoto url={memory.thumbnailUrl} style={s.thumbnail} />
        <View style={s.cardInfo}>
          <View style={{ minHeight: 45 * Math.max(1, fontScale) }}>
            <AppText weight="semibold" numberOfLines={2} style={s.cardTitle}>
              {memory.title}
            </AppText>
          </View>
          <View style={s.cardMetadata}>
            <AppText weight="medium" numberOfLines={1} style={s.cardCaption}>
              {memory.source}
            </AppText>
            <AppText numberOfLines={1} style={s.cardCaption}>
              {activity}
            </AppText>
          </View>
        </View>
      </Touch>
    </View>
  );
}

const s = StyleSheet.create({
  content: { paddingHorizontal: 24, paddingTop: 12, paddingBottom: 28 },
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
  filterClear: { fontSize: 15, lineHeight: 21, color: secondaryText },
  resultCount: { fontSize: 12, lineHeight: 17, color: secondaryText },
  filteredCount: { marginLeft: "auto" },
  headingTitle: { fontSize: 18, lineHeight: 25 },
  columns: { marginHorizontal: -columnGap / 2, marginBottom: columnGap },
  column: { width: "50%", paddingHorizontal: columnGap / 2 },
  card: {
    flex: 1,
    borderRadius: 20,
    overflow: "hidden",
    backgroundColor: colors.surface,
    alignItems: "stretch",
    justifyContent: "flex-start",
  },
  thumbnail: { aspectRatio: 166.5 / 200 },
  cardInfo: {
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 12,
    gap: 6,
  },
  cardMetadata: { gap: 2 },
  cardTitle: { fontSize: 16, lineHeight: 22.4, includeFontPadding: false },
  cardCaption: {
    color: secondaryText,
    fontSize: 11,
    lineHeight: 15.4,
    includeFontPadding: false,
  },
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
