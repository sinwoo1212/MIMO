import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAuth } from "../src/auth/AuthProvider";
import { chatService, useChats } from "../src/chat/ChatProvider";
import { chatParticipant, chatTitle } from "../src/chat/model";
import type { SharedMemoryRow } from "../src/chat/types";
import { openExternalLink } from "../src/components/openExternalLink";
import { PhotoViewer } from "../src/components/PhotoViewer";
import { AppText, EmptyState, Loading, Touch } from "../src/components/ui";
import { useApp } from "../src/data/AppProvider";
import { savedMapMemories } from "../src/data/mapPlaceService";
import { entryFromMessage, memorySequence, memoryTargetKey, memoryUuid, type MemoryMessage, type MemoryTarget } from "../src/data/memoryCards";
import { memoryFromShare, type PhotoMemory } from "../src/data/memorySearch";
import { chatPhotoUrl } from "../src/data/photoShare";
import { storageForKey } from "../src/data/storage";
import { copyText } from "../src/friends/clipboard";
import { MapMemoryPlace } from "../src/memory/MapMemoryPlace";
import { ShareHistoryCard, useShareHistory } from "../src/memory/ShareHistoryCard";
import type { Schedule } from "../src/memory/scheduleService";
import { memoryCardRoute } from "../src/memory/memoryCardRoute";
import {
  useMemoryFlow,
  type MemorySelection,
} from "../src/memory/MemoryFlowProvider";
import {
  ActionButton,
  MemoryPhoto,
  MemoryScreen,
  scheduleColors,
} from "../src/memory/components";
import {
  dateLabel,
  groupScheduleStatus,
  koreanProposalLabel,
  proposalLabel,
  proposalStarts,
  schedulePhase,
} from "../src/memory/scheduleModel";
import { useMemorySchedules } from "../src/memory/useSchedule";
import { colors, fonts } from "../src/theme";

type Entry = { comments: string[]; visit?: string };
const emptyEntry: Entry = { comments: [] };

export default function MemoryScreenRoute() {
  const { sharedMemoryId, localMemoryId, savedMemoryId, chatRoomId, messageSeq } = useLocalSearchParams<{
    sharedMemoryId?: string;
    localMemoryId?: string;
    savedMemoryId?: string;
    chatRoomId?: string;
    messageSeq?: string;
  }>();
  const { selection } = useMemoryFlow();
  const { session } = useAuth();
  const { data, ready, loadError, retry } = useApp();
  if (chatRoomId !== undefined || messageSeq !== undefined) {
    const seq = typeof messageSeq === "string" ? memorySequence(messageSeq) : undefined;
    if (!session || typeof chatRoomId !== "string" || !memoryUuid.test(chatRoomId) || seq === undefined) return <MemoryUnavailable />;
    return <AttachmentDetail key={`${session.userId}:${chatRoomId}:${seq}`} userId={session.userId} roomId={chatRoomId} seq={seq} />;
  }
  if (savedMemoryId !== undefined) {
    if (!session || typeof savedMemoryId !== "string" || !savedMemoryId || savedMemoryId.length > 180) return <MemoryUnavailable />;
    return <SavedMapDetail key={`${session.userId}:${savedMemoryId}`} id={savedMemoryId} userId={session.userId} />;
  }
  if (localMemoryId !== undefined) {
    if (!session || typeof localMemoryId !== "string") return <MemoryUnavailable />;
    if (loadError) return <MemoryUnavailable retry={retry} />;
    if (!ready) return <MemoryScreen title="기억 상세"><Loading /></MemoryScreen>;
    const memory = data.links.find(link => link.id === localMemoryId);
    return memory ? <PersistedMemoryDetail userId={session.userId} selection={{ memory }}
      target={{ kind: "local", id: localMemoryId }} /> : <MemoryUnavailable />;
  }
  if (session && sharedMemoryId !== undefined) {
    if (
      typeof sharedMemoryId !== "string" ||
      !memoryUuid.test(sharedMemoryId)
    ) {
      return (
        <MemoryScreen title="기억 상세">
          <EmptyState title="기억을 열 수 없어요." />
        </MemoryScreen>
      );
    }
    return (
      <SharedMemoryDetail
        key={`${session.userId}:${sharedMemoryId}`}
        id={sharedMemoryId}
        userId={session.userId}
      />
    );
  }
  if (!selection || !session)
    return (
      <MemoryScreen title="기억 상세">
        <EmptyState title="검색에서 기억을 다시 선택해주세요." />
      </MemoryScreen>
    );
  const key =
    "mimo-memory-" +
    JSON.stringify([
      session.userId,
      selection.roomId ?? "saved",
      selection.memory.id,
    ]);
  return <MemoryDetail key={key} storageKey={key} selection={selection} />;
}

