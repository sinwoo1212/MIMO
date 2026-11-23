import { useCallback, useRef, type PropsWithChildren, type ReactNode } from 'react';
import { Image } from 'expo-image';
import { router, useFocusEffect } from 'expo-router';
import { ActivityIndicator, KeyboardAvoidingView, Platform, ScrollView, StatusBar, StyleSheet, TextInput, View, type TextInputProps } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppText, Touch } from '../components/ui';
import { colors, fonts } from '../theme';
import { onboardingAssets } from '../onboarding/assets';

export function useStatusBar(dark: boolean) {
  useFocusEffect(useCallback(() => { StatusBar.setBarStyle(dark ? 'light-content' : 'dark-content', true); }, [dark]));
}
export function BrandLogo() {
  return <Image accessible accessibilityLabel="mimo." source={onboardingAssets.brandLogo} contentFit="contain" style={{ width: 120, height: 38 }} />;
}
export function AuthHeader({ fallback = '/introduction' }: { fallback?: '/introduction' | '/login' }) {
  return <View style={a.header}>
    <Touch accessibilityLabel="뒤로 가기" onPress={() => router.canGoBack() ? router.back() : router.replace(fallback)} style={{ width: 44, marginLeft: -10 }}><Image source={onboardingAssets.back} style={{ width: 24, height: 24 }} /></Touch>
    <View pointerEvents="none" style={a.headerBrand}><BrandLogo /></View>
    <View style={{ width: 44 }} />
  </View>;
}
export function AuthPage({ children, footer, fallback, signup = false }: PropsWithChildren<{ footer?: ReactNode; fallback?: '/introduction' | '/login'; signup?: boolean }>) {
  useStatusBar(false);
  return <SafeAreaView style={a.screen}>
    <AuthHeader fallback={fallback} />
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" contentContainerStyle={[a.body, signup && { paddingTop: 20, gap: 20 }]}>
        {children}
        <View style={{ flex: 1, minHeight: 12 }} />
        {footer}
      </ScrollView>
    </KeyboardAvoidingView>
  </SafeAreaView>;
}
export function AuthButton({ title, onPress, disabled = false, busy = false, variant = 'primary' }: { title: string; onPress(): void; disabled?: boolean; busy?: boolean; variant?: 'primary' | 'kakao' | 'welcome' }) {
  const off = disabled || busy;
  return <Touch accessibilityLabel={title} accessibilityState={{ disabled: off, busy }} disabled={off} onPress={onPress}
    style={[a.button, variant === 'kakao' && { backgroundColor: '#FEE500' }, variant === 'welcome' && { backgroundColor: colors.surface, borderRadius: 28, minHeight: 56 }, off && { backgroundColor: '#E1E3E8' }]}>
    {busy ? <ActivityIndicator color={colors.muted} accessibilityLabel="처리 중" /> : <AppText weight="semibold" style={{ fontSize: 16, lineHeight: 22.4, color: off ? '#626773' : variant === 'primary' ? colors.surface : colors.text }}>{title}</AppText>}
  </Touch>;
}
export function Field({ label, error, hint, compact = false, onToggle, shown, inputRef, ...props }: TextInputProps & { label: string; error?: string; hint?: string; compact?: boolean; onToggle?(): void; shown?: boolean; inputRef?: React.Ref<TextInput> }) {
  return <View style={{ gap: compact ? 6 : 8 }}>
    <AppText weight="semibold">{label}</AppText>
    <View style={[a.inputBox, { minHeight: compact ? 48 : 54 }, !!error && { borderColor: colors.error }]}>
      <TextInput ref={inputRef} accessibilityLabel={label} accessibilityHint={error || hint} placeholderTextColor="#737781" style={[a.input, { fontSize: compact ? 14 : 15 }]} {...props} />
      {onToggle && <Touch accessibilityLabel={`${label} ${shown ? '숨김' : '표시'}`} accessibilityState={{ expanded: shown }} onPress={onToggle}><AppText weight="medium" style={{ fontSize: 12, color: '#626773' }}>{shown ? '숨김' : '표시'}</AppText></Touch>}
    </View>
    {hint && <AppText style={a.hint}>{hint}</AppText>}
    {error ? <AppText accessibilityRole="alert" accessibilityLiveRegion="polite" style={a.error}>{error}</AppText> : null}
  </View>;
}
export function RequestMessage({ children }: PropsWithChildren) {
  return children ? <AppText accessibilityRole="alert" accessibilityLiveRegion="polite" style={a.error}>{children}</AppText> : null;
}
/** Immediate ref lock prevents duplicate submits even before React rerenders. */
export function useRequestLock() {
  return useRef(false);
}
export const a = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  header: { height: 48, paddingHorizontal: 24, justifyContent: 'space-between', flexDirection: 'row', alignItems: 'center' },
  headerBrand: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  body: { flexGrow: 1, paddingHorizontal: 24, paddingTop: 28, paddingBottom: 12, gap: 28 },
  title: { fontSize: 27, lineHeight: 38 },
  subtitle: { fontSize: 14, lineHeight: 22, color: '#626773' },
  button: { backgroundColor: colors.text, borderRadius: 18, minHeight: 54, paddingHorizontal: 20, paddingVertical: 16 },
  inputBox: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: '#E2E3E8', borderRadius: 16, backgroundColor: colors.surface, paddingHorizontal: 16 },
  input: { flex: 1, fontFamily: fonts.regular, color: colors.text, paddingVertical: 12, minWidth: 0 },
  hint: { color: '#626773', fontSize: 12, lineHeight: 16 },
  error: { color: colors.error, fontSize: 12, lineHeight: 18 },
});
