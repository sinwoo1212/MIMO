import { router, useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useAuth } from '../../src/auth/AuthProvider';
import { useChats } from '../../src/chat/ChatProvider';
import { AppText, EmptyState, Loading, Touch } from '../../src/components/ui';
import { useMemoryFlow } from '../../src/memory/MemoryFlowProvider';
import { ActionButton, MemoryScreen, MemorySummary, scheduleColors } from '../../src/memory/components';
import { GroupScheduleDetail } from '../../src/memory/GroupScheduleDetail';
import { dateLabel, dayInZone, groupScheduleStatus, hourLabel, minutesLabel, overlapRanges, proposalLabel, proposalStarts, schedulePhase } from '../../src/memory/scheduleModel';
import { scheduleService, useSchedule } from '../../src/memory/useSchedule';
import { colors } from '../../src/theme';

export default function ScheduleStatusScreen() {
  const { id: param } = useLocalSearchParams<{ id: string }>();
  const id = typeof param === 'string' && /^[a-z0-9-]{8,150}$/i.test(param) ? param : undefined;
  const { schedule, error, refresh, setSchedule } = useSchedule(id, true);
  const { session } = useAuth();
  const chats = useChats();
  const { begin } = useMemoryFlow();
  const [showTimes, setShowTimes] = useState(false);
  const [showChoices, setShowChoices] = useState(false);
  const [selectedStart, setSelectedStart] = useState<number>();
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState('');
  const lock = useRef(false);
  const scroll = useRef<ScrollView>(null);
  const revealTimes = useRef(false);

  if (!id || !schedule) return <MemoryScreen title="시간 맞추기"><View style={s.content}>
    {id && !error ? <Loading /> : <EmptyState title={error || '일정을 찾을 수 없어요.'}>
      {id && <ActionButton title="다시 불러오기" secondary onPress={refresh} />}
    </EmptyState>}
  </View></MemoryScreen>;

  const organizer = schedule.created_by === session?.userId;
  const chat = chats.chats.find(chat => chat.id === schedule.room_id);
  const peer = chat?.kind === 'group' ? undefined : chat?.peer;
  const partner = peer?.name ?? '친구';
  const mine = organizer ? schedule.organizer_hours : schedule.guest_hours;
  const theirs = organizer ? schedule.guest_hours : schedule.organizer_hours;
  const bothEntered = !!mine && !!theirs;
  const phase = schedulePhase(schedule, session?.userId ?? '');
  const common = mine && theirs ? overlapRanges(mine, theirs) : [];
  const starts = mine && theirs ? proposalStarts(mine, theirs) : [];
  const recommended = starts[0];
  const proposed = schedule.proposed_start;
  const choice = selectedStart != null && starts.includes(selectedStart) ? selectedStart : recommended;
  const confirmed = phase === 'confirmed';
  const canPropose = phase === 'recommend' || phase === 'proposed';
  const canAccept = phase === 'accept';
  const availabilityTitle = bothEntered ? '두 사람의 시간이 모였어요' : mine ? '내 시간은 공유했어요' : '내 가능 시간을 골라주세요';

  async function submitTime(action: { kind: 'accept'; version: number } | { kind: 'propose'; start: number }) {
    if (lock.current || !id) return;
    lock.current = true;
    setBusy(true);
    setActionError('');
    try {
      const updated = action.kind === 'accept'
        ? await scheduleService.acceptTime(id, action.version)
        : await scheduleService.proposeTime(id, action.start, schedule?.proposal_version ?? 0);
      setSchedule(updated);
      if (action.kind === "propose") void chats.refresh();
      setShowChoices(false);
      setSelectedStart(undefined);
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : '다시 시도해 주세요.');
    } finally {
      lock.current = false;
      setBusy(false);
      refresh();
    }
  }

  function changeDate() {
    if (!schedule || busy) return;
    begin({
      memory: { ...schedule.memory, id: schedule.memory_key ?? schedule.id, createdAt: schedule.created_at,
        sharedMemoryId: schedule.shared_memory_id ?? undefined },
      peer, roomId: schedule.room_id, previousScheduleId: schedule.id, scheduleTimeZone: schedule.time_zone,
    }, schedule.visit_date >= dayInZone(schedule.time_zone) ? schedule.visit_date : undefined);
    router.push('/schedule/date');
  }

  const group = groupScheduleStatus(schedule, session?.userId ?? '');
  if (group) return <GroupScheduleDetail key={schedule.id} schedule={schedule} status={group} error={error}
    onChanged={updated => { setSchedule(updated); void chats.refresh(); }} refresh={refresh} onChangeDate={changeDate} />;

  return <MemoryScreen title={confirmed ? '확정 일정' : '시간 맞추기'}>
    <ScrollView ref={scroll} style={s.scroll} contentContainerStyle={s.content} showsVerticalScrollIndicator={false}
      onContentSizeChange={() => {
        if (showTimes && revealTimes.current) {
          revealTimes.current = false;
          scroll.current?.scrollToEnd();
        }
      }}>
      <View style={s.dateRow}>
        <View style={{ flex: 1, gap: 3 }}>
          <AppText style={s.caption}>방문 날짜</AppText>
          <AppText weight="semibold" style={s.date}>{dateLabel(schedule.visit_date)}</AppText>
          {schedule.time_zone !== Intl.DateTimeFormat().resolvedOptions().timeZone &&
            <AppText style={s.caption}>{schedule.time_zone} 기준</AppText>}
        </View>
        {organizer && !confirmed && <Touch onPress={changeDate} accessibilityLabel="날짜 변경" style={s.change}>
          <AppText weight="semibold">날짜 변경</AppText>
        </Touch>}
      </View>
      <MemorySummary memory={schedule.memory} peer={peer?.name} compact />
      {!confirmed && <View style={s.panel}>
        <AppText weight="bold" style={s.title}>{availabilityTitle}</AppText>
        {!bothEntered && <AppText style={s.body}>{mine ? partner + '의 가능 시간을 기다리고 있어요.' : '이날 가능한 시간을 골라 공유해 주세요.'}</AppText>}
        <View style={s.line} />
        <AppText weight="semibold">나 · {mine ? '입력 완료' : '아직 입력 전'}</AppText>
        <AppText weight="semibold" style={theirs ? undefined : s.body}>{partner} · {theirs ? '입력 완료' : '아직 입력 전'}</AppText>
      </View>}
      {(proposed != null || recommended != null || phase === 'noOverlap') && <View style={s.panel}>
        <AppText weight="bold" style={s.title}>{confirmed ? '일정 확정' : canAccept ? '제안 확인' :
          phase === 'proposed' ? '수락을 기다리는 중' : recommended != null ? '추천 시간' : '공통 가능 시간 없음'}</AppText>
        {proposed != null ? <>
          <AppText weight="semibold">{dateLabel(schedule.visit_date)} · {proposalLabel(proposed)}</AppText>
          {!confirmed && <AppText style={s.body}>{canAccept
            ? partner + '님이 이 시간을 제안했어요.' : partner + '님이 수락하면 일정이 확정돼요.'}</AppText>}
        </> : recommended != null ? <AppText weight="semibold">{proposalLabel(recommended)}</AppText>
          : <AppText style={s.body}>두 사람의 가능 시간이 겹치지 않아요. 가능 시간을 다시 골라주세요.</AppText>}
        {canPropose && showChoices && <View accessibilityRole="radiogroup" style={s.choices}>
          {starts.map(start => <Touch key={start} accessibilityRole="radio"
            accessibilityState={{ checked: choice === start }} disabled={busy} onPress={() => setSelectedStart(start)}
            style={[s.choice, choice === start && s.activeChoice]}>
            <AppText weight="semibold" style={choice === start ? s.activeChoiceText : undefined}>{proposalLabel(start)}</AppText>
          </Touch>)}
        </View>}
        {canPropose && <ActionButton title={showChoices ? '시간 선택 닫기' : '다른 시간 고르기'}
          secondary disabled={busy} onPress={() => {
            setSelectedStart(showChoices ? proposed ?? undefined : proposed ?? recommended);
            setShowChoices(!showChoices);
          }} />}
      </View>}
      {!!actionError && <AppText accessibilityRole="alert" style={{ color: colors.error }}>{actionError}</AppText>}
      {showTimes && !confirmed && <View style={s.panel}>
        <Availability label="내 가능 시간" slots={mine} />
        <Availability label={partner + '의 가능 시간'} slots={theirs} />
        {bothEntered && <View style={{ gap: 6 }}>
          <AppText weight="semibold">함께 가능한 시간</AppText>
          <AppText style={s.body}>{common.map(({ start, end }) => minutesLabel(start) + '–' + minutesLabel(end)).join(' · ') || '공통 가능 시간 없음'}</AppText>
        </View>}
      </View>}
      {!!error && <View style={{ gap: 8 }}>
        <AppText accessibilityRole="alert" style={{ color: colors.error }}>{error}</AppText>
        <ActionButton title="다시 불러오기" secondary onPress={refresh} />
      </View>}
    </ScrollView>
    {!confirmed && <View style={s.footer}>
      {canAccept && <ActionButton title={busy ? '처리 중…' : '이 시간으로 수락하기'}
        disabled={busy || schedule.proposal_version == null} onPress={() => {
          if (schedule.proposal_version != null) void submitTime({ kind: 'accept', version: schedule.proposal_version });
        }} />}
      {canPropose && (phase === 'recommend' || showChoices) && <ActionButton
        title={busy ? '처리 중…' : choice != null ? proposalLabel(choice) + ' 제안하기' : '이 시간으로 제안하기'}
        disabled={busy || choice == null || choice === proposed} onPress={() => {
          if (choice != null) void submitTime({ kind: 'propose', start: choice });
        }} />}
      <ActionButton title={mine ? '내 가능 시간 수정' : '내 가능 시간 입력'} secondary={!!mine} disabled={busy}
        onPress={() => router.push({ pathname: '/schedule/hours', params: { proposal: id } })} />
      <ActionButton title={showTimes ? '시간표 닫기' : '시간표 확인하기'} secondary disabled={busy} onPress={() => {
        revealTimes.current = !showTimes;
        setShowTimes(!showTimes);
      }} />
    </View>}
  </MemoryScreen>;
}

