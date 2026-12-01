import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { AppText, Touch } from '../components/ui';
import { colors } from '../theme';
import { ActionButton, MemoryScreen, MemorySummary, scheduleColors } from './components';
import { dateLabel, groupScheduleStatus, proposalLabel } from './scheduleModel';
import type { Schedule } from './scheduleService';
import { scheduleService } from './useSchedule';

type Props = {
  schedule: Schedule;
  status: NonNullable<ReturnType<typeof groupScheduleStatus>>;
  error: string;
  onChanged(schedule: Schedule): void;
  refresh(): void;
  onChangeDate(): void;
};

const headings = {
  cancelled: '일정이 취소됐어요.',
  confirmed: '일정 확정',
  respond: '내 가능 시간을 골라주세요.',
  waiting: '참여자의 가능 시간을 기다리고 있어요.',
  recommend: '모두 가능한 시간이 있어요.',
  noOverlap: '공통 가능 시간 없음',
  accept: '제안된 시간을 확인해 주세요.',
  proposed: '참여자의 수락을 기다리고 있어요.',
};

export function GroupScheduleDetail({ schedule, status, error, onChanged, refresh, onChangeDate }: Props) {
  const [choice, setChoice] = useState<number>();
  const [showChoices, setShowChoices] = useState(false);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState('');
  const lock = useRef(false);
  const version = schedule.proposal_version ?? 0;
  const proposed = schedule.proposed_start;
  const { organizer, phase, participants, mine, starts } = status;
  const closed = phase === 'confirmed' || phase === 'cancelled';
  const canPropose = organizer && !closed && starts.length > 0;
  const start = choice != null && starts.includes(choice) ? choice : proposed ?? starts[0];

  async function submit(action: 'accept' | 'propose') {
    if (lock.current || (action === 'propose' && start == null)) return;
    lock.current = true;
    setBusy(true);
    setActionError('');
    try {
      const updated = action === 'accept' ? await scheduleService.acceptTime(schedule.id, version)
        : await scheduleService.proposeTime(schedule.id, start!, version);
      onChanged(updated);
      setChoice(undefined);
      setShowChoices(false);
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : '일정을 갱신하지 못했어요. 다시 시도해 주세요.');
    } finally {
      lock.current = false;
      setBusy(false);
      refresh();
    }
  }

  return <MemoryScreen title={phase === 'confirmed' ? '확정 일정' : '그룹 일정'}>
    <ScrollView style={s.scroll} contentContainerStyle={s.content}>
      <View style={s.dateRow}>
        <View style={s.info}>
          <AppText weight="semibold">{status.name} · {participants.length}명</AppText>
          <AppText>{dateLabel(schedule.visit_date)}</AppText>
          <AppText style={s.caption}>{schedule.time_zone} 기준</AppText>
        </View>
        {organizer && !closed && <Touch disabled={busy} onPress={onChangeDate}><AppText>날짜 변경</AppText></Touch>}
      </View>
      <MemorySummary memory={schedule.memory} compact />
      <View style={s.panel}>
        <AppText accessibilityRole="header" weight="bold" style={s.heading}>{headings[phase]}</AppText>
        {proposed != null && <AppText weight="semibold">{proposalLabel(proposed)}</AppText>}
        {phase === 'noOverlap' && <AppText style={s.caption}>각자 가능 시간을 수정해 다시 맞춰볼 수 있어요.</AppText>}
        {phase === 'recommend' && !organizer && <AppText style={s.caption}>일정 생성자가 시간을 제안하면 알려드려요.</AppText>}
        {phase !== 'cancelled' && <>
          <AppText weight="semibold">가능 시간 입력 {status.submitted}/{participants.length}명</AppText>
          {proposed != null && <AppText weight="semibold">{status.progress}</AppText>}
          {participants.map(person => <View key={person.id} style={s.person}>
            <AppText numberOfLines={1} style={s.info}>{person.name}{person.id === schedule.created_by ? ' · 생성자' : ''}</AppText>
            <AppText style={s.caption}>
              {proposed != null && person.id !== schedule.created_by
                ? (person.acceptedVersion === version ? '수락 완료' : '수락 대기')
                : person.hours?.length ? '입력 완료' : '아직 입력 전'}
            </AppText>
          </View>)}
        </>}
      </View>
      {!closed && starts.length > 0 && <View style={s.panel}>
        <AppText weight="bold">모두 가능한 시간</AppText>
        {!canPropose && <AppText style={s.caption}>{starts.map(proposalLabel).join(' · ')}</AppText>}
        {canPropose && <>
          {!showChoices && start != null && <AppText weight="semibold">{proposalLabel(start)}</AppText>}
          {showChoices && <View accessibilityRole="radiogroup" style={s.choices}>
            {starts.map(option => <Touch key={option} accessibilityRole="radio" accessibilityState={{ checked: start === option }}
              disabled={busy} style={[s.choice, start === option && s.active]} onPress={() => setChoice(option)}>
              <AppText style={start === option ? s.activeText : undefined}>{proposalLabel(option)}</AppText>
            </Touch>)}
          </View>}
          <ActionButton title={showChoices ? '시간 선택 닫기' : '다른 시간 고르기'} secondary disabled={busy} onPress={() => setShowChoices(!showChoices)} />
        </>}
      </View>}
      {!!actionError && <AppText accessibilityRole="alert" style={s.error}>{actionError}</AppText>}
      {!!error && <View style={s.panel}>
        <AppText accessibilityRole="alert" style={s.error}>{error}</AppText>
        <ActionButton title="다시 불러오기" secondary onPress={refresh} />
      </View>}
    </ScrollView>
    {!closed && <View style={s.footer}>
      {phase === 'accept' && <ActionButton title={busy ? '처리 중…' : '이 시간으로 수락하기'}
        disabled={busy || !!error} onPress={() => { void submit('accept'); }} />}
      {canPropose && start != null && (proposed == null || showChoices) && <ActionButton
        title={busy ? '처리 중…' : proposalLabel(start) + ' 제안하기'} disabled={busy || !!error || start === proposed}
        onPress={() => { void submit('propose'); }} />}
      {mine && <ActionButton title={mine.hours?.length ? '내 가능 시간 수정' : '내 가능 시간 입력'}
        secondary={!!mine.hours?.length} disabled={busy || !!error}
        onPress={() => router.push({ pathname: '/schedule/hours', params: { proposal: schedule.id } })} />}
    </View>}
  </MemoryScreen>;
}

const s = StyleSheet.create({
  scroll: { flex: 1 },
  content: { paddingHorizontal: 24, paddingTop: 12, paddingBottom: 20, gap: 12 },
  dateRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  info: { flex: 1, minWidth: 0 },
  caption: { color: scheduleColors.caption, fontSize: 12, lineHeight: 18 },
  panel: { backgroundColor: colors.surface, padding: 20, borderRadius: 24, gap: 12 },
  heading: { fontSize: 20, lineHeight: 28 },
  person: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  choice: { paddingHorizontal: 10, borderRadius: 12, borderWidth: 1, borderColor: scheduleColors.line },
  active: { backgroundColor: colors.text, borderColor: colors.text },
  activeText: { color: colors.surface },
  error: { color: colors.error },
  footer: { paddingHorizontal: 24, paddingVertical: 12, gap: 8 },
});
