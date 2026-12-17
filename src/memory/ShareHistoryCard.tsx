import { router, useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { chatService, useChats } from '../chat/ChatProvider';
import { chatTitle } from '../chat/model';
import type { Chat } from '../chat/types';
import { AppText, Loading, Touch } from '../components/ui';
import type { MemoryMessage } from '../data/memoryCards';
import type { SearchMemory } from '../data/memorySearch';
import { Avatar } from '../friends/components';
import { colors } from '../theme';
import { ActionButton, scheduleColors } from './components';
import { firstSharePerRoom, matchingShareEvents, shareContentKey } from './shareHistoryModel';

const timestamp = new Intl.DateTimeFormat('ko-KR', { year: 'numeric', month: '2-digit', day: '2-digit', hour: 'numeric', minute: '2-digit' });

export function useShareHistory(memory: SearchMemory, userId?: string) {
  const key = shareContentKey(memory);
  const { chats, ready } = useChats();
  const [result, setResult] = useState<{ key: string; userId: string; rows: MemoryMessage[] }>();
  const [failure, setFailure] = useState<{ key: string; userId: string }>();
  const [attempt, setAttempt] = useState(0);
  const [loading, setLoading] = useState(false);
  // A membership change invalidates the previous response as well as refetching it.
  const roomsKey = JSON.stringify(chats.map(chat => chat.id).sort());
  useFocusEffect(useCallback(() => {
    if (!key || !userId) return;
    const request = new AbortController();
    setLoading(true);
    setFailure(undefined);
    void chatService.memoryShareHistory(key, request.signal).then(rows => {
      if (!request.signal.aborted) setResult({ key, userId, rows: matchingShareEvents(rows, key) });
    }).catch(() => {
      if (!request.signal.aborted) {
        setResult(undefined);
        setFailure({ key, userId });
      }
    }).finally(() => {
      if (!request.signal.aborted) setLoading(false);
    });
    return () => request.abort();
  }, [key, userId, attempt, roomsKey]));
  const rows = useMemo(() => {
    if (!key || !userId) return [];
    if (result?.key !== key || result.userId !== userId) return undefined;
    const rooms = new Set<string>(JSON.parse(roomsKey));
    return ready ? result.rows.filter(row => rooms.has(row.room_id)) : result.rows;
  }, [result, key, userId, roomsKey, ready]);
  return { rows, loading: !!key && !!userId && loading,
    error: !!key && !!userId && failure?.key === key && failure.userId === userId,
    refresh: () => setAttempt(value => value + 1) };
}

type History = ReturnType<typeof useShareHistory>;
type Appointment = { status: string; confirmed?: boolean; content: ReactNode };

export function ShareHistoryCard({ memory, userId, history, appointment }: {
  memory: SearchMemory; userId?: string; history: History;
  appointment?(row: MemoryMessage): Appointment;
}) {
  const { chats } = useChats();
  const [showAll, setShowAll] = useState(false);
  const rows = history.rows ?? [];
  const roomHeads = new Set(firstSharePerRoom(rows).map(row => row.seq));
  const shown = appointment || showAll ? rows : rows.slice(0, 1);
  return <View style={s.card}>
    {history.error && <View style={s.message}>
      <AppText accessibilityRole="alert" style={s.error}>공유 기록을 불러오지 못했어요.</AppText>
      <ActionButton secondary title="다시 시도" onPress={history.refresh} />
    </View>}
    {history.rows === undefined ? (!history.error && <Loading />) : !rows.length ? <View style={s.message}>
      <View style={s.row}>
        <View style={s.fallback}><AppText>{memory.direction === 'received' ? '친구' : '나'}</AppText></View>
        <View style={s.detail}>
          <AppText weight="semibold">{memory.direction === 'received' ? '공유받은 기억이에요' : memory.direction === 'sent' ? '공유한 기억이에요' : '기억을 저장했어요'}</AppText>
          <AppText style={s.caption}>{timestamp.format(new Date(memory.createdAt))}</AppText>
        </View>
      </View>
      <Tags tags={memory.tags ?? []} />
    </View> : <>
      {!!memory.tags?.some(tag => !rows.some(row => (row.link_share?.tags ?? row.photo_share?.tags ?? []).includes(tag))) &&
        <View style={s.message}><Tags tags={memory.tags} /></View>}
      {shown.map(row => <ShareEvent key={row.seq} row={row} userId={userId}
        chat={chats.find(chat => chat.id === row.room_id)}
        appointment={roomHeads.has(row.seq) ? appointment?.(row) : undefined} />)}
      {!appointment && rows.length > 1 && <Touch accessibilityRole="button" accessibilityState={{ expanded: showAll }}
        onPress={() => setShowAll(value => !value)} style={s.listToggle}>
        <AppText style={s.caption}>{showAll ? '공유 기록 접기' : `공유 기록 ${rows.length}건 보기`}</AppText><Arrow open={showAll} />
      </Touch>}
    </>}
  </View>;
}

function Tags({ tags }: { tags: readonly string[] }) {
  return !!tags.length && <View style={s.tags}>{tags.map(tag => <AppText key={tag} style={s.tag}>{tag}</AppText>)}</View>;
}
function Arrow({ open }: { open: boolean }) {
  return <View style={[s.arrow, { transform: [{ rotate: open ? '225deg' : '45deg' }] }]} />;
}
function ShareEvent({ row, chat, userId, appointment }: { row: MemoryMessage; chat?: Chat; userId?: string; appointment?: Appointment }) {
  const [expanded, setExpanded] = useState<boolean>();
  const open = expanded ?? !!appointment?.confirmed;
  const profile = chat?.kind !== 'group' ? chat?.peer : undefined;
  const name = chat ? chatTitle(chat) : '공유한 채팅';
  const sent = row.sender_id === userId;
  const activity = chat?.kind === 'group' ? `${name}에서 ${sent ? '공유했어요' : '받았어요'}`
    : `${name}${sent ? '님과 공유했어요' : '님에게 받았어요'}`;
  return <View style={s.event}>
    <View style={s.row}>
      <View style={s.profile}>{profile ? <Avatar profile={profile} size={36} /> : <View style={s.fallback}><AppText>{chat?.kind === 'group' ? '그룹' : '?'}</AppText></View>}</View>
      <View style={s.detail}>
        <AppText style={s.activity} numberOfLines={2}>{activity}</AppText>
        <View style={s.metadata}><Tags tags={row.link_share?.tags ?? row.photo_share?.tags ?? []} />
          <AppText style={s.caption}>{timestamp.format(new Date(row.created_at))}</AppText></View>
      </View>
      <Touch accessibilityLabel={`${name} ${open ? '접기' : '펼치기'}`} accessibilityState={{ expanded: open }}
        onPress={() => setExpanded(!open)} style={s.scheduleToggle}>
        {!!appointment && <AppText style={[s.status, appointment.confirmed && s.dateStatus]}>{appointment.status}</AppText>}
        <Arrow open={open} />
      </Touch>
    </View>
    {open && <View style={s.schedule}>
      {appointment?.content}
      {!!chat && <ActionButton title="관련 채팅 보기" secondary onPress={() => router.push({ pathname: '/chat/[id]', params: { id: row.room_id } })} />}
    </View>}
  </View>;
}

const s = StyleSheet.create({
  card: { backgroundColor: colors.surface, borderRadius: 24, paddingHorizontal: 16, paddingVertical: 4 },
  message: { gap: 10, paddingVertical: 16 },
  event: { paddingVertical: 14, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line },
  row: { flexDirection: 'row', gap: 12, alignItems: 'center' },
  profile: { alignItems: 'center', width: 36 },
  fallback: { width: 36, height: 36, borderRadius: 18, backgroundColor: colors.background, alignItems: 'center', justifyContent: 'center' },
  detail: { flex: 1, gap: 5 }, activity: { fontSize: 14, lineHeight: 20 },
  caption: { fontSize: 11, lineHeight: 17, color: scheduleColors.caption },
  tags: { flexDirection: 'row', gap: 4, flexWrap: 'wrap' },
  tag: { backgroundColor: colors.background, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 2, fontSize: 11 },
  arrow: { width: 9, height: 9, borderRightWidth: 1.5, borderBottomWidth: 1.5, borderColor: colors.text },
  metadata: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 4 },
  scheduleToggle: { flexDirection: 'row', alignItems: 'center', minHeight: 44, gap: 10, paddingHorizontal: 4 },
  listToggle: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 10, minHeight: 36 },
  status: { fontSize: 11, color: scheduleColors.caption, backgroundColor: colors.background, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3 },
  dateStatus: { backgroundColor: '#EDF8D9', color: colors.text },
  schedule: { marginTop: 12, paddingHorizontal: 16, paddingVertical: 20, borderRadius: 24, borderWidth: 1, borderColor: scheduleColors.line, gap: 12 },
  error: { color: colors.error, fontSize: 12 },
});