function Availability({ label, slots }: { label: string; slots: number[] | null }) {
  return <View style={{ gap: 6 }}>
    <AppText weight="semibold">{label}</AppText>
    <AppText style={s.body}>{slots ? slots.map(hourLabel).join(' · ') || '선택한 시간이 없어요.' : '아직 입력 전이에요.'}</AppText>
  </View>;
}

const s = StyleSheet.create({
  scroll: { flex: 1 },
  content: { paddingHorizontal: 24, paddingTop: 12, paddingBottom: 20, gap: 12 },
  caption: { fontSize: 12, lineHeight: 17, color: scheduleColors.caption },
  dateRow: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 12 },
  date: { fontSize: 16, lineHeight: 22 },
  change: { minWidth: 88, paddingHorizontal: 10, borderRadius: 18, backgroundColor: colors.surface },
  panel: { borderRadius: 24, padding: 20, gap: 16, backgroundColor: colors.surface },
  title: { fontSize: 25, lineHeight: 35 },
  body: { color: scheduleColors.caption, lineHeight: 21 },
  line: { height: 1, backgroundColor: scheduleColors.line },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  choice: { borderWidth: 1, borderColor: scheduleColors.line, borderRadius: 12, paddingHorizontal: 11 },
  activeChoice: { backgroundColor: colors.text, borderColor: colors.text },
  activeChoiceText: { color: colors.surface },
  footer: { paddingHorizontal: 24, paddingTop: 12, paddingBottom: 12, gap: 8 },
});
