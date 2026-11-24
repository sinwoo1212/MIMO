import { useEffect, useRef, useState } from 'react';
import { router } from 'expo-router';
import { ActivityIndicator, Keyboard, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { copyText } from './clipboard';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../auth/AuthProvider';
import { supabase } from '../auth/supabaseClient';
import { AppText, Touch } from '../components/ui';
import { colors, fonts } from '../theme';
import { createFriendService, normalizeSearch, type FriendCandidate } from './service';
import { useFriends } from './FriendProvider';

const service = createFriendService(supabase);

export function FriendInviteModal({ onClose }: { onClose(): void }) {
  const { session } = useAuth();
  const social = useFriends();
  const insets = useSafeAreaInsets();
  const [step, setStep] = useState<'methods' | 'mimo'>('methods');
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<FriendCandidate[]>([]);
  const [selected, setSelected] = useState<FriendCandidate | null>(null);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [copied, setCopied] = useState(false);
  const [sending, setSending] = useState(false);
  const [retry, setRetry] = useState(0);
  const version = useRef(0);
  const mounted = useRef(true);
  const sendLock = useRef(false);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const term = normalizeSearch(query);
  const validTerm = /^[a-z0-9_]{1,32}$/.test(term);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; if (copyTimer.current) clearTimeout(copyTimer.current); };
  }, []);

  useEffect(() => {
    const current = ++version.current;
    const controller = new AbortController();
    if (step !== 'mimo' || !validTerm || !session?.userId) { setSearching(false); return; }
    setSearching(true);
    const timer = setTimeout(() => {
      service.search(term, controller.signal).then(users => {
        if (current !== version.current || controller.signal.aborted) return;
        setResults(users.filter(user => user.id !== session.userId)); setError('');
        setSelected(previous => previous ? users.find(user => user.id === previous.id) ?? null : null);
      }).catch((cause: unknown) => {
        if (current !== version.current || controller.signal.aborted) return;
        setError(cause instanceof Error ? cause.message : '친구 검색에 실패했어요.');
      }).finally(() => {
        if (current === version.current && !controller.signal.aborted) setSearching(false);
      });
    }, 250);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [query, term, validTerm, step, retry, session?.userId, social.revision]);

  function changeQuery(value: string) {
    // Immediately invalidate old requests; their responses must not replace a newer query.
    version.current++;
    setQuery(value); setResults([]); setSelected(null); setError(''); setNotice('');
    setSearching(/^[a-z0-9_]{1,32}$/.test(normalizeSearch(value)));
  }

  async function copyId() {
    if (!session?.username) return;
    try {
      await copyText(session.username);
      if (!mounted.current) return;
      setCopied(true); setError('');
      if (copyTimer.current) clearTimeout(copyTimer.current);
      copyTimer.current = setTimeout(() => setCopied(false), 2000);
    } catch { if (mounted.current) setError('아이디를 복사하지 못했어요. 다시 시도해주세요.'); }
  }

  async function sendRequest() {
    if (!selected || selected.request_status !== 'none' || sendLock.current) return;
    sendLock.current = true; setSending(true); setError(''); Keyboard.dismiss();
    const target = selected;
    try {
      await social.sendRequest(target.id);
      if (!mounted.current) return;
      setSelected(current => current?.id === target.id ? { ...current, request_status: 'sent' } : current);
      setResults(current => current.map(user => user.id === target.id ? { ...user, request_status: 'sent' } : user));
      setNotice(`${target.nickname || target.username}님에게 친구 요청을 보냈어요.`);
    } catch (cause) { if (mounted.current) { setError(cause instanceof Error ? cause.message : '친구 요청에 실패했어요.'); void social.refresh(); } }
    finally { sendLock.current = false; if (mounted.current) setSending(false); }
  }

  return <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={s.overlay}>
    <Pressable accessibilityLabel="친구 추가 닫기" accessibilityRole="button" onPress={onClose} style={StyleSheet.absoluteFill} />
    <View style={[s.safeArea, { paddingTop: insets.top + 16, paddingBottom: insets.bottom + 16 }]} pointerEvents="box-none">
      <View style={s.modal} accessibilityViewIsModal>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.content} showsVerticalScrollIndicator={false}>
          <View style={s.header}>
            <View style={s.titleRow}>
              <AppText weight="bold" style={s.title}>{step === 'methods' ? '친구 추가' : 'mimo 친구 추가'}</AppText>
              <Touch accessibilityLabel="친구 추가 닫기" onPress={onClose} style={s.close}><AppText style={s.closeText}>×</AppText></Touch>
            </View>
            <AppText style={s.subtitle}>{step === 'methods' ? '취향을 나눌 친구를 만나보세요.' : '친구의 mimo ID로 검색해 보세요.'}</AppText>
          </View>
          {step === 'methods' ? <>
            <View style={s.methodBody}>
              <View style={s.method}>
                <Touch onPress={() => { setStep('mimo'); setError(''); setNotice(''); }} style={s.primary} accessibilityLabel="mimo 친구 추가"><AppText weight="semibold" style={s.primaryText}>mimo 친구 추가</AppText></Touch>
                <AppText style={s.help}>mimo ID로 친구를 찾아보세요.</AppText>
              </View>
              <View style={s.method}>
                <Touch accessibilityLabel="카카오톡 친구 추가, 준비 중" style={s.kakao} onPress={() => setNotice('카카오톡 친구 추가는 준비 중이에요.')}><AppText weight="semibold" style={s.buttonText}>카카오톡 친구 추가</AppText></Touch>
                <AppText style={s.help}>초대 링크를 보내 함께 시작해요.</AppText>
              </View>
              <View style={s.idCard}>
                <View style={{ flex: 1, gap: 4 }}><AppText style={s.idLabel}>내 mimo ID</AppText><AppText selectable weight="semibold" style={s.myId}>{session?.username || '아이디를 확인할 수 없어요'}</AppText></View>
                <Touch accessibilityLabel="내 아이디 복사" disabled={!session?.username} onPress={() => void copyId()} style={s.copy}><AppText weight="semibold">{copied ? '복사됨' : '복사'}</AppText></Touch>
              </View>
            </View>
            <AppText style={s.footer}>친구와 마음에 드는 장소와 링크를 나눠보세요.</AppText>
          </> : <>
            <View style={{ gap: 8 }}>
              <AppText weight="semibold" style={s.label}>mimo ID</AppText>
              <TextInput accessibilityLabel="친구의 mimo ID 입력" placeholder="친구의 mimo ID 입력" placeholderTextColor={colors.muted} value={query} onChangeText={changeQuery} autoCapitalize="none" autoCorrect={false} maxLength={32} style={s.input} editable={!sending} returnKeyType="search" onSubmitEditing={() => Keyboard.dismiss()} />
              <AppText style={s.hint}>친구에게 ID를 물어보세요.</AppText>
              {!!term && !validTerm && <AppText style={s.hint}>영문, 숫자, 밑줄(_)로 아이디를 입력해주세요.</AppText>}
              {searching && <View style={s.loading}><ActivityIndicator size="small" color={colors.text} /><AppText style={s.hint}>친구를 찾고 있어요.</AppText></View>}
              {!searching && validTerm && !error && results.length === 0 && <AppText style={s.empty}>일치하는 아이디가 없어요.</AppText>}
              {results.length > 0 && <View style={s.results}>
                <AppText style={s.hint}>검색 결과 · {results.length}명</AppText>
                {results.map(user => <Touch key={user.id} accessibilityLabel={`${user.nickname || user.username}, ${user.username}`} accessibilityState={{ selected: selected?.id === user.id, disabled: sending }} disabled={sending} onPress={() => { setSelected(user); setNotice(''); Keyboard.dismiss(); }} style={[s.result, selected?.id === user.id && s.resultSelected]}>
                  <View style={s.avatar}><AppText weight="semibold">{(user.nickname || user.username).slice(0, 1)}</AppText></View>
                  <View style={{ flex: 1 }}><AppText weight="semibold" numberOfLines={1}>{user.nickname || user.username}</AppText><AppText style={s.hint} numberOfLines={1}>{user.username}</AppText></View>
                  <AppText style={s.hint}>{user.request_status === 'friend' ? '이미 친구' : user.request_status === 'sent' ? '요청 보냄' : user.request_status === 'received' ? '받은 요청' : selected?.id === user.id ? '선택됨' : '선택'}</AppText>
                </Touch>)}
              </View>}
            </View>
            <View style={{ gap: 12 }}>
              <Touch accessibilityLabel={selected ? '친구 요청 보내기' : '친구 찾기'} disabled={!selected || selected.request_status !== 'none' || sending} onPress={() => void sendRequest()} style={[s.primary, (!selected || selected.request_status !== 'none') && s.disabled]}>
                <AppText weight="semibold" style={s.primaryText}>{sending ? '요청 보내는 중…' : selected?.request_status === 'friend' ? '이미 친구예요' : selected?.request_status === 'sent' ? '친구 요청 보냄' : selected?.request_status === 'received' ? '이미 받은 친구 요청이에요' : selected ? '친구 요청 보내기' : '친구 찾기'}</AppText>
              </Touch>
              <AppText style={s.footer}>ID를 검색한 후 친구 요청을 보낼 수 있어요.</AppText>
              {selected?.request_status === 'received' && <Touch accessibilityLabel="받은 친구 요청 확인" onPress={() => router.replace('/notifications')}><AppText weight="semibold">알림에서 요청 확인하기</AppText></Touch>}
              <Touch accessibilityLabel="친구 추가 방법 선택으로 돌아가기" onPress={() => { setStep('methods'); setError(''); setNotice(''); }}><AppText style={s.hint}>다른 방법으로 추가하기</AppText></Touch>
            </View>
          </>}
          {!!error && <View style={{ gap: 4 }}><AppText accessibilityRole="alert" style={s.error}>{error}</AppText>{step === 'mimo' && !selected && <Touch onPress={() => { setError(''); setRetry(value => value + 1); }}><AppText>다시 검색</AppText></Touch>}</View>}
          {!!notice && <AppText accessibilityLiveRegion="polite" style={s.message}>{notice}</AppText>}
        </ScrollView>
      </View>
    </View>
  </KeyboardAvoidingView>;
}

