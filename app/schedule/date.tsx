import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { EmptyState } from '../../src/components/ui';
import { useMemoryFlow } from '../../src/memory/MemoryFlowProvider';
import { ActionButton, MemoryScreen, MemorySummary } from '../../src/memory/components';
import { dayInZone } from '../../src/memory/scheduleModel';
import { CalendarPicker } from '../../src/memory/CalendarPicker';

export default function ScheduleDateScreen() {
  const { draft, selectDate } = useMemoryFlow();
  const { bottom } = useSafeAreaInsets();
  const zone = draft?.selection.scheduleTimeZone;
  const [today, setToday] = useState(() => dayInZone(zone));
  useFocusEffect(useCallback(() => {
    setToday(dayInZone(zone));
    const timer = setInterval(() => setToday(dayInZone(zone)), 60000);
    return () => clearInterval(timer);
  }, [zone]));
  const selected = draft?.date;
  const canContinue = !!selected && selected >= today;

  return <MemoryScreen title="날짜 정하기">
    {draft ? <>
      <ScrollView style={s.scroll} contentContainerStyle={s.content} showsVerticalScrollIndicator={false}>
        <MemorySummary memory={draft.selection.memory} peer={draft.selection.peer?.name} />
        <CalendarPicker value={selected} onChange={selectDate} minimum={today} today={today} />
      </ScrollView>
      <View style={[s.footer, { paddingBottom: Math.max(0, 34 - bottom) }]}>
        <ActionButton title="가능 시간 정하기" disabled={!canContinue}
          onPress={() => { if (canContinue) router.push('/schedule/hours'); }} />
      </View>
    </> : <View style={s.content}><EmptyState title="날짜를 정할 기억을 다시 선택해주세요." /></View>}
  </MemoryScreen>;
}

const s = StyleSheet.create({
  scroll: { flex: 1 },
  content: { paddingHorizontal: 24, paddingTop: 24, paddingBottom: 20, gap: 24 },
  footer: { paddingHorizontal: 24, paddingTop: 12 },
});
