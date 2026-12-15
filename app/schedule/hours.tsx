import { router, useLocalSearchParams, useNavigation } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { FlatList, Modal, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../../src/auth/AuthProvider';
import { ChatAvatar } from '../../src/chat/ChatAvatar';
import { chatService, useChats } from '../../src/chat/ChatProvider';
import { chatTitle, directChat } from '../../src/chat/model';
import type { Chat } from '../../src/chat/types';
import { useApp } from '../../src/data/AppProvider';
import { AppText, EmptyState, Loading, Touch } from '../../src/components/ui';
import { Avatar } from '../../src/friends/components';
import { useFriends } from '../../src/friends/FriendProvider';
import type { FriendProfile } from '../../src/friends/types';
import { useMemoryFlow } from '../../src/memory/MemoryFlowProvider';
import { ActionButton, MemoryScreen, scheduleColors } from '../../src/memory/components';
import { dateLabel, dayInZone, hourLabel, hours, toggleHour } from '../../src/memory/scheduleModel';
import { scheduleMemory } from '../../src/memory/scheduleService';
import { scheduleService, useSchedule } from '../../src/memory/useSchedule';
import { colors } from '../../src/theme';

type Recipient = { friend: FriendProfile } | { group: Extract<Chat, { kind: 'group' }> };

export default function ScheduleHoursScreen() {
  const { proposal } = useLocalSearchParams<{ proposal?: string }>();
  const { schedule, error: fetchError, refresh } = useSchedule(proposal);
  const { draft, selectHour, proposalIdFor } = useMemoryFlow();
  const { session } = useAuth();
  const friends = useFriends();
  const chats = useChats();
  const { data } = useApp();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const [editedHours, setEditedHours] = useState<number[]>();
  const [picker, setPicker] = useState(false);
  const [recipient, setRecipient] = useState<Recipient>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const lock = useRef(false);
  const date = proposal ? schedule?.visit_date : draft?.date;
  const groupMember = schedule?.group_participants?.[session?.userId ?? ''];
  const savedHours = schedule?.group_participants ? groupMember?.hours
    : schedule?.created_by === session?.userId ? schedule?.organizer_hours : schedule?.guest_hours;
  const choices = proposal ? editedHours ?? savedHours ?? []
    : (date && draft?.hoursByDay[date]) || [];
  const target = proposal ? undefined : draft?.selection;
  const now = new Date();
  const zone = target?.scheduleTimeZone;
  const today = dayInZone(zone, now);
  const ended = !proposal && date === today
    ? (zone ? Number(new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', hourCycle: 'h23' }).format(now)) : now.getHours()) : 0;
  const closed = !!schedule?.group_participants && (!!schedule.confirmed_at || !!schedule.cancelled_at || !groupMember);
  const canSubmit = !busy && !closed && choices.length > 0 && !!date && (!!proposal || date >= today);
  const recipients: Recipient[] = friends.friends.map(friend => ({ friend }));
  for (const chat of chats.chats) if (chat.kind === 'group') recipients.push({ group: chat });

  useEffect(() => navigation.addListener('beforeRemove', event => {
    if (lock.current) event.preventDefault();
  }), [navigation]);

  async function share(to?: Recipient) {
    if (!date || !canSubmit || lock.current) return;
    if (!proposal && !to && !target?.roomId && !target?.peer) { void chats.refresh(); setPicker(true); return; }
    setPicker(false); setError(''); setBusy(true); lock.current = true;
    try {
      if (proposal) {
        await scheduleService.updateHours(proposal, choices);
      } else if (target) {
        const peerId = (to && 'friend' in to ? to.friend.id : undefined) ?? target.peer?.id;
        const roomId = target.roomId ?? (to && 'group' in to ? to.group.id : undefined) ?? directChat(chats.chats, peerId)?.id ??
          directChat(await chatService.list(), peerId)?.id;
        if (!roomId) throw new Error('공유할 채팅방을 찾지 못했어요. 다시 시도해주세요.');
        const id = proposalIdFor(roomId, date);
        const zone = target.scheduleTimeZone ?? (new Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC');
        const localKey = target.memory.sharedMemoryId
          ? data.links.find(link => link.url === target.memory.url)?.id
          : target.memory.id;
        const result = await scheduleService.shareLinked(id, roomId, scheduleMemory(target.memory), date, zone, choices, {
          sharedMemoryId: target.memory.sharedMemoryId, localKey, previousId: target.previousScheduleId,
        });
        if (result.organizer_hours.join(',') !== choices.join(',')) await scheduleService.updateHours(id, choices);
        void chats.refresh();
        lock.current = false;
        router.replace({ pathname: '/schedule/[id]', params: { id } });
        return;
      }
      lock.current = false;
      if (router.canGoBack()) router.back();
      else if (proposal) router.replace({ pathname: '/schedule/[id]', params: { id: proposal } });
    } catch (error) { setError(error instanceof Error ? error.message : '가능 시간을 공유하지 못했어요.'); }
    finally { lock.current = false; setBusy(false); }
  }

  const changeDate = () => {
    if (busy) return;
    if (!proposal) { if (router.canGoBack()) router.back(); else router.replace('/schedule/date'); return; }
    if (router.canGoBack()) router.back();
    else router.replace({ pathname: '/schedule/[id]', params: { id: proposal } });
  };

  return <MemoryScreen title="가능 시간 선택" onBack={changeDate}>
    {closed && proposal ? <View style={s.empty}><EmptyState title={schedule?.cancelled_at ? '취소된 일정이에요.' : '가능 시간을 수정할 수 없어요.'}>
      <ActionButton title="일정 보기" secondary onPress={changeDate} />
    </EmptyState></View> : date ? <>
      <View style={s.dateRow}>
        <AppText weight="semibold" style={s.date}>{dateLabel(date)}</AppText>
          {schedule?.group_participants && <AppText style={s.count}>{schedule.time_zone} 기준</AppText>}
        {!proposal && <Touch accessibilityLabel="날짜 변경" disabled={busy} onPress={changeDate} style={s.dateButton}>
          <AppText weight="semibold" style={s.dateButtonText}>날짜 변경</AppText>
        </Touch>}
      </View>
      <FlatList data={hours} extraData={choices} keyExtractor={String} style={s.list} contentContainerStyle={s.listContent}
        renderItem={({ item }) => {
          const selected = choices.includes(item);
          const past = item < ended && !selected;
          return <Pressable accessibilityRole="checkbox" accessibilityLabel={hourLabel(item)} accessibilityState={{ checked: selected, disabled: busy || past }}
            disabled={busy || past} onPress={() => {
              setError('');
              if (proposal) setEditedHours(current => toggleHour(current ?? choices, item));
              else selectHour(date, item);
            }} style={({ pressed }) => [s.hour, past && s.past, selected && s.selected, pressed && { opacity: 0.75 }]}>
            <AppText weight="bold" style={[s.hourText, past && s.dim, selected && s.white]}>{hourLabel(item)}</AppText>
            {selected && <AppText weight="semibold" style={[s.indicator, s.white]}>선택됨</AppText>}
            {past && <AppText style={[s.indicator, s.dim]}>지난 시간</AppText>}
          </Pressable>;
        }} />
      <View style={s.footer}>
        {!!error && <AppText accessibilityRole="alert" style={s.error}>{error}</AppText>}
        <AppText accessibilityLiveRegion="polite" style={s.count}>선택한 시간 <AppText weight="semibold" style={s.countValue}>{choices.length}개</AppText></AppText>
        <ActionButton title={busy ? '공유하는 중…' : '내 가능 시간 공유하기'} onPress={() => { void share(recipient); }} disabled={!canSubmit} />
      </View>
    </> : <View style={s.empty}>
      {proposal && !fetchError ? <Loading /> : <EmptyState title={fetchError || '먼저 날짜를 정해주세요.'}>
        {proposal && <ActionButton title="다시 불러오기" secondary onPress={refresh} />}
      </EmptyState>}
    </View>}
    <Modal visible={picker} transparent animationType="fade" onRequestClose={() => setPicker(false)}>
      <View style={s.overlay}>
        <Pressable accessible={false} onPress={() => setPicker(false)} style={StyleSheet.absoluteFill} />
        <View style={[s.sheet, { paddingBottom: Math.max(24, insets.bottom) }]} accessibilityViewIsModal>
          <AppText accessibilityRole="header" weight="bold" style={s.hourText}>일정을 공유할 채팅 선택</AppText>
          <FlatList data={recipients} keyExtractor={item => 'group' in item ? 'group:' + item.group.id : 'friend:' + item.friend.id} style={s.friends}
            renderItem={({ item }) => {
              const name = 'group' in item ? chatTitle(item.group) : item.friend.name;
              return <Touch accessibilityLabel={name + '에게 가능 시간 공유'}
                onPress={() => { setRecipient(item); void share(item); }} style={s.friend}>
                {'group' in item ? <ChatAvatar chat={item.group} /> : <Avatar profile={item.friend} size={36} />}
                <View style={{ flex: 1 }}>
                  <AppText weight="semibold" numberOfLines={1}>{name}</AppText>
                  {'group' in item && <AppText style={s.indicator}>그룹 채팅 · {item.group.participants.length + 1}명</AppText>}
                </View>
              </Touch>;
            }}
            ListEmptyComponent={!friends.ready || !chats.ready ? <Loading />
              : !friends.error && !chats.error ? <AppText style={s.count}>공유할 친구나 그룹 채팅방이 없어요.</AppText> : null}
            ListFooterComponent={friends.error || chats.error
              ? <ActionButton title="목록 다시 불러오기" secondary onPress={() => { void friends.refresh(); void chats.refresh(); }} /> : null} />
          <ActionButton title="닫기" secondary onPress={() => setPicker(false)} />
        </View>
      </View>
    </Modal>
  </MemoryScreen>;
}

const s = StyleSheet.create({
  dateRow: { minHeight: 58, paddingHorizontal: 24, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  date: { fontSize: 16, lineHeight: 22, flexShrink: 1 },
  dateButton: { minWidth: 88, backgroundColor: colors.surface, borderRadius: 18, paddingHorizontal: 10 },
  dateButtonText: { fontSize: 13, lineHeight: 18 },
  list: { flex: 1 },
  listContent: { paddingHorizontal: 24, paddingTop: 4, paddingBottom: 12, gap: 8 },
  hour: { minHeight: 68, backgroundColor: colors.surface, paddingHorizontal: 18, borderRadius: 18, borderWidth: 1,
    borderColor: scheduleColors.line, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  hourText: { fontSize: 20, lineHeight: 28 },
  selected: { backgroundColor: colors.text, borderColor: colors.text },
  white: { color: colors.surface },
  past: { backgroundColor: scheduleColors.background },
  dim: { color: scheduleColors.caption },
  indicator: { fontSize: 13, lineHeight: 18 },
  footer: { borderTopWidth: 1, borderColor: scheduleColors.line, paddingHorizontal: 24, paddingTop: 12, paddingBottom: 10, gap: 9 },
  count: { textAlign: 'center', fontSize: 13, lineHeight: 18, color: scheduleColors.caption },
  countValue: { fontSize: 13, lineHeight: 18 },
  error: { color: colors.error, textAlign: 'center' },
  empty: { padding: 24 },
  overlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.36)' },
  sheet: { backgroundColor: colors.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 24, gap: 12, maxHeight: '70%' },
  friends: { flexGrow: 0 },
  friend: { flexDirection: 'row', justifyContent: 'flex-start', paddingVertical: 8, gap: 12 },
});