const s = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.44)' },
  safeArea: { flex: 1, justifyContent: 'center', paddingHorizontal: 24 },
  modal: { width: '100%', maxWidth: 420, maxHeight: '100%', alignSelf: 'center', borderRadius: 28, backgroundColor: colors.surface, overflow: 'hidden' },
  content: { padding: 24, gap: 24 }, header: { gap: 8 }, titleRow: { flexDirection: 'row', alignItems: 'center' },
  title: { flex: 1, fontSize: 22, lineHeight: 32 },
  close: { width: 44, height: 44, marginRight: -6, marginVertical: -6 }, closeText: { fontSize: 26, lineHeight: 32, color: colors.muted },
  subtitle: { color: colors.muted, fontSize: 14, lineHeight: 20 }, methodBody: { gap: 20 }, method: { gap: 8 },
  primary: { minHeight: 54, borderRadius: 20, backgroundColor: colors.text, paddingHorizontal: 16 },
  primaryText: { color: colors.surface, fontSize: 16, lineHeight: 22 }, buttonText: { fontSize: 16, lineHeight: 22 },
  kakao: { minHeight: 54, borderRadius: 20, backgroundColor: '#FFEB00', paddingHorizontal: 16 },
  help: { color: colors.muted, fontSize: 13, lineHeight: 19, textAlign: 'center' },
  idCard: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16, backgroundColor: colors.background, borderRadius: 16 },
  idLabel: { color: colors.muted, fontSize: 12, lineHeight: 17 }, myId: { fontSize: 16, lineHeight: 23 },
  copy: { minHeight: 36, minWidth: 66, borderRadius: 12, backgroundColor: colors.surface, paddingHorizontal: 12 },
  footer: { fontSize: 12, lineHeight: 17, color: colors.muted, textAlign: 'center' }, label: { fontSize: 13, lineHeight: 19 },
  input: { borderWidth: 1, borderColor: colors.line, backgroundColor: colors.background, paddingHorizontal: 16, minHeight: 54, borderRadius: 16, fontSize: 16, color: colors.text, fontFamily: fonts.regular },
  hint: { color: colors.muted, fontSize: 12, lineHeight: 17 }, loading: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 10 },
  empty: { paddingVertical: 16, color: colors.muted, textAlign: 'center' }, results: { gap: 6, marginTop: 8 },
  result: { flexDirection: 'row', justifyContent: 'flex-start', gap: 10, padding: 10, borderRadius: 16, borderWidth: 1, borderColor: colors.line },
  resultSelected: { borderColor: colors.text, backgroundColor: colors.background },
  avatar: { width: 36, height: 36, borderRadius: 18, backgroundColor: colors.background, alignItems: 'center', justifyContent: 'center' },
  disabled: { opacity: 0.45 }, error: { color: colors.error, fontSize: 13 }, message: { color: colors.text, textAlign: 'center', fontSize: 13 },
});
