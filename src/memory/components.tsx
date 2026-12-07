import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useEffect, useState, type PropsWithChildren, type ReactNode } from 'react';
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppText, Touch } from '../components/ui';
import { screenshotImageUrl } from '../data/screenshotService';
import { colors } from '../theme';
import type { ScheduleMemory } from './scheduleService';

const backIcon = require('../../assets/onboarding/back.svg');
const placeholder = require('../../assets/figma/save-link.svg');
const calendar = require('../../assets/figma/schedule-button-calendar.svg');
const previousMonth = require('../../assets/figma/schedule-chevron-left.svg');
const nextMonth = require('../../assets/figma/schedule-chevron-right.svg');
export const scheduleColors = { background: colors.background, disabled: '#E8E9ED', caption: '#60656E', dim: '#B7BAC1', line: '#E8E9ED' };

export function MemoryScreen({ title, action, onBack, children }: PropsWithChildren<{ title: string; action?: ReactNode; onBack?(): void }>) {
  return <SafeAreaView style={s.screen} edges={['top', 'left', 'right', 'bottom']}>
    <View style={[s.header, !!action && s.headerWithAction]}>
      <Touch accessibilityLabel="뒤로 가기" onPress={onBack ?? (() => router.canGoBack() ? router.back() : router.replace('/(tabs)/search'))}>
        <Image source={backIcon} style={s.chevron} contentFit="contain" accessible={false} />
      </Touch>
      <AppText accessibilityRole="header" weight="bold" style={s.heading}>{title}</AppText>
      {action}
    </View>
    {children}
  </SafeAreaView>;
}

export function ActionButton({ title, onPress, disabled = false, secondary = false, calendarIcon = false, style }:
  { title: string; onPress(): void; disabled?: boolean; secondary?: boolean; calendarIcon?: boolean; style?: StyleProp<ViewStyle> }) {
  return <Pressable accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled} onPress={onPress}
    style={({ pressed }) => [s.button, secondary && s.secondary, disabled && s.disabled, pressed && s.pressed, style]}>
    {calendarIcon && <Image source={calendar} style={s.calendar} accessible={false} />}
    <AppText weight="semibold" style={{ fontSize: 16, lineHeight: 22, color: disabled ? scheduleColors.caption : secondary ? colors.text : colors.surface }}>
      {title}
    </AppText>
  </Pressable>;
}

export function Chevron({ next = false }: { next?: boolean }) {
  return <Image source={next ? nextMonth : previousMonth} accessible={false} style={s.chevron} contentFit="contain" />;
}

export function MemoryPhoto({ url, style, contain = false }: { url?: string; style?: StyleProp<ViewStyle>; contain?: boolean }) {
  const [failed, setFailed] = useState<string>();
  const [resolved, setResolved] = useState<{ key: string; url: string }>();
  useEffect(() => {
    if (!url?.startsWith('mimo-image:')) return;
    let active = true;
    const load = () => { void screenshotImageUrl(url.slice(11)).then(value => { if (active) { setResolved({ key: url, url: value }); setFailed(undefined); } }).catch(() => { if (active) setFailed(url); }); };
    load();
    const refresh = setInterval(load, 240000);
    return () => { active = false; clearInterval(refresh); };
  }, [url]);
  const source = url?.startsWith('mimo-image:') ? resolved?.key === url ? resolved.url : undefined : url;
  return <View style={[s.photo, style]}>
    {source && url !== failed
      ? <Image source={source} style={StyleSheet.absoluteFill} contentFit={contain ? "contain" : "cover"} accessible={false} onError={() => setFailed(url)} />
      : <Image source={placeholder} style={s.placeholder} contentFit="contain" accessible={false} />}
  </View>;
}

export function MemorySummary({ memory, peer, compact = false }: { memory: ScheduleMemory; peer?: string; compact?: boolean }) {
  return <View style={[s.summary, compact && s.compact]}>
    <MemoryPhoto url={memory.thumbnailUrl} style={[s.miniPhoto, compact && s.compactPhoto]} />
    <View style={s.summaryText}>
      <AppText weight="medium" style={s.caption} numberOfLines={1}>{peer ? peer + '님과 함께 · ' : ''}{memory.source}</AppText>
      <AppText weight="semibold" numberOfLines={2} style={[s.summaryTitle, compact && s.compactTitle]}>{memory.title}</AppText>
    </View>
  </View>;
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: scheduleColors.background },
  header: { height: 56, paddingLeft: 12, paddingRight: 16, gap: 8, flexDirection: 'row', alignItems: 'center' },
  headerWithAction: { gap: 0 },
  heading: { flex: 1, fontSize: 22, lineHeight: 31 },
  chevron: { width: 20, height: 20 },
  button: { minHeight: 54, paddingHorizontal: 18, paddingVertical: 12, borderRadius: 18, backgroundColor: colors.text, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8 },
  secondary: { backgroundColor: colors.surface },
  disabled: { backgroundColor: scheduleColors.disabled },
  pressed: { opacity: 0.72 },
  calendar: { width: 20, height: 20 },
  photo: { overflow: 'hidden', backgroundColor: scheduleColors.disabled, alignItems: 'center', justifyContent: 'center' },
  placeholder: { width: 24, height: 24, opacity: 0.65 },
  summary: { minHeight: 91, padding: 16, flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 20, backgroundColor: colors.surface },
  compact: { minHeight: 72, paddingVertical: 12, borderRadius: 18 },
  miniPhoto: { width: 52, height: 52, borderRadius: 12 },
  compactPhoto: { width: 48, height: 48 },
  summaryText: { flex: 1, gap: 4 },
  caption: { fontSize: 11, lineHeight: 15, color: scheduleColors.caption },
  summaryTitle: { fontSize: 14, lineHeight: 20 },
  compactTitle: { fontSize: 13, lineHeight: 18 },
});
