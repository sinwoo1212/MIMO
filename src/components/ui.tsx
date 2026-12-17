import { Image } from 'expo-image';
import { router } from 'expo-router';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View, type PressableProps, type StyleProp, type TextProps, type ViewStyle } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors, fonts, radii, spacing } from '../theme';
import type { PropsWithChildren, ReactNode } from 'react';

export function AppText({ weight = 'regular', style, ...props }: TextProps & { weight?: keyof typeof fonts }) {
  return <Text {...props} style={[{ fontFamily: fonts[weight], fontSize: 14, lineHeight: 20, color: colors.text }, style]} />;
}
export function Touch({ style, ...props }: Omit<PressableProps, 'style'> & { style?: StyleProp<ViewStyle> }) {
  return <Pressable accessibilityRole="button" {...props} style={({ pressed }) => [styles.touch, style, (pressed || props.disabled) && styles.pressed]} />;
}
const icons = {
  bell: require('../../assets/figma/bell.svg'), search: require('../../assets/figma/search.svg'),
  plus: require('../../assets/figma/plus.svg'), home: require('../../assets/figma/home.svg'),
  searchTab: require('../../assets/figma/search-tab.svg'), save: require('../../assets/figma/save.svg'),
  chat: require('../../assets/figma/chat.svg'), user: require('../../assets/figma/user.svg'),
};
const dimensions = { bell: 22, search: 21, plus: 24, home: 24, searchTab: 24, save: 23, chat: 24, user: 24 };
export function Icon({ name, tint }: { name: keyof typeof icons; tint?: string }) {
  const size = dimensions[name];
  return <Image source={icons[name]} style={{ width: size, height: size }} contentFit="contain" tintColor={tint} accessible={false} />;
}
export function Logo() {
  // Preserve the original 313 × 38 header slot; artwork occupies x=0…116.
  return <View accessible accessibilityLabel="mimo." style={styles.logo}>
    <Image source={require('../../assets/figma/logo.svg')} style={{ width: 313, height: 38 }} contentFit="contain" accessible={false} />
  </View>;
}
export function Header({ title, back = false, action, height }: { title?: string; back?: boolean; action?: ReactNode; height?: number }) {
  return <View style={[styles.header, height !== undefined && { minHeight: height }]}>
    {back && <Touch accessibilityLabel="뒤로 가기" onPress={() => router.canGoBack() ? router.back() : router.replace('/')} style={styles.back}><AppText style={{ fontSize: 28, lineHeight: 32 }}>‹</AppText></Touch>}
    <View style={{ flex: 1 }}>{title ? <AppText weight="bold" style={{ fontSize: 22, lineHeight: 31 }}>{title}</AppText> : <Logo />}</View>
    {action}
  </View>;
}
export function Screen({ children, title, back, action, scroll = true, detail = false, headerHeight }: PropsWithChildren<{ title?: string; back?: boolean; action?: ReactNode; scroll?: boolean; detail?: boolean; headerHeight?: number }>) {
  return <SafeAreaView edges={detail ? ['top', 'left', 'right', 'bottom'] : ['top', 'left', 'right']} style={styles.screen}>
    <Header title={title} back={back} action={action} height={headerHeight} />
    {scroll ? <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">{children}</ScrollView> : children}
  </SafeAreaView>;
}
export function SectionTitle({ title, action, onPress }: { title: string; action?: string; onPress?: () => void }) {
  return <View style={styles.sectionTitle}>
    <AppText weight="bold" style={{ flex: 1, fontSize: 18, lineHeight: 25.2 }}>{title}</AppText>
    {action && <Touch accessibilityLabel={`${title} ${action}`} onPress={onPress} style={styles.textAction}><AppText weight="medium" style={{ fontSize: 12, color: colors.muted }}>{action}</AppText></Touch>}
  </View>;
}
export function EmptyState({ title, description, large = false, children }: PropsWithChildren<{ title: string; description?: string; large?: boolean }>) {
  return <View style={[styles.empty, large && styles.emptyLarge]}>
    <AppText weight="medium" style={styles.center}>{title}</AppText>
    {description && <AppText style={[styles.center, styles.description]}>{description}</AppText>}
    {children}
  </View>;
}
export function Button({ title, onPress, disabled, secondary = false }: { title: string; onPress(): void; disabled?: boolean; secondary?: boolean }) {
  return <Touch accessibilityLabel={title} accessibilityState={{ disabled }} disabled={disabled} onPress={onPress} style={[styles.button, secondary && styles.secondary]}>
    <AppText weight="semibold" style={{ color: secondary ? colors.text : colors.surface }}>{title}</AppText>
  </Touch>;
}
export function Loading() { return <ActivityIndicator color={colors.text} accessibilityLabel="불러오는 중" />; }
export const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  body: { paddingHorizontal: spacing.page, paddingTop: 12, paddingBottom: 28, gap: spacing.section },
  header: { minHeight: 56, paddingHorizontal: spacing.page, flexDirection: 'row', alignItems: 'center', gap: 10 },
  logo: { width: 117, height: 38, overflow: 'hidden' },
  back: { width: 44, marginLeft: -12 },
  touch: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.55 },
  sectionTitle: { minHeight: 28, flexDirection: 'row', gap: 10, alignItems: 'center' },
  textAction: { minHeight: 44, marginVertical: -8, alignItems: 'flex-end' },
  empty: { backgroundColor: colors.surface, borderRadius: radii.card, padding: 20, minHeight: 106, alignItems: 'center', justifyContent: 'center', gap: 6 },
  emptyLarge: { minHeight: 200 },
  center: { textAlign: 'center' },
  description: { fontSize: 12, lineHeight: 18, color: colors.muted },
  button: { minHeight: 52, paddingHorizontal: 20, borderRadius: radii.small, backgroundColor: colors.black },
  secondary: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line },
  input: { backgroundColor: colors.surface, borderRadius: radii.small, padding: 16, fontFamily: fonts.medium, color: colors.text, fontSize: 16, minHeight: 54, borderWidth: 1, borderColor: colors.line },
  label: { fontFamily: fonts.semibold, fontSize: 14, color: colors.text },
  error: { color: colors.error, fontSize: 13 },
  card: { backgroundColor: colors.surface, borderRadius: radii.card, padding: 20, gap: 12 },
});