function MemoryUnavailable({ retry }: { retry?: () => void }) {
  return <MemoryScreen title="기억 상세"><EmptyState title={retry ? "기억을 불러오지 못했어요." : "기억을 볼 수 없어요."}>
    {retry && <ActionButton title="다시 시도" secondary onPress={retry} />}
  </EmptyState></MemoryScreen>;
}

function PersistedMemoryDetail({ userId, selection, target, entryId }: {
  userId: string; selection: MemorySelection; target: MemoryTarget; entryId?: string;
}) {
  const key = "mimo-memory-" + JSON.stringify([userId, selection.roomId ?? "saved", entryId ?? selection.memory.id]);
  return <MemoryDetail key={key} storageKey={key} selection={selection} related={<RelatedMemories userId={userId} target={target} />} />;
}

function SavedMapDetail({ id, userId }: { id: string; userId: string }) {
  const [attempt, setAttempt] = useState(0);
  const [record, setRecord] = useState<Awaited<ReturnType<typeof savedMapMemories>>[number] | null>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const request = new AbortController();
    void savedMapMemories(userId, [id], request.signal).then(([memory]) => {
      if (!request.signal.aborted) setRecord(memory ?? null);
    }).catch(() => { if (!request.signal.aborted) setFailed(true); });
    return () => request.abort();
  }, [id, userId, attempt]);
  if (failed) return <MemoryUnavailable retry={() => { setFailed(false); setAttempt(value => value + 1); }} />;
  if (record === undefined) return <MemoryScreen title="기억 상세"><Loading /></MemoryScreen>;
  return record ? <PersistedMemoryDetail userId={userId} selection={{ memory: record }}
    target={{ kind: "saved", id }} /> : <MemoryUnavailable />;
}

function AttachmentDetail({ seq, roomId, userId }: { seq: number; roomId: string; userId: string }) {
  const { chats } = useChats();
  const [row, setRow] = useState<MemoryMessage | null>();
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  useFocusEffect(useCallback(() => {
    const request = new AbortController();
    setRow(undefined);
    setFailed(false);
    void chatService.memoryMessages([seq], request.signal, roomId).then(([message]) => {
      if (!request.signal.aborted) setRow(message?.room_id === roomId ? message : null);
    }).catch(() => { if (!request.signal.aborted) setFailed(true); });
    return () => request.abort();
  }, [seq, roomId, attempt]));

  if (failed) return <MemoryUnavailable retry={() => setAttempt(value => value + 1)} />;
  if (row === undefined) return <MemoryScreen title="기억 상세"><Loading /></MemoryScreen>;
  const entry = row && entryFromMessage(row, userId);
  if (!row || !entry) return <MemoryUnavailable />;
  const { memory, target } = entry;
  const chat = chats.find(item => item.id === roomId);
  if ("photoPath" in memory) return <PhotoMemoryDetail memory={memory}
    related={<RelatedMemories userId={userId} target={target} />} />;
  const peer = chatParticipant(chat, row.sender_id);
  return <PersistedMemoryDetail userId={userId} selection={{ memory, peer, roomId }}
    target={target} entryId={`${seq}:0`} />;
}

function MemoryDetailHeading({ hero, source, title, badge }: { hero: ReactNode; source: string; title: string; badge?: ReactNode }) {
  return <>
    {hero}
    <View style={s.titleGroup}>
      <View style={s.sourceRow}>
        <AppText style={[s.small, { flex: 1 }]} numberOfLines={1}>{source}</AppText>
        {badge}
      </View>
      <AppText accessibilityRole="header" weight="bold" style={s.title}>{title}</AppText>
    </View>
  </>;
}

