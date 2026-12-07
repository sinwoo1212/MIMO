import { router, useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { Modal, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { supabase } from '../auth/supabaseClient';
import { useChats } from '../chat/ChatProvider';
import { chatTitle } from '../chat/model';
import type { Chat } from '../chat/types';
import { AppText, Loading, Touch } from '../components/ui';
import type { MemoryMessage } from '../data/memoryCards';
import type { SearchMemory } from '../data/memorySearch';
import { Avatar } from '../friends/components';
import { colors } from '../theme';
import { AnimatedDisclosure } from './AnimatedDisclosure';
import { CalendarPicker } from './CalendarPicker';
import { ActionButton, MemoryScreen, scheduleColors } from './components';
import { dateLabel, groupScheduleStatus, koreanProposalLabel, schedulePhase } from './scheduleModel';
import type { Schedule } from './scheduleService';
import { shareContentKey, type ShareDate } from './shareHistoryModel';
import { createShareHistoryService } from './shareHistoryService';
import type { ScheduleShare } from './useSchedule';

const service = createShareHistoryService(supabase);
const timestamp = new Intl.DateTimeFormat('ko-KR', { year: 'numeric', month: '2-digit', day: '2-digit', hour: 'numeric', minute: '2-digit' });

type AppointmentActions = {
  schedules?: readonly Schedule[];
  onDate(roomId: string, schedule?: Schedule, day?: string, sharedMemoryId?: string): void;
  onVisit(): void;
  visit?: string;
  visitReady: boolean;
};

export function ShareHistoryCard({ memory, userId, refreshToken = 0, onShares, onLoading, appointments }: {
  memory: SearchMemory; userId: string; refreshToken?: number; onShares?(shares: ScheduleShare[]): void; onLoading?(loading: boolean): void;
  appointments?: AppointmentActions;
}) {
  const { chats } = useChats();
  const [events, setEvents] = useState<MemoryMessage[]>();
  const [dates, setDates] = useState<ShareDate[]>([]);
  const [error, setError] = useState('');
  const [dateError, setDateError] = useState('');
  const [datesReady, setDatesReady] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<{ seq: number; name: string; date?: ShareDate }>();
  const savedRevision = useRef(0);
  const key = shareContentKey(memory);
  useFocusEffect(useCallback(() => {
    const request = new AbortController();
    const beforeSave = savedRevision.current;
    setError(''); setDateError(''); setDatesReady(false);
    if (!key) { setError('콘텐츠 식별자가 없어 공유 기록을 조회할 수 없어요.'); onLoading?.(false); return () => request.abort(); }
    onLoading?.(true);
    void service.events(userId, key, request.signal).then(async rows => {
      if (request.signal.aborted) return;
      setEvents(rows);
      onShares?.(rows.map(({ room_id, shared_memory_id }) => ({ room_id, shared_memory_id })));
      try {
        const saved = await service.dates(userId, rows.map(row => row.seq), request.signal);
        if (!request.signal.aborted) {
          if (beforeSave === savedRevision.current) setDates(saved);
          setDatesReady(true);
        }
      } catch (cause) {
        if (!request.signal.aborted) setDateError((cause as Error).message);
      }
    }).catch(cause => { if (!request.signal.aborted) setError((cause as Error).message); })
      .finally(() => { if (!request.signal.aborted) onLoading?.(false); });
    return () => request.abort();
  }, [userId, key, attempt, refreshToken, onShares, onLoading]));

  function renderAppointment(row: MemoryMessage, index: number) {
    const chat = chats.find(item => item.id === row.room_id);
    const schedule = !events?.slice(0, index).some(item => item.room_id === row.room_id)
      ? appointments?.schedules?.find(item => item.room_id === row.room_id) : undefined;
    const date = dates.find(item => item.message_seq === row.seq);
    return <ShareEvent key={row.seq} row={row} chat={chat} date={date} datesReady={datesReady}
      dateError={dateError} retryDate={() => setAttempt(value => value + 1)} onEdit={setEditing}
      appointment={appointments && { actions: appointments, schedule, userId, compact: events?.length === 1 && !schedule }} />;
  }

  return <View style={s.card}>
    {error ? <View style={s.message}><AppText accessibilityRole="alert" style={s.error}>{error}</AppText>
      <ActionButton secondary title="공유 기록 다시 불러오기" onPress={() => setAttempt(value => value + 1)} /></View>
      : events === undefined ? <Loading /> : !events.length ? <View style={s.message}>
        <View style={s.row}><View style={s.fallback}><AppText>나</AppText></View><View style={s.detail}>
          <AppText weight="semibold">{memory.direction === 'received' ? '공유받은 기억이에요' : '기억을 저장했어요'}</AppText>
          <AppText style={s.caption}>{timestamp.format(new Date(memory.createdAt))}</AppText>
        </View></View>
        <AppText style={s.caption}>내가 친구에게 공유한 기록이 없어요.</AppText>
        {!!memory.tags?.length && <View style={s.tags}>{memory.tags.map(tag => <AppText key={tag} style={s.tag}>{tag}</AppText>)}</View>}
        <AppText style={s.caption}>아래에서 친구에게 이 기억을 공유해 보세요.</AppText>
      </View> : appointments ? events.map(renderAppointment) : <>
        <ShareEvent key={events[0]!.seq} row={events[0]!} chat={chats.find(chat => chat.id === events[0]!.room_id)}
          date={dates.find(date => date.message_seq === events[0]!.seq)} datesReady={datesReady} dateError={dateError} retryDate={() => setAttempt(value => value + 1)}
          onEdit={setEditing} toggle={events.length > 1 ? { open, onPress: () => setOpen(value => !value), count: events.length } : undefined} />
        {events.slice(1).map((row, index) => <AnimatedDisclosure key={row.seq} open={open} order={index}>
          <ShareEvent row={row} chat={chats.find(chat => chat.id === row.room_id)} date={dates.find(date => date.message_seq === row.seq)}
            datesReady={datesReady} dateError={dateError} retryDate={() => setAttempt(value => value + 1)} onEdit={setEditing} />
        </AnimatedDisclosure>)}
      </>}
    {!!editing && <ShareDateEditor key={editing.seq} target={editing} onClose={() => setEditing(undefined)} onSaved={date => {
      savedRevision.current++;
      setDates(current => [...current.filter(item => item.message_seq !== date.message_seq), date]); setEditing(undefined);
    }} />}
  </View>;
}

function Arrow({ open }: { open: boolean }) {
  return <View style={[s.arrow, { transform: [{ rotate: open ? '225deg' : '45deg' }] }]} />;
}

function ShareEvent({ row, chat, date, datesReady, dateError, retryDate, onEdit, toggle, appointment }: {
  row: MemoryMessage; chat?: Chat; date?: ShareDate; datesReady: boolean; dateError: string; retryDate(): void;
  onEdit(target: { seq: number; name: string; date?: ShareDate }): void;
  toggle?: { open: boolean; onPress(): void; count: number };
  appointment?: { actions: AppointmentActions; schedule?: Schedule; userId: string; compact: boolean };
}) {
  const [expanded, setExpanded] = useState<boolean>();
  const profile = chat?.kind !== 'group' ? chat?.peer : undefined;
  const name = (chat && chatTitle(chat)) || '공유한 채팅';
  const tags = row.link_share?.tags ?? row.photo_share?.tags ?? [];
  const schedule = appointment?.schedule;
  const group = schedule && appointment && groupScheduleStatus(schedule, appointment.userId);
  const phase = group?.phase ?? (schedule && appointment && schedulePhase(schedule, appointment.userId));
  const confirmed = phase === 'confirmed';
  const open = expanded ?? confirmed;
  return <View style={s.event}>
    <View style={s.row}>
      <View style={s.profile}>{profile ? <Avatar profile={profile} size={36} /> : <View style={s.fallback}><AppText>{chat?.kind === 'group' ? '그룹' : '?'}</AppText></View>}</View>
      <View style={s.detail}>
        <AppText style={s.activity} numberOfLines={1}>{name}{chat?.kind === 'group' ? '에' : '님과'} 공유했어요</AppText>
        <View style={s.metadata}>{tags.map(tag => <AppText key={tag} style={s.tag}>{tag}</AppText>)}<AppText style={s.caption} numberOfLines={1}>{timestamp.format(new Date(row.created_at))}</AppText></View>
      </View>
      <Touch accessibilityLabel={`${name} 일정 ${open ? '접기' : '펼치기'}`} accessibilityState={{ expanded: open }}
        onPress={() => setExpanded(!open)} style={s.scheduleToggle}>
        {!appointment?.compact && <AppText style={[s.status, (confirmed || !appointment && !!date?.visit_date) && s.dateStatus]}>
          {appointment ? confirmed ? '일정 확정' : '날짜 미정'
            : dateError ? '조회 실패' : !datesReady ? '날짜 확인 중' : date?.visit_date ? '날짜 설정' : '날짜 미정'}
        </AppText>}
        <Arrow open={open} />
      </Touch>
    </View>
    <AnimatedDisclosure open={open}>
      <View style={s.schedule}>
        {confirmed && <AppText weight="semibold" style={s.confirmedLabel}>일정 확정</AppText>}
        <AppText weight="bold" style={s.appointmentTitle}>{name}{chat?.kind === 'group' ? '의' : '님과의'} 일정</AppText>
        {appointment ? <>
          {schedule && <AppText weight="bold" style={s.appointmentDate}>{dateLabel(schedule.visit_date)}</AppText>}
          {confirmed && schedule?.proposed_start != null && <AppText weight="bold" style={s.appointmentTime}>
            {koreanProposalLabel(schedule.proposed_start)}
          </AppText>}
          {schedule && !confirmed && phase !== 'cancelled' ? <ActionButton title="공유한 시간 보기"
            onPress={() => router.push({ pathname: '/schedule/[id]', params: { id: schedule.id } })} />
            : (!confirmed || !group || group.organizer) && <ActionButton title={confirmed ? '일정 변경' : '날짜 정하기'}
              calendarIcon={!confirmed} onPress={() => appointment.actions.onDate(
                row.room_id, schedule, date?.visit_date ?? undefined, row.shared_memory_id ?? undefined,
              )} />}
          {confirmed && <ActionButton title={appointment.actions.visit === undefined ? '다녀왔어요 · 추억 남기기' : '다녀왔어요 · 추억 수정하기'}
            secondary disabled={!appointment.actions.visitReady} onPress={appointment.actions.onVisit} />}
          {confirmed && !!appointment.actions.visit && <AppText style={s.caption}>{appointment.actions.visit}</AppText>}
        </> : <>
          {dateError ? <Touch accessibilityRole="button" onPress={retryDate}><AppText accessibilityRole="alert" style={s.error}>{dateError} · 다시 시도</AppText></Touch> : <AppText style={s.caption}>{!datesReady ? '날짜를 불러오는 중이에요.' : date?.visit_date ? dateLabel(date.visit_date) : '아직 날짜를 정하지 않았어요.'}</AppText>}
          <ActionButton title={date?.visit_date ? '날짜 수정하기' : '날짜 정하기'} calendarIcon disabled={!datesReady} onPress={() => onEdit({ seq: row.seq, name, date })} />
        </>}
      </View>
    </AnimatedDisclosure>
    {toggle && <Touch accessibilityRole="button" accessibilityLabel={toggle.open ? '이전 공유 기록 접기' : `공유 기록 ${toggle.count}건 펼치기`} accessibilityState={{ expanded: toggle.open }} onPress={toggle.onPress} style={s.listToggle}><AppText style={s.caption}>{toggle.open ? '공유 기록 접기' : `공유 기록 ${toggle.count}건 보기`}</AppText><Arrow open={toggle.open} /></Touch>}
  </View>;
}

function ShareDateEditor({ target, onSaved, onClose }: {
  target: { seq: number; name: string; date?: ShareDate }; onSaved(date: ShareDate): void; onClose(): void;
}) {
  const [day, setDay] = useState(target.date?.visit_date ?? undefined);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const insets = useSafeAreaInsets();
  async function save(value: string | null) {
    if (saving.current) return;
    saving.current = true; setBusy(true); setError('');
    try { onSaved(await service.save(target.seq, value, target.date?.revision ?? 0)); }
    catch (cause) { setError((cause as Error).message); }
    finally { saving.current = false; setBusy(false); }
  }
  return <Modal visible animationType="slide" onRequestClose={() => { if (!busy) onClose(); }}>
    <MemoryScreen title="날짜 정하기" onBack={() => { if (!busy) onClose(); }}>
      <ScrollView contentContainerStyle={[s.editor, { paddingBottom: Math.max(24, insets.bottom) }]}>
        <AppText weight="semibold">{target.name}님과의 일정</AppText>
        <AppText style={s.caption}>나만 보는 날짜예요. 상대방에게 약속이 확정되거나 전송되지 않아요.</AppText>
        <CalendarPicker value={day} onChange={setDay} disabled={busy} />
        {!!error && <AppText accessibilityRole="alert" style={s.error}>{error}</AppText>}
        <ActionButton title={busy ? '저장 중…' : '저장하기'} disabled={busy || !day} onPress={() => { if (day) void save(day); }} />
        {!!target.date?.visit_date && <ActionButton title="날짜 해제" secondary disabled={busy} onPress={() => { void save(null); }} />}
        <ActionButton title="취소" secondary disabled={busy} onPress={onClose} />
      </ScrollView>
    </MemoryScreen>
  </Modal>;
}

const s = StyleSheet.create({
  card: { backgroundColor: colors.surface, borderRadius: 24, paddingHorizontal: 16, paddingVertical: 4 },
  message: { gap: 10, paddingVertical: 16 }, event: { paddingVertical: 14, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line },
  row: { flexDirection: 'row', gap: 12, alignItems: 'center' }, profile: { alignItems: 'center', width: 36 },
  fallback: { width: 36, height: 36, borderRadius: 18, backgroundColor: colors.background, alignItems: 'center', justifyContent: 'center' },
  detail: { flex: 1, gap: 5 }, activity: { fontSize: 14, lineHeight: 20 }, caption: { fontSize: 11, lineHeight: 17, color: scheduleColors.caption },
  tags: { flexDirection: 'row', gap: 4, flexWrap: 'wrap' }, tag: { backgroundColor: colors.background, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 2, fontSize: 11 },
  toggle: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.background, alignItems: 'center', justifyContent: 'center' },
  arrow: { width: 9, height: 9, borderRightWidth: 1.5, borderBottomWidth: 1.5, borderColor: colors.text },
  metadata: { flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 1 },
  scheduleToggle: { flexDirection: 'row', alignItems: 'center', minHeight: 44, gap: 10, paddingHorizontal: 4 },
  listToggle: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 10, minHeight: 36 },
  status: { fontSize: 11, color: scheduleColors.caption, backgroundColor: colors.background, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3 },
  dateStatus: { backgroundColor: '#EDF8D9', color: colors.text },
  schedule: { marginTop: 12, paddingHorizontal: 16, paddingVertical: 20, borderRadius: 24, borderWidth: 1, borderColor: scheduleColors.line, backgroundColor: colors.surface, gap: 12 },
  confirmedLabel: { fontSize: 12, lineHeight: 17 },
  appointmentTitle: { fontSize: 16, lineHeight: 22 },
  appointmentDate: { fontSize: 17, lineHeight: 24 },
  appointmentTime: { fontSize: 21, lineHeight: 29 },
  editor: { padding: 24, gap: 16 }, error: { color: colors.error, fontSize: 12 },
});
