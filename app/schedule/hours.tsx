import { router, useLocalSearchParams, useNavigation } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { FlatList, Modal, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../../src/auth/AuthProvider';
import { chatService, useChats } from '../../src/chat/ChatProvider';
import { useApp } from '../../src/data/AppProvider';
import { AppText, EmptyState, Loading, Touch } from '../../src/components/ui';
import { Avatar } from '../../src/friends/components';
import { useFriends } from '../../src/friends/FriendProvider';
import type { FriendProfile } from '../../src/friends/types';
import { useMemoryFlow } from '../../src/memory/MemoryFlowProvider';
import { ActionButton, MemoryScreen, scheduleColors } from '../../src/memory/components';
import { dateLabel, hourLabel, hours, localDay, toggleHour } from '../../src/memory/scheduleModel';
import { scheduleMemory } from '../../src/memory/scheduleService';
import { scheduleService, useSchedule } from '../../src/memory/useSchedule';
import { colors } from '../../src/theme';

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
  const [selectedPeer, setSelectedPeer] = useState<FriendProfile>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const lock = useRef(false);
  const date = proposal ? schedule?.visit_date : draft?.date;
  const choices = proposal ? editedHours ?? (schedule?.created_by === session?.userId ? schedule?.organizer_hours : schedule?.guest_hours) ?? []
    : (date && draft?.hoursByDay[date]) || [];
  const target = proposal ? undefined : draft?.selection;
  const now = new Date();
  const today = localDay(now);
  const ended = !proposal && date === today ? now.getHours() : 0;
  const canSubmit = !busy && choices.length > 0 && !!date && (!!proposal || date >= today);

  useEffect(() => navigation.addListener('beforeRemove', event => {
    if (lock.current) event.preventDefault();
  }), [navigation]);

  async function share(peer?: FriendProfile) {
    if (!date || !canSubmit || lock.current) return;
    if (!proposal && !peer && !target?.roomId && !target?.peer) { setPicker(true); return; }
    setPicker(false); setError(''); setBusy(true); lock.current = true;
    try {
      if (proposal) {
        await scheduleService.updateHours(proposal, choices);
      } else if (target) {
        const peerId = peer?.id ?? target.peer?.id;
        const roomId = target.roomId ?? chats.chats.find(chat => chat.peer.id === peerId)?.id ??
          (await chatService.list()).find(chat => chat.peer.id === peerId)?.id;
        if (!roomId) throw new Error('친구와의 채팅방을 찾지 못했어요. 다시 시도해주세요.');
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
    {date ? <>
      <View style={s.dateRow}>
        <AppText weight="semibold" style={s.date}>{dateLabel(date)}</AppText>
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
        <ActionButton title={busy ? '공유하는 중…' : '내 가능 시간 공유하기'} onPress={() => { void share(selectedPeer); }} disabled={!canSubmit} />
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
          <AppText accessibilityRole="header" weight="bold" style={s.hourText}>함께할 친구 선택</AppText>
          <FlatList data={friends.friends} keyExtractor={friend => friend.id} style={s.friends}
            renderItem={({ item }) => <Touch accessibilityLabel={item.name + '님에게 가능 시간 공유'}
              onPress={() => { setSelectedPeer(item); void share(item); }} style={s.friend}>
              <Avatar profile={item} size={36} /><AppText weight="semibold">{item.name}</AppText>
            </Touch>}
            ListEmptyComponent={!friends.ready && !friends.error ? <Loading /> : friends.error
              ? <ActionButton title="친구 목록 다시 불러오기" secondary onPress={() => { void friends.refresh(); }} />
              : <AppText style={s.count}>가능 시간을 공유할 친구를 먼저 추가해주세요.</AppText>} />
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