function PhotoMemoryDetail({ memory, related }: { memory: PhotoMemory; related: ReactNode }) {
  const { session } = useAuth();
  const history = useShareHistory(memory, session?.userId);
  const [uri, setUri] = useState<string>();
  const [failed, setFailed] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useFocusEffect(useCallback(() => {
    let active = true;
    setUri(undefined);
    setFailed(false);
    const refresh = () => {
      void chatPhotoUrl(memory.photoPath).then(url => {
        if (active) { setUri(url); setFailed(false); }
      }).catch(() => {
        if (active) { setUri(undefined); setExpanded(false); setFailed(true); }
      });
    };
    refresh();
    const timer = setInterval(refresh, 240000);
    return () => { active = false; clearInterval(timer); setExpanded(false); };
  }, [memory.photoPath, attempt]));
  return <MemoryScreen title="기억 상세">
    <ScrollView contentContainerStyle={s.content} refreshControl={<RefreshControl refreshing={history.loading} onRefresh={history.refresh} />}>
      <MemoryDetailHeading title={memory.title} source={memory.source} hero={uri
        ? <Touch accessibilityLabel="사진 크게 보기" onPress={() => setExpanded(true)}>
          <MemoryPhoto url={uri} style={[s.hero, { width: "100%" }]} />
        </Touch>
        : <MemoryPhoto style={s.hero} />} />
      {failed && <EmptyState title="사진을 불러오지 못했어요.">
        <ActionButton title="다시 시도" secondary onPress={() => setAttempt(value => value + 1)} />
      </EmptyState>}
      <ShareHistoryCard memory={memory} userId={session?.userId} history={history} />
      {!!memory.note && <View style={s.panel}><AppText>{memory.note}</AppText></View>}
      {related}
    </ScrollView>
    {!!uri && expanded && <PhotoViewer uri={uri} title={memory.title} onClose={() => setExpanded(false)} />}
  </MemoryScreen>;
}

const relatedDate = new Intl.DateTimeFormat("ko-KR", { dateStyle: "medium", timeStyle: "short" });

function RelatedMemories({ userId, target }: { userId: string; target: MemoryTarget }) {
  const { openedCard } = useMemoryFlow();
  const { chats } = useChats();
  const targetKey = memoryTargetKey(target);
  if (openedCard?.userId !== userId || !openedCard.group.entries.some(entry => memoryTargetKey(entry.target) === targetKey)) return null;
  const rooms = new Map(chats.map(chat => [chat.id, chatTitle(chat)]));
  const others = openedCard.group.entries.filter(entry => memoryTargetKey(entry.target) !== targetKey
    && (!entry.memory.roomId || rooms.has(entry.memory.roomId)));
  if (!others.length) return null;
  return <View style={s.panel}>
    <AppText weight="bold" style={s.panelTitle}>연결된 기록</AppText>
    {others.map(({ memory, target: next }) => <Touch key={memoryTargetKey(next)} style={s.relatedRow}
      onPress={() => router.replace(memoryCardRoute(next))}>
      <AppText>{[relatedDate.format(new Date(memory.createdAt)), memory.roomId && rooms.get(memory.roomId)].filter(Boolean).join(" · ")}</AppText>
    </Touch>)}
  </View>;
}

function SharedMemoryDetail({ id, userId }: { id: string; userId: string }) {
  const { chats } = useChats();
  const [row, setRow] = useState<SharedMemoryRow | null>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const request = new AbortController();
    void chatService
      .sharedMemory(id, request.signal)
      .then((result) => {
        if (!request.signal.aborted) setRow(result);
      })
      .catch(() => {
        if (!request.signal.aborted) setFailed(true);
      });
    return () => request.abort();
  }, [id, attempt]);

  if (row === undefined)
    return (
      <MemoryScreen title="기억 상세">
        {failed ? (
          <EmptyState title="기억을 불러오지 못했어요.">
            <ActionButton
              title="다시 시도"
              secondary
              onPress={() => {
                setFailed(false);
                setAttempt((value) => value + 1);
              }}
            />
          </EmptyState>
        ) : (
          <Loading />
        )}
      </MemoryScreen>
    );

  const memory = row && memoryFromShare(row, userId);
  if (!row || !memory)
    return (
      <MemoryScreen title="기억 상세">
        <EmptyState title="기억을 열 수 없어요." />
      </MemoryScreen>
    );
  const chat = chats.find((chat) => chat.id === row.room_id);
  const peer = chatParticipant(chat, row.sender_id);
  // Preserve local comments and visit notes for details opened before the backfill.
  return (
    <PersistedMemoryDetail
      userId={userId}
      entryId={`${row.first_message_seq}:0`}
      target={{ kind: "shared", id }}
      selection={{ memory, peer, roomId: row.room_id }}
    />
  );
}

