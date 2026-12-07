import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { AppText, Touch } from '../components/ui';
import { colors } from '../theme';
import { Chevron, scheduleColors } from './components';
import { calendarMonth, calendarWeeks, dateLabel, localDay } from './scheduleModel';

/** The same calendar grid is used by chat scheduling and private share dates. */
export function CalendarPicker({ value, onChange, minimum, disabled = false, today = localDay() }: {
  value?: string; onChange(day: string): void; minimum?: string; disabled?: boolean; today?: string;
}) {
  const [month, setMonth] = useState(() => calendarMonth(value ?? minimum ?? localDay()));
  return <View style={s.calendar}>
    <View style={s.month}>
      <Touch accessibilityLabel="이전 달" disabled={disabled || (!!minimum && localDay(month) <= minimum.slice(0, 7) + '-01')}
        onPress={() => setMonth(current => calendarMonth(localDay(current), -1))}><Chevron /></Touch>
      <AppText weight="bold" style={s.monthText} accessibilityLiveRegion="polite">{month.getFullYear()}년 {month.getMonth() + 1}월</AppText>
      <Touch accessibilityLabel="다음 달" disabled={disabled} onPress={() => setMonth(current => calendarMonth(localDay(current), 1))}><Chevron next /></Touch>
    </View>
    <View style={s.week}>{['일', '월', '화', '수', '목', '금', '토'].map(day => <AppText key={day} weight="medium" style={s.weekday}>{day}</AppText>)}</View>
    {calendarWeeks(month).map((week, index) => <View key={index} style={s.week}>
      {week.map((day, column) => !day ? <View key={column} style={s.cell} /> : <Pressable key={day}
        accessibilityRole="button" accessibilityLabel={dateLabel(day) + (day === today ? ', 오늘' : '')}
        accessibilityState={{ selected: day === value, disabled: disabled || (!!minimum && day < minimum) }}
        disabled={disabled || (!!minimum && day < minimum)} onPress={() => onChange(day)} style={[s.cell, day === today && s.today, day === value && s.selected]}>
        <AppText weight={day === value ? 'bold' : 'medium'} style={[s.day, !!minimum && day < minimum && s.past, day === value && s.selectedText]}>{Number(day.slice(-2))}</AppText>
      </Pressable>)}
    </View>)}
  </View>;
}
const s = StyleSheet.create({
  calendar: { paddingHorizontal: 16, paddingVertical: 24, gap: 16, borderRadius: 24, backgroundColor: colors.surface },
  month: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  monthText: { fontSize: 18, lineHeight: 25 },
  week: { flexDirection: 'row', gap: 1 }, weekday: { flex: 1, textAlign: 'center', fontSize: 12, lineHeight: 17, color: scheduleColors.caption },
  cell: { flex: 1, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: 'transparent' },
  today: { borderColor: colors.text },
  selected: { backgroundColor: colors.black }, selectedText: { color: colors.surface },
  day: { fontSize: 15, lineHeight: 21 }, past: { color: scheduleColors.dim },
});
