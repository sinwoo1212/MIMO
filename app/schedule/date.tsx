import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { AppText, EmptyState, Touch } from '../../src/components/ui';
import { useMemoryFlow } from '../../src/memory/MemoryFlowProvider';
import { ActionButton, Chevron, MemoryScreen, MemorySummary, scheduleColors } from '../../src/memory/components';
import { calendarMonth, calendarWeeks, dateLabel, dayInZone, localDay } from '../../src/memory/scheduleModel';
import { colors } from '../../src/theme';

const weekdays = ['일', '월', '화', '수', '목', '금', '토'];

export default function ScheduleDateScreen() {
  const { draft, selectDate } = useMemoryFlow();
  const zone = draft?.selection.scheduleTimeZone;
  const [today, setToday] = useState(() => dayInZone(zone));
  const [month, setMonth] = useState(() => calendarMonth(draft?.date ?? today));
  useFocusEffect(useCallback(() => {
    setToday(dayInZone(zone));
    const timer = setInterval(() => setToday(dayInZone(zone)), 60000);
    return () => clearInterval(timer);
  }, [zone]));
  const monthKey = localDay(month);
  const previousDisabled = monthKey <= today.slice(0, 7) + '-01';
  const selected = draft?.date;
  const canContinue = !!selected && selected >= today;

  return <MemoryScreen title="날짜 정하기">
    {draft ? <>
      <ScrollView style={s.scroll} contentContainerStyle={s.content} showsVerticalScrollIndicator={false}>
        <MemorySummary memory={draft.selection.memory} peer={draft.selection.peer?.name} />
        <View style={s.calendar}>
          <View style={s.month}>
            <Touch accessibilityLabel="이전 달" disabled={previousDisabled}
              onPress={() => setMonth(current => calendarMonth(localDay(current), -1))}><Chevron /></Touch>
            <AppText accessibilityLiveRegion="polite" weight="bold" style={s.monthText}>{month.getFullYear()}년 {month.getMonth() + 1}월</AppText>
            <Touch accessibilityLabel="다음 달" onPress={() => setMonth(current => calendarMonth(localDay(current), 1))}><Chevron next /></Touch>
          </View>
          <View style={s.week}>{weekdays.map(day => <AppText key={day} style={s.weekday}>{day}</AppText>)}</View>
          {calendarWeeks(month).map((week, index) => <View key={index} style={s.week}>
            {week.map((day, column) => {
              if (!day) return <View key={column} style={s.cell} />;
              const disabled = day < today;
              const active = day === selected;
              return <Pressable key={day} accessibilityRole="button" accessibilityLabel={dateLabel(day) + (day === today ? ', 오늘' : '')}
                accessibilityState={{ selected: active, disabled }} disabled={disabled} onPress={() => selectDate(day)}
                style={[s.cell, day === today && s.today, active && s.selected]}>
                <AppText weight={active ? 'semibold' : 'medium'} style={[s.day, disabled && s.past, active && s.selectedText]}>{Number(day.slice(-2))}</AppText>
              </Pressable>;
            })}
          </View>)}
        </View>
      </ScrollView>
      <View style={s.footer}>
        <ActionButton title="가능 시간 정하기" disabled={!canContinue}
          onPress={() => { if (canContinue) router.push('/schedule/hours'); }} />
      </View>
    </> : <View style={s.content}><EmptyState title="날짜를 정할 기억을 다시 선택해주세요." /></View>}
  </MemoryScreen>;
}

const s = StyleSheet.create({
  scroll: { flex: 1 },
  content: { paddingHorizontal: 24, paddingTop: 24, paddingBottom: 20, gap: 24 },
  calendar: { paddingHorizontal: 16, paddingVertical: 24, gap: 16, borderRadius: 24, backgroundColor: colors.surface },
  month: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  monthText: { fontSize: 20, lineHeight: 28 },
  week: { flexDirection: 'row' },
  weekday: { flex: 1, textAlign: 'center', fontSize: 12, lineHeight: 17, color: scheduleColors.caption },
  cell: { flex: 1, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: 'transparent' },
  today: { borderColor: colors.black },
  selected: { backgroundColor: colors.black, borderColor: colors.black },
  selectedText: { color: colors.surface },
  day: { fontSize: 16, lineHeight: 22 },
  past: { color: scheduleColors.dim },
  footer: { paddingHorizontal: 24, paddingTop: 12, paddingBottom: 12 },
});
