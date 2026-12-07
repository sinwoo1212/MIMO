import { router, useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../../src/auth/AuthProvider';
import { useChats } from '../../src/chat/ChatProvider';
import { AppText, EmptyState, Loading, Touch } from '../../src/components/ui';
import { useMemoryFlow } from '../../src/memory/MemoryFlowProvider';
import { ActionButton, MemoryScreen, MemorySummary, scheduleColors } from '../../src/memory/components';
import { GroupScheduleDetail } from '../../src/memory/GroupScheduleDetail';
import { dateLabel, dayInZone, groupScheduleStatus, hourLabel, koreanProposalLabel, proposalStarts, schedulePhase } from '../../src/memory/scheduleModel';
import { scheduleService, useSchedule } from '../../src/memory/useSchedule';
import { colors } from '../../src/theme';

export default function ScheduleStatusScreen() {
  const { id: param } = useLocalSearchParams<{ id: string }>();
  const id = typeof param === 'string' && /^[a-z0-9-]{8,150}$/i.test(param) ? param : undefined;
  const { schedule, error, refresh, setSchedule } = useSchedule(id, true);
  const { bottom } = useSafeAreaInsets();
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
  const phase = schedulePhase(schedule, session?.userId ?? '');
  const starts = mine && theirs ? proposalStarts(mine, theirs) : [];
  const proposed = schedule.proposed_start;
  const choice = showChoices && selectedStart != null && starts.includes(selectedStart)
    ? selectedStart : proposed ?? starts[0];
  const confirmed = phase === 'confirmed';
  const recommendation = phase === 'recommend';
  const proposalScreen = recommendation || phase === 'accept' || phase === 'proposed';
  const noOverlap = phase === 'noOverlap';
  const editHours = () => router.push({ pathname: '/schedule/hours', params: { proposal: id } });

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
      void chats.refresh();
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

  const changeDateButton = organizer && !confirmed && <Touch disabled={busy} onPress={changeDate}
    accessibilityLabel="날짜 변경" style={s.change}>
    <AppText weight="semibold">날짜 변경</AppText>
  </Touch>;
  const title = confirmed ? '확정 일정' : proposalScreen ? '약속 제안' : '시간 맞추기';

  return <MemoryScreen title={title}>
    <ScrollView ref={scroll} style={s.scroll} contentContainerStyle={s.content} showsVerticalScrollIndicator={false}
      onContentSizeChange={() => {
        if (revealTimes.current) {
          revealTimes.current = false;
          scroll.current?.scrollToEnd();
        }
      }}>
      {proposalScreen ? <AppText style={s.caption}>3 / 3 · 제안할 시간 확인</AppText> : !confirmed && <>
        {noOverlap && <AppText style={s.caption}>2 / 3 · 두 사람의 시간</AppText>}
        <View style={s.dateRow}>
          <View style={s.dateText}>
            <AppText weight="medium" style={[s.caption, s.dateCaption]}>방문 날짜</AppText>
            <AppText weight="semibold" style={s.date}>{dateLabel(schedule.visit_date)}</AppText>
          </View>
          {changeDateButton}
        </View>
      </>}
      <MemorySummary memory={schedule.memory} peer={peer?.name} compact />
      {(proposalScreen || confirmed) && choice != null ? <>
        {!confirmed && <AppText weight="bold" style={s.title}>이 시간에 함께 갈까요?</AppText>}
        <View style={[s.panel, s.proposalPanel]}>
          <AppText weight="medium" style={s.caption}>{confirmed ? '일정 확정' : '함께할 날짜'}</AppText>
          <AppText weight="bold" style={s.proposalDate}>{dateLabel(schedule.visit_date)}</AppText>
          {!confirmed && <AppText weight="medium" style={s.caption}>제안할 시간</AppText>}
          <AppText weight="bold" style={s.proposalTime}>{koreanProposalLabel(choice)}</AppText>
          {!confirmed && <AppText weight="semibold" style={[s.body, s.smallBody]}>나 · {partner} 모두 가능한 시간</AppText>}
        </View>
        {!confirmed && <AppText style={[s.body, s.smallBody]}>
          {phase === 'accept' ? partner + '님이 이 시간을 제안했어요.' :
            '가능 시간 입력은 약속 확정과 달라요.\n' + partner + '님이 제안을 수락하면 일정이 확정돼요.'}
        </AppText>}
        {proposalScreen && showChoices && phase !== 'accept' && <View accessibilityRole="radiogroup" style={s.choices}>
          {starts.map(start => <Touch key={start} accessibilityRole="radio"
            accessibilityState={{ checked: choice === start }} disabled={busy} onPress={() => setSelectedStart(start)}
            style={[s.choice, choice === start && s.activeChoice]}>
            <AppText weight="semibold" style={choice === start ? s.activeChoiceText : undefined}>{koreanProposalLabel(start)}</AppText>
          </Touch>)}
        </View>}
      </> : noOverlap ? <View style={[s.panel, s.noOverlap]}>
        <AppText weight="bold" style={[s.title, s.noOverlapTitle]}>{'이번에는 시간이\n겹치지 않아요'}</AppText>
        <AppText style={[s.body, s.smallBody]}>{'한 사람이 불가능하거나 아직 입력하지 않은\n시간은 공통 가능 시간에 포함하지 않았어요.'}</AppText>
        <AppText weight="medium" style={s.bodyEmphasis}>{'다른 날짜를 고르거나\n가능한 시간을 다시 살펴볼까요?'}</AppText>
      </View> : !confirmed && <View style={s.panel}>
        <AppText weight="bold" style={s.title}>{mine?.length ? '내 시간은 공유했어요' : '내 가능 시간을 골라주세요'}</AppText>
        {mine?.length ? <AppText style={s.body}>
          {partner + '님이 가능한 시간을 고르고 있어요.\n두 사람의 입력이 모이면 함께 확인할 수 있어요.'}
        </AppText> : null}
        <View style={s.line} />
        <AppText weight="semibold" style={s.bodyEmphasis}>나 · {mine?.length ? '입력 완료' : '아직 입력 전'}</AppText>
        <AppText weight="semibold" style={[s.bodyEmphasis, s.muted]}>{partner} · {theirs?.length ? '입력 완료' : '아직 입력 전'}</AppText>
      </View>}
      {showTimes && phase === 'waiting' && <View style={s.panel}>
        <AppText weight="semibold">내 가능 시간</AppText>
        <AppText style={s.body}>{mine?.map(hourLabel).join(' · ')}</AppText>
      </View>}
      {!!(actionError || error) && <View style={s.dateText}>
        <AppText accessibilityRole="alert" style={{ color: colors.error }}>{actionError || error}</AppText>
        {!!error && <ActionButton title="다시 불러오기" secondary onPress={refresh} />}
      </View>}
    </ScrollView>
    {!confirmed && <View style={[s.footer, { paddingBottom: Math.max(0, 34 - bottom) }]}>
      {proposalScreen ? <>
        {!recommendation && !showChoices && <ActionButton title="내 가능 시간 수정" secondary
          disabled={busy} onPress={editHours} />}
        {phase !== 'accept' && <ActionButton title="다른 시간 고르기" secondary disabled={busy} onPress={() => {
          setSelectedStart(undefined);
          setShowChoices(value => !value);
          revealTimes.current = !showChoices;
        }} />}
        {(recommendation || phase === 'proposed' && showChoices) && <ActionButton title="이 시간으로 제안하기"
          disabled={busy || choice == null || choice === proposed || !starts.includes(choice)} onPress={() => {
            if (choice != null) void submitTime({ kind: 'propose', start: choice });
          }} />}
        {phase === 'accept' && <ActionButton title="이 시간으로 수락하기" disabled={busy || schedule.proposal_version == null}
          onPress={() => {
            if (schedule.proposal_version != null) void submitTime({ kind: 'accept', version: schedule.proposal_version });
          }} />}
      </> : <>
        <ActionButton title={mine?.length ? '내 가능 시간 수정' : '내 가능 시간 입력'} secondary={!!mine?.length}
          disabled={busy} onPress={editHours} />
        {noOverlap && <ActionButton title="다른 날짜 고르기" disabled={busy} onPress={changeDate} />}
        {phase === 'waiting' && <ActionButton title="시간표 확인하기" disabled={busy} onPress={() => {
          revealTimes.current = !showTimes;
          setShowTimes(!showTimes);
        }} />}
      </>}
    </View>}
  </MemoryScreen>;
}
const s = StyleSheet.create({
  scroll: { flex: 1 },
  content: { paddingHorizontal: 24, paddingTop: 12, paddingBottom: 20, gap: 12 },
  caption: { fontSize: 12, lineHeight: 17, color: scheduleColors.caption },
  dateRow: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 12 },
  dateText: { flex: 1, gap: 4 },
  dateCaption: { fontSize: 11, lineHeight: 15 },
  date: { fontSize: 14, lineHeight: 20 },
  proposalDate: { fontSize: 18, lineHeight: 25 },
  proposalTime: { fontSize: 23, lineHeight: 32 },
  change: { minWidth: 88, paddingHorizontal: 10, borderRadius: 18, backgroundColor: colors.surface },
  panel: { borderRadius: 24, paddingHorizontal: 20, paddingVertical: 24, gap: 16, backgroundColor: colors.surface },
  title: { fontSize: 26, lineHeight: 36 },
  noOverlap: { paddingVertical: 28, gap: 20 },
  noOverlapTitle: { fontSize: 27, lineHeight: 38 },
  proposalPanel: { gap: 12 },
  body: { fontSize: 14, color: scheduleColors.caption, lineHeight: 21 },
  smallBody: { fontSize: 13, lineHeight: 18 },
  bodyEmphasis: { fontSize: 15, lineHeight: 22 },
  muted: { color: scheduleColors.caption },
  line: { height: 1, backgroundColor: scheduleColors.line },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  choice: { borderWidth: 1, borderColor: scheduleColors.line, borderRadius: 12, paddingHorizontal: 11 },
  activeChoice: { backgroundColor: colors.text, borderColor: colors.text },
  activeChoiceText: { color: colors.surface },
  footer: { paddingHorizontal: 24, paddingTop: 12, gap: 8 },
});