function MemoryDetail({
  selection,
  storageKey,
  related,
}: {
  selection: MemorySelection;
  storageKey: string;
  related?: ReactNode;
}) {
  const { memory, peer } = selection;
  const { session } = useAuth();
  const { chats, ready: chatsReady } = useChats();
  const { data } = useApp();
  const history = useShareHistory(memory, session?.userId);
  const shares = useMemo(() => history.rows ?? [], [history.rows]);
  const localScheduleKey = memory.sharedMemoryId ? data.links.find(link => link.url === memory.url)?.id ?? memory.id : memory.id;
  const {
    schedules: loadedSchedules,
    error: scheduleError,
    retry: retrySchedule,
  } = useMemorySchedules(
    memory.sharedMemoryId,
    selection.roomId ?? memory.roomId,
    localScheduleKey,
    shares,
  );
  const schedules = chatsReady ? loadedSchedules?.filter(item => chats.some(chat => chat.id === item.room_id)) : loadedSchedules;
  const [selectedSchedule, setSelectedSchedule] = useState<string>();
  const { begin, select } = useMemoryFlow();
  const insets = useSafeAreaInsets();
  const [entry, setEntry] = useState<Entry>();
  const [editor, setEditor] = useState<"comment" | "visit">();
  const [draft, setDraft] = useState("");
  const [menu, setMenu] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const saving = useRef(false);
  const author =
    memory.direction === "received" ? (peer?.name ?? "친구") : "나";

  useEffect(() => {
    let active = true;
    void storageForKey(storageKey)
      .read()
      .then((raw) => {
        const value: Entry = raw ? JSON.parse(raw) : emptyEntry;
        if (
          !Array.isArray(value.comments) ||
          value.comments.some((item) => typeof item !== "string") ||
          (value.visit !== undefined && typeof value.visit !== "string")
        )
          throw new Error();
        if (active) {
          setEntry(value);
          setError("");
        }
      })
      .catch(() => {
        if (active)
          setError("기억 기록을 불러오지 못했어요. 다시 시도해주세요.");
      });
    return () => {
      active = false;
    };
  }, [storageKey, loadAttempt]);

  function openEditor(kind: "comment" | "visit") {
    if (!entry) return;
    setError("");
    setDraft(kind === "visit" ? (entry.visit ?? "") : "");
    setEditor(kind);
  }

  async function saveEntry() {
    if (
      !entry ||
      !editor ||
      saving.current ||
      (editor === "comment" && !draft.trim())
    )
      return;
    const next =
      editor === "comment"
        ? { ...entry, comments: [...entry.comments, draft.trim()] }
        : { ...entry, visit: draft.trim() };
    saving.current = true;
    setBusy(true);
    setError("");
    try {
      await storageForKey(storageKey).write(JSON.stringify(next));
      setEntry(next);
      setEditor(undefined);
      setStatus(editor === "comment" ? "댓글을 남겼어요." : "추억을 남겼어요.");
    } catch {
      setError("기록을 저장하지 못했어요. 다시 시도해주세요.");
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  const [original, setOriginal] = useState(false);
  const openOriginal = () =>
    memory.screenshot
      ? setOriginal(true)
      : openExternalLink(memory.url, data.settings.confirmExternalLinks);
  const shareRooms = new Set(shares.map(row => row.room_id));
  const standaloneSchedules = schedules?.filter(item => !shareRooms.has(item.room_id));
  function renderAppointment(schedules: Schedule[] | undefined, row?: MemoryMessage) {
    const room = row && chats.find(chat => chat.id === row.room_id);
  const schedule =
    schedules?.find((item) => item.id === selectedSchedule) ?? schedules?.[0];
  const group =
    schedule && groupScheduleStatus(schedule, session?.userId ?? "");
  const phase =
    group?.phase ??
    (schedule && schedulePhase(schedule, session?.userId ?? ""));
  const recommendation =
    phase === "recommend" && schedule
      ? (group?.starts ??
          proposalStarts(
            schedule.organizer_hours,
            schedule.guest_hours ?? [],
          ))[0]
      : undefined;
  const confirmed = phase === "confirmed";

    return (<View style={row ? s.appointment : [s.panel, s.appointment]}>
          {confirmed && (
            <AppText weight="semibold" style={s.confirmedLabel}>
              일정 확정
            </AppText>
          )}
          <AppText weight="bold" style={s.panelTitle}>
            {row && room ? chatTitle(room) + (room.kind === "group" ? "의 일정" : "님과의 일정") : "우리의 다음 약속"}
          </AppText>
          {schedule ? (
            <>
              <AppText weight="semibold" style={s.appointmentDate}>
                {dateLabel(schedule.visit_date)}
              </AppText>
              {group && (
                <AppText style={s.small}>
                  {group.name} · {group.participants.length}명
                </AppText>
              )}
              {schedule.time_zone !==
                Intl.DateTimeFormat().resolvedOptions().timeZone && (
                <AppText style={s.small}>{schedule.time_zone} 기준</AppText>
              )}
              {confirmed && schedule.proposed_start != null ? (
                <>
                  <AppText weight="bold" style={s.appointmentTime}>
                    {koreanProposalLabel(schedule.proposed_start)}
                  </AppText>
                  {(!group || group.organizer) && (
                    <ActionButton
                      title="일정 변경"
                      onPress={() => {
                        const linkedChat = chats.find(
                          (chat) => chat.id === schedule.room_id,
                        );
                        const linkedPeer =
                          linkedChat?.kind === "group"
                            ? undefined
                            : (linkedChat?.peer ?? peer);
                        begin(
                          {
                            ...selection,
                            peer: linkedPeer,
                            roomId: schedule.room_id,
                            previousScheduleId: schedule.id,
                            scheduleTimeZone: schedule.time_zone,
                            memory: {
                              ...memory,
                              sharedMemoryId:
                                schedule.shared_memory_id ?? (schedule.room_id === (selection.roomId ?? memory.roomId) ? memory.sharedMemoryId : undefined),
                            },
                          },
                          schedule.visit_date,
                        );
                        router.push("/schedule/date");
                      }}
                    />
                  )}
                </>
              ) : (
                <>
                  <AppText style={s.small}>
                    {phase === "cancelled"
                      ? "일정이 취소됐어요."
                      : recommendation != null
                        ? "추천 시간 " + proposalLabel(recommendation)
                        : schedule.proposed_start != null
                          ? proposalLabel(schedule.proposed_start)
                          : phase === "respond"
                            ? "가능한 시간을 골라주세요."
                            : phase === "waiting"
                              ? group
                                ? "참여자의 가능 시간을 기다리고 있어요."
                                : "상대의 가능 시간을 기다리고 있어요."
                              : "공통 가능 시간 없음"}
                  </AppText>
                  {group && phase !== "cancelled" && (
                    <AppText style={s.small}>{group.progress}</AppText>
                  )}
                  {phase === "cancelled" ? (
                    <ActionButton
                      title="새 날짜 정하기"
                      calendarIcon
                      onPress={() => {
                        begin({
                          ...selection,
                          roomId: schedule.room_id,
                          peer: room?.kind === "group" ? undefined : room?.peer ?? peer,
                          memory: { ...memory, sharedMemoryId: schedule.shared_memory_id ?? (schedule.room_id === (selection.roomId ?? memory.roomId) ? memory.sharedMemoryId : undefined) },
                          previousScheduleId: schedule.id,
                          scheduleTimeZone: schedule.time_zone,
                        });
                        router.push("/schedule/date");
                      }}
                    />
                  ) : (
                    <ActionButton
                      title={
                        phase === "respond"
                          ? "가능 시간 고르기"
                          : phase === "waiting"
                            ? "공유한 시간 보기"
                            : phase === "noOverlap"
                              ? "가능 시간 다시 고르기"
                              : phase === "accept"
                                ? "제안 확인"
                                : phase === "proposed"
                                  ? "수락 대기 · 제안 보기"
                                  : "공통 시간 확인"
                      }
                      onPress={() =>
                        phase === "respond" || phase === "noOverlap"
                          ? router.push({
                              pathname: "/schedule/hours",
                              params: { proposal: schedule.id },
                            })
                          : router.push({
                              pathname: "/schedule/[id]",
                              params: { id: schedule.id },
                            })
                      }
                    />
                  )}
                </>
              )}
            </>
          ) : scheduleError ? (
            <ActionButton
              title="일정 다시 불러오기"
              secondary
              onPress={retrySchedule}
            />
          ) : !schedules ? (
            <Loading />
          ) : (
            <>
              <AppText style={s.small}>
                {room
                  ? chatTitle(room) + (room.kind === "group" ? "에서" : "님과") + " 가능한 시간을 모아 약속을 잡아보세요."
                  : peer
                  ? peer.name + "님과 가능한 시간을 모아 약속을 잡아보세요."
                  : "친구와 가능한 시간을 모아 약속을 잡아보세요."}
              </AppText>
              <ActionButton
                title="날짜 정하기"
                calendarIcon
                onPress={() => {
                  begin({
                    ...selection,
                    roomId: row?.room_id ?? selection.roomId ?? memory.roomId,
                    peer: room?.kind === "group" ? undefined : room?.peer ?? peer,
                    memory: { ...memory, sharedMemoryId: row ? row.shared_memory_id ?? undefined : memory.sharedMemoryId },
                  });
                  router.push("/schedule/date");
                }}
              />
            </>
          )}
          {!!schedules && schedules.length > 1 && (
            <View accessibilityRole="radiogroup" style={s.scheduleList}>
              <AppText weight="semibold">연결된 일정</AppText>
              {schedules.map((item) => {
                const room = chats.find((chat) => chat.id === item.room_id);
                const name =
                  item.group_name ?? (room ? chatTitle(room) : peer?.name);
                const selected = item.id === schedule?.id;
                return (
                  <Touch
                    key={item.id}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: selected }}
                    style={[s.scheduleOption, selected && s.selectedSchedule]}
                    onPress={() => setSelectedSchedule(item.id)}
                  >
                    <AppText weight={selected ? "semibold" : "regular"}>
                      {dateLabel(item.visit_date)}
                      {name ? " · " + name : ""}
                    </AppText>
                    <AppText style={s.small}>
                      {item.cancelled_at
                        ? "일정 취소"
                        : item.confirmed_at
                          ? "일정 확정"
                          : "일정 조율 중"}
                      {item.proposed_start != null
                        ? " · " + proposalLabel(item.proposed_start)
                        : ""}
                    </AppText>
                  </Touch>
                );
              })}
            </View>
          )}
          <ActionButton
            title={
              entry?.visit === undefined
                ? "다녀왔어요 · 추억 남기기"
                : "다녀왔어요 · 추억 수정하기"
            }
            secondary
            disabled={!entry}
            onPress={() => openEditor("visit")}
            style={s.visitAction}
          />
          {!!entry?.visit && <AppText style={s.small}>{entry.visit}</AppText>}
        </View>);
  }
  const primaryActions = (
    <View style={s.actions}>
      <ActionButton title="원본 콘텐츠 열기  ↗" onPress={openOriginal} />
      <ActionButton
        title="친구에게 다시 공유하기"
        secondary
        onPress={() => {
          select(selection);
          router.push({ pathname: "/save", params: { memoryShare: "1" } });
        }}
      />
    </View>
  );
  const editorTitle = editor === "visit" ? "추억 남기기" : "댓글 남기기";
  return (
    <MemoryScreen
      title="기억 상세"
      action={
        <Touch accessibilityLabel="기억 더보기" onPress={() => setMenu(true)}>
          <AppText style={s.more}>···</AppText>
        </Touch>
      }
    >
      <ScrollView
        contentContainerStyle={s.content}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={history.loading} onRefresh={() => { history.refresh(); retrySchedule(); }} />}
      >
        <MemoryDetailHeading title={memory.title} source={memory.source}
          hero={<MemoryPhoto url={memory.thumbnailUrl} style={s.hero} />}
          badge={<AppText style={s.badge}>
              {memory.direction ? "공유함" : "저장함"}
            </AppText>} />
        <ShareHistoryCard key={session?.userId} memory={memory} userId={session?.userId} history={history}
          appointment={row => {
            const roomSchedules = schedules?.filter(item => item.room_id === row.room_id);
            const active = roomSchedules?.find(item => item.id === selectedSchedule) ?? roomSchedules?.[0];
            const confirmed = !!active?.confirmed_at && !active.cancelled_at;
            return { confirmed, status: confirmed ? "일정 확정" : active?.cancelled_at ? "일정 취소" : active ? "일정 조율 중" : scheduleError ? "조회 실패" : !schedules ? "확인 중" : "날짜 미정", content: renderAppointment(roomSchedules, row) };
          }} />
        {related}
        <MapMemoryPlace memory={memory} />
        {memory.screenshot?.place && (
          <View style={s.panel}>
            <AppText weight="bold" style={s.panelTitle}>
              저장한 장소
            </AppText>
            {!!(
              memory.screenshot.place.name || memory.screenshot.place.type
            ) && (
              <AppText>
                {[memory.screenshot.place.name, memory.screenshot.place.type]
                  .filter(Boolean)
                  .join(" · ")}
              </AppText>
            )}
            {!!memory.screenshot.place.region && (
              <AppText>{memory.screenshot.place.region}</AppText>
            )}
            {!!memory.screenshot.place.address && (
              <AppText>{memory.screenshot.place.address}</AppText>
            )}
            {!!memory.screenshot.keywords.length && (
              <AppText style={s.small}>
                검색 키워드 · {memory.screenshot.keywords.join(", ")}
              </AppText>
            )}
          </View>
        )}
        {(!history.rows?.length || !!standaloneSchedules?.length || !!scheduleError) && renderAppointment(standaloneSchedules)}
        {(!!memory.note || !!entry?.comments.length || !!error) && <View style={s.panel}>
          <AppText weight="bold" style={s.panelTitle}>
            우리의 메모
          </AppText>
          {!!memory.note && (
            <AppText style={s.small}>
              {author} “{memory.note}”
            </AppText>
          )}
          {entry?.comments.length
            ? entry.comments.map((comment, index) => (
                <AppText style={s.small} key={index}>
                  나 “{comment}”
                </AppText>
              ))
            : entry && (
                <AppText style={s.small}>
                  아직 댓글이 없어요. 첫 이야기를 남겨보세요.
                </AppText>
              )}
          <Touch
            onPress={() => openEditor("comment")}
            disabled={!entry}
            accessibilityLabel="댓글 남기기"
            hitSlop={12}
            style={s.comment}
          >
            <AppText weight="medium" style={s.commentLabel}>
              ＋ 댓글 남기기
            </AppText>
          </Touch>
          {!editor && !!error && (
            <>
              <AppText accessibilityRole="alert" style={s.error}>
                {error}
              </AppText>
              {!entry && (
                <ActionButton
                  title="다시 불러오기"
                  secondary
                  onPress={() => setLoadAttempt((value) => value + 1)}
                />
              )}
            </>
          )}
        </View>}
        {!!status && (
          <AppText accessibilityLiveRegion="polite" style={s.small}>
            {status}
          </AppText>
        )}
      </ScrollView>
      {primaryActions}
      <Modal visible={original} onRequestClose={() => setOriginal(false)}>
        <MemoryScreen title="스크린샷 원본" onBack={() => setOriginal(false)}>
          <ScrollView contentContainerStyle={{ flexGrow: 1 }}>
            <MemoryPhoto
              url={memory.thumbnailUrl}
              contain
              style={{ flex: 1, minHeight: 600 }}
            />
          </ScrollView>
        </MemoryScreen>
      </Modal>
      <Modal
        visible={menu || !!editor}
        transparent
        animationType="fade"
        onRequestClose={() => {
          if (!busy) {
            setMenu(false);
            setEditor(undefined);
            setError("");
          }
        }}
      >
        <KeyboardAvoidingView
          style={s.overlay}
          behavior={Platform.OS === "ios" ? "padding" : undefined}
        >
          <Pressable
            accessible={false}
            style={StyleSheet.absoluteFill}
            disabled={busy}
            onPress={() => {
              setMenu(false);
              setEditor(undefined);
              setError("");
            }}
          />
          <View
            accessibilityViewIsModal
            style={[s.sheet, { paddingBottom: Math.max(24, insets.bottom) }]}
          >
            {menu ? (
              <>
                <AppText weight="bold" style={s.panelTitle}>
                  기억 더보기
                </AppText>
                <ActionButton title="댓글 남기기" secondary disabled={!entry} onPress={() => { setMenu(false); openEditor("comment"); }} />
                <ActionButton title="추억 남기기" secondary disabled={!entry} onPress={() => { setMenu(false); openEditor("visit"); }} />
                <ActionButton title="친구와 약속 조율하기" secondary onPress={() => {
                  setMenu(false);
                  begin({ ...selection, roomId: selection.roomId ?? memory.roomId });
                  router.push("/schedule/date");
                }} />
                {!!error && <AppText accessibilityRole="alert" style={s.error}>{error}</AppText>}
                {!entry && <ActionButton title="기록 다시 불러오기" secondary onPress={() => setLoadAttempt(value => value + 1)} />}
                <ActionButton
                  secondary
                  disabled={!!memory.screenshot}
                  title="링크 복사"
                  onPress={() => {
                    setMenu(false);
                    void copyText(memory.url)
                      .then(() => setStatus("링크를 복사했어요."))
                      .catch(() => setStatus("링크를 복사하지 못했어요."));
                  }}
                />
                <ActionButton
                  secondary
                  title="닫기"
                  onPress={() => setMenu(false)}
                />
              </>
            ) : (
              <>
                <AppText weight="bold" style={s.panelTitle}>
                  {editorTitle}
                </AppText>
                <TextInput
                  accessibilityLabel={editorTitle}
                  multiline
                  maxLength={500}
                  value={draft}
                  onChangeText={setDraft}
                  editable={!busy}
                  placeholder={
                    editor === "visit"
                      ? "오늘의 추억을 남겨보세요"
                      : "댓글을 입력해주세요"
                  }
                  placeholderTextColor={colors.muted}
                  style={s.input}
                />
                {!!error && (
                  <AppText accessibilityRole="alert" style={s.error}>
                    {error}
                  </AppText>
                )}
                <ActionButton
                  title={busy ? "저장 중…" : "저장하기"}
                  disabled={busy || (editor === "comment" && !draft.trim())}
                  onPress={() => {
                    void saveEntry();
                  }}
                />
                <ActionButton
                  title="취소"
                  secondary
                  disabled={busy}
                  onPress={() => {
                    setEditor(undefined);
                    setError("");
                  }}
                />
              </>
            )}
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </MemoryScreen>
  );
}

