import { router, useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useAuth } from '../../src/auth/AuthProvider';
import { useChats } from '../../src/chat/ChatProvider';
import { AppText, EmptyState, Loading, Touch } from '../../src/components/ui';
import { useMemoryFlow } from '../../src/memory/MemoryFlowProvider';
import { ActionButton, MemoryScreen, MemorySummary, scheduleColors } from '../../src/memory/components';
import { commonHours, dateLabel, hourLabel, localDay } from '../../src/memory/scheduleModel';
import { useSchedule } from '../../src/memory/useSchedule';
import { colors } from '../../src/theme';

export default function ScheduleStatusScreen() {
  const { id: param } = useLocalSearchParams<{ id: string }>();
  const id = typeof param === 'string' && /^[a-z0-9-]{8,150}$/i.test(param) ? param : undefined;
  const { schedule, error, refresh } = useSchedule(id, true);
  const { session } = useAuth();
  const chats = useChats();
  const { begin } = useMemoryFlow();
  const [showTimes, setShowTimes] = useState(false);
  const scroll = useRef<ScrollView>(null);
  const revealTimes = useRef(false);

  if (!id || !schedule) return <MemoryScreen title="시간 맞추기"><View style={s.content}>
    {id && !error ? <Loading /> : <EmptyState title={error || '일정을 찾을 수 없어요.'}>
      {id && <ActionButton title="다시 불러오기" secondary onPress={refresh} />}
    </EmptyState>}
  </View></MemoryScreen>;

  const organizer = schedule.created_by === session?.userId;
  const peer = chats.chats.find(chat => chat.id === schedule.room_id)?.peer;
  const partner = peer?.name ?? '상대방';
  const mine = organizer ? schedule.organizer_hours : schedule.guest_hours;
  const theirs = organizer ? schedule.guest_hours : schedule.organizer_hours;
  const bothEntered = !!mine && !!theirs;
  const overlap = mine && theirs ? commonHours(mine, theirs) : [];
  const title = bothEntered ? '두 사람의 시간이 모였어요' : mine ? '내 시간은 공유했어요' : '내 가능 시간을 골라주세요';
  const instruction = bothEntered ? '시간표에서 서로 가능한 시간을 확인할 수 있어요.'
    : mine ? partner + '님의 가능 시간을 기다리고 있어요.\n두 사람의 입력이 모이면 함께 확인할 수 있어요.'
    : partner + '님이 가능한 시간을 공유했어요. 이날 가능한 시간을 골라주세요.';

  function changeDate() {
    if (!schedule) return;
    begin({
      memory: { ...schedule.memory, id: schedule.id, createdAt: schedule.created_at },
      peer, roomId: schedule.room_id,
    }, schedule.visit_date >= localDay() ? schedule.visit_date : undefined);
    router.push('/schedule/date');
  }

  return <MemoryScreen title="시간 맞추기">
    <ScrollView ref={scroll} style={s.scroll} contentContainerStyle={s.content} showsVerticalScrollIndicator={false}
      onContentSizeChange={() => {
        if (showTimes && revealTimes.current) {
          revealTimes.current = false;
          scroll.current?.scrollToEnd();
        }
      }}>
      <AppText weight="semibold" style={s.caption}>{bothEntered ? '두 사람 입력 완료' : mine ? '2 / 3 · ' + partner + '님의 시간 기다리기' : '가능 시간 입력 요청'}</AppText>
      <View style={s.dateRow}>
        <View style={{ flex: 1, gap: 3 }}>
          <AppText style={s.caption}>방문 날짜</AppText>
          <AppText weight="semibold" style={s.date}>{dateLabel(schedule.visit_date)}</AppText>
          {schedule.time_zone !== Intl.DateTimeFormat().resolvedOptions().timeZone &&
            <AppText style={s.caption}>{schedule.time_zone} 기준</AppText>}
        </View>
        {organizer && <Touch onPress={changeDate} accessibilityLabel="날짜 변경" style={s.change}>
          <AppText weight="semibold">날짜 변경</AppText>
        </Touch>}
      </View>
      <MemorySummary memory={schedule.memory} peer={peer?.name} compact />
      <View style={s.panel}>
        <AppText weight="bold" style={s.title}>{title}</AppText>
        <AppText style={s.body}>{instruction}</AppText>
        <View style={s.line} />
        <AppText weight="semibold">나 · {mine ? '입력 완료' : '아직 입력 전'}</AppText>
        <AppText weight="semibold" style={theirs ? undefined : s.body}>{partner} · {theirs ? '입력 완료' : '아직 입력 전'}</AppText>
      </View>
      {mine && <AppText style={s.body}>내가 공유한 시간 <AppText weight="semibold">{mine.length}개</AppText></AppText>}
      {showTimes && <View style={s.panel}>
        <Availability label="내 가능 시간" slots={mine} />
        <Availability label={partner + '님의 가능 시간'} slots={theirs} />
        {bothEntered && <Availability label="서로 가능한 시간" slots={overlap} />}
      </View>}
      {!!error && <View style={{ gap: 8 }}>
        <AppText accessibilityRole="alert" style={{ color: colors.error }}>{error}</AppText>
        <ActionButton title="다시 불러오기" secondary onPress={refresh} />
      </View>}
    </ScrollView>
    <View style={s.footer}>
      <ActionButton title={mine ? '내 가능 시간 수정' : '내 가능 시간 입력'} secondary={!!mine}
        onPress={() => router.push({ pathname: '/schedule/hours', params: { proposal: id } })} />
      <ActionButton title={showTimes ? '시간표 닫기' : '시간표 확인하기'} secondary={!mine} onPress={() => {
        revealTimes.current = !showTimes;
        setShowTimes(!showTimes);
      }} />
    </View>
  </MemoryScreen>;
}

function Availability({ label, slots }: { label: string; slots: number[] | null }) {
  return <View style={{ gap: 6 }}>
    <AppText weight="semibold">{label}</AppText>
    <AppText style={s.body}>{slots ? slots.map(hourLabel).join(' · ') || '겹치는 시간이 없어요.' : '아직 입력 전이에요.'}</AppText>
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
  footer: { paddingHorizontal: 24, paddingTop: 12, paddingBottom: 12, gap: 8 },
});
