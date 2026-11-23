import { useState } from 'react';
import { router } from 'expo-router';
import { KeyboardAvoidingView, Platform, ScrollView, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppText, Button, Header, styles } from '../src/components/ui';
import { useApp } from '../src/data/AppProvider';
import { colors } from '../src/theme';

export default function SaveScreen() {
  const { saveLink } = useApp();
  const [url, setUrl] = useState('');
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  function close() { if (router.canGoBack()) router.back(); else router.replace('/'); }
  async function save() {
    if (busy) return;
    setBusy(true); setError('');
    try { await saveLink(url, title); close(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : '저장하지 못했어요. 다시 시도해주세요.'); }
    finally { setBusy(false); }
  }
  return <SafeAreaView style={styles.screen}>
    <Header title="링크 저장" />
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[styles.body, { flexGrow: 1 }]}>
        <AppText style={{ color: colors.muted }}>기억하고 싶은 링크를 모아두세요.</AppText>
        <AppText style={styles.label}>링크 주소</AppText>
        <TextInput accessibilityLabel="링크 주소" placeholder="https://" placeholderTextColor={colors.muted} value={url} onChangeText={value => { setUrl(value); setError(''); }} autoCapitalize="none" autoCorrect={false} keyboardType="url" style={styles.input} editable={!busy} />
        <AppText style={styles.label}>제목 (선택)</AppText>
        <TextInput accessibilityLabel="링크 제목" placeholder="어떤 링크인가요?" placeholderTextColor={colors.muted} value={title} onChangeText={setTitle} style={styles.input} maxLength={120} editable={!busy} returnKeyType="done" onSubmitEditing={save} />
        {error ? <AppText accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.error}>{error}</AppText> : null}
        <View style={{ flex: 1, minHeight: 20 }} />
        <AppText style={{ color: colors.muted, fontSize: 12 }}>저장한 링크는 이 기기에 보관돼요.</AppText>
        <Button title={busy ? '저장 중…' : '저장하기'} onPress={save} disabled={busy || !url.trim()} />
        <Button title="취소" onPress={close} disabled={busy} secondary />
      </ScrollView>
    </KeyboardAvoidingView>
  </SafeAreaView>;
}