const s = StyleSheet.create({
  content: {
    flexGrow: 1,
    paddingHorizontal: 24,
    paddingTop: 12,
    paddingBottom: 24,
    gap: 20,
  },
  hero: { aspectRatio: 345 / 195, borderRadius: 24 },
  relatedRow: { alignSelf: "stretch", minHeight: 44 },
  more: { fontSize: 24, letterSpacing: 1, color: scheduleColors.caption },
  titleGroup: { gap: 8 },
  sourceRow: {
    minHeight: 23,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  badge: {
    fontSize: 11,
    lineHeight: 17,
    color: scheduleColors.caption,
    paddingHorizontal: 8,
  },
  title: { fontSize: 25, lineHeight: 35 },
  small: { fontSize: 12, lineHeight: 18, color: scheduleColors.caption },
  panel: {
    borderRadius: 24,
    backgroundColor: colors.surface,
    padding: 16,
    gap: 10,
  },
  appointment: { gap: 12 },
  confirmedLabel: { fontSize: 12, lineHeight: 17 },
  appointmentDate: { fontSize: 18, lineHeight: 25 },
  appointmentTime: { fontSize: 22, lineHeight: 30 },
  scheduleList: { gap: 6, marginTop: 4 },
  scheduleOption: { alignItems: "flex-start", padding: 8, borderRadius: 10 },
  selectedSchedule: { backgroundColor: scheduleColors.background },
  panelTitle: { fontSize: 16, lineHeight: 22 },
  visitAction: { minHeight: 48, paddingVertical: 8 },
  comment: { minHeight: 18, alignSelf: "flex-start", alignItems: "flex-start" },
  commentLabel: { fontSize: 13, lineHeight: 18 },
  actions: {
    gap: 10,
    paddingTop: 12,
    paddingHorizontal: 24,
    paddingBottom: 12,
    backgroundColor: colors.background,
  },
  overlay: {
    flex: 1,
    justifyContent: "flex-end",
    backgroundColor: "rgba(0,0,0,0.36)",
  },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 24,
    gap: 10,
  },
  input: {
    minHeight: 100,
    borderRadius: 16,
    backgroundColor: scheduleColors.background,
    padding: 14,
    color: colors.text,
    fontFamily: fonts.regular,
    textAlignVertical: "top",
  },
  error: { color: colors.error, fontSize: 13 },
});
