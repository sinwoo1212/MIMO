import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../src/auth/AuthProvider';
import { chatService, useChats } from '../src/chat/ChatProvider';
import type { SharedMemoryRow } from '../src/chat/types';
import { openExternalLink } from '../src/components/openExternalLink';
import { AppText, EmptyState, Loading, Touch } from '../src/components/ui';
import { useApp } from '../src/data/AppProvider';
import { memoryFromShare } from '../src/data/memorySearch';
import { storageForKey } from '../src/data/storage';
import { copyText } from '../src/friends/clipboard';
import { Avatar } from '../src/friends/components';
import { useMemoryFlow, type MemorySelection } from '../src/memory/MemoryFlowProvider';
import { ActionButton, MemoryPhoto, MemoryScreen, scheduleColors } from '../src/memory/components';
import { colors, fonts } from '../src/theme';

type Entry = { comments: string[]; visit?: string };
const emptyEntry: Entry = { comments: [] };
const savedDate = new Intl.DateTimeFormat('ko-KR', { year: 'numeric', month: 'long', day: 'numeric' });

export default function MemoryScreenRoute() {
  const { sharedMemoryId } = useLocalSearchParams<{ sharedMemoryId?: string }>();
  const { selection } = useMemoryFlow();
  const { session } = useAuth();
  if (session && sharedMemoryId !== undefined) {
    if (typeof sharedMemoryId !== 'string' || !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(sharedMemoryId)) {
      return <MemoryScreen title="기억 상세"><EmptyState title="기억을 열 수 없어요." /></MemoryScreen>;
    }
    return <SharedMemoryDetail key={`${session.userId}:${sharedMemoryId}`} id={sharedMemoryId} userId={session.userId} />;
  }
  if (!selection || !session) return <MemoryScreen title="기억 상세"><EmptyState title="검색에서 기억을 다시 선택해주세요." /></MemoryScreen>;
  const key = 'mimo-memory-' + JSON.stringify([session.userId, selection.roomId ?? 'saved', selection.memory.id]);
  return <MemoryDetail key={key} storageKey={key} selection={selection} />;
}

function SharedMemoryDetail({ id, userId }: { id: string; userId: string }) {
  const { chats } = useChats();
  const [row, setRow] = useState<SharedMemoryRow | null>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const request = new AbortController();
    void chatService.sharedMemory(id, request.signal)
      .then(result => { if (!request.signal.aborted) setRow(result); })
      .catch(() => { if (!request.signal.aborted) setFailed(true); });
    return () => request.abort();
  }, [id, attempt]);

  if (row === undefined) return <MemoryScreen title="기억 상세">
    {failed ? <EmptyState title="기억을 불러오지 못했어요.">
      <ActionButton title="다시 시도" secondary onPress={() => { setFailed(false); setAttempt(value => value + 1); }} />
    </EmptyState> : <Loading />}
  </MemoryScreen>;

  const memory = row && memoryFromShare(row, userId);
  if (!row || !memory) return <MemoryScreen title="기억 상세"><EmptyState title="기억을 열 수 없어요." /></MemoryScreen>;
  const peer = chats.find(chat => chat.id === row.room_id)?.peer;
  // Preserve local comments and visit notes for details opened before the backfill.
  const storageKey = 'mimo-memory-' + JSON.stringify([userId, row.room_id, `${row.first_message_seq}:0`]);
  return <MemoryDetail storageKey={storageKey} selection={{ memory, peer, roomId: row.room_id }} />;
}

function MemoryDetail({ selection, storageKey }: { selection: MemorySelection; storageKey: string }) {
  const { memory, peer } = selection;
  const { data } = useApp();
  const { begin, select } = useMemoryFlow();
  const insets = useSafeAreaInsets();
  const [entry, setEntry] = useState<Entry>();
  const [editor, setEditor] = useState<'comment' | 'visit'>();
  const [draft, setDraft] = useState('');
  const [menu, setMenu] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const saving = useRef(false);
  const author = memory.direction === 'received' ? peer?.name ?? '친구' : '나';
  const activity = memory.direction === 'received' ? author + '님에게 받았어요'
    : memory.direction === 'sent' && peer ? peer.name + '님에게 공유했어요' : '기억을 저장했어요';

  useEffect(() => {
    let active = true;
    void storageForKey(storageKey).read().then(raw => {
      const value: Entry = raw ? JSON.parse(raw) : emptyEntry;
      if (!Array.isArray(value.comments) || value.comments.some(item => typeof item !== 'string') ||
        (value.visit !== undefined && typeof value.visit !== 'string')) throw new Error();
      if (active) { setEntry(value); setError(''); }
    }).catch(() => { if (active) setError('기억 기록을 불러오지 못했어요. 다시 시도해주세요.'); });
    return () => { active = false; };
  }, [storageKey, loadAttempt]);

  function openEditor(kind: 'comment' | 'visit') {
    if (!entry) return;
    setError(''); setDraft(kind === 'visit' ? entry.visit ?? '' : ''); setEditor(kind);
  }

  async function saveEntry() {
    if (!entry || !editor || saving.current || (editor === 'comment' && !draft.trim())) return;
    const next = editor === 'comment' ? { ...entry, comments: [...entry.comments, draft.trim()] } : { ...entry, visit: draft.trim() };
    saving.current = true; setBusy(true); setError('');
    try {
      await storageForKey(storageKey).write(JSON.stringify(next));
      setEntry(next); setEditor(undefined);
      setStatus(editor === 'comment' ? '댓글을 남겼어요.' : '추억을 남겼어요.');
    } catch { setError('기록을 저장하지 못했어요. 다시 시도해주세요.'); }
    finally { saving.current = false; setBusy(false); }
  }

  const openOriginal = () => openExternalLink(memory.url, data.settings.confirmExternalLinks);
  const editorTitle = editor === 'visit' ? '추억 남기기' : '댓글 남기기';
  return <MemoryScreen title="기억 상세" action={<Touch accessibilityLabel="기억 더보기" onPress={() => setMenu(true)}>
    <AppText style={s.more}>···</AppText>
  </Touch>}>
    <ScrollView contentContainerStyle={s.content} showsVerticalScrollIndicator={false}>
      <MemoryPhoto url={memory.thumbnailUrl} style={s.hero} />
      <View style={s.titleGroup}>
        <View style={s.sourceRow}>
          <AppText style={[s.small, { flex: 1 }]} numberOfLines={1}>{memory.source}</AppText>
          <AppText style={s.badge}>{memory.direction ? '공유함' : '저장함'}</AppText>
        </View>
        <AppText accessibilityRole="header" weight="bold" style={s.title}>{memory.title}</AppText>
      </View>
      <View style={s.profileRow}>
        <View style={s.profile}>
          {memory.direction === 'received' && peer ? <Avatar profile={peer} /> : <View style={s.self}>
            <AppText weight="semibold" style={{ fontSize: 18 }}>{Array.from(data.profile.displayName)[0] || '나'}</AppText>
          </View>}
          <AppText style={s.small} numberOfLines={1}>{author}</AppText>
        </View>
        <View style={s.record}>
          <AppText weight="semibold">{activity}</AppText>
          <AppText style={s.small}>{savedDate.format(new Date(memory.createdAt))}</AppText>
        </View>
      </View>
      <View style={[s.panel, s.appointment]}>
        <AppText weight="bold" style={s.panelTitle}>우리의 다음 약속</AppText>
        <AppText style={s.small}>{peer ? peer.name + '님과 가능한 시간을 맞춰 약속을 정해보세요.' : '친구와 가능한 시간을 맞춰 약속을 정해보세요.'}</AppText>
        <ActionButton title="날짜 정하기" calendarIcon onPress={() => { begin(selection); router.push('/schedule/date'); }} />
        <ActionButton title={entry?.visit === undefined ? '다녀왔어요 · 추억 남기기' : '다녀왔어요 · 추억 수정하기'}
          secondary disabled={!entry} onPress={() => openEditor('visit')} style={s.visitAction} />
        {!!entry?.visit && <AppText style={s.small}>{entry.visit}</AppText>}
      </View>
      <View style={s.panel}>
        <AppText weight="bold" style={s.panelTitle}>우리의 메모</AppText>
        {!!memory.note && <AppText style={s.small}>{author}  “{memory.note}”</AppText>}
        {entry?.comments.length ? entry.comments.map((comment, index) => <AppText style={s.small} key={index}>나  “{comment}”</AppText>)
          : entry && <AppText style={s.small}>아직 댓글이 없어요. 첫 이야기를 남겨보세요.</AppText>}
        <Touch onPress={() => openEditor('comment')} disabled={!entry} accessibilityLabel="댓글 남기기" hitSlop={12} style={s.comment}>
          <AppText weight="medium" style={s.commentLabel}>＋  댓글 남기기</AppText>
        </Touch>
        {!editor && !!error && <><AppText accessibilityRole="alert" style={s.error}>{error}</AppText>
          {!entry && <ActionButton title="다시 불러오기" secondary onPress={() => setLoadAttempt(value => value + 1)} />}</>}
      </View>
      {!!status && <AppText accessibilityLiveRegion="polite" style={s.small}>{status}</AppText>}
      <View style={s.actions}>
        <ActionButton title="원본 콘텐츠 열기 ↗" onPress={openOriginal} />
        <ActionButton title="친구에게 다시 공유하기" secondary
          onPress={() => { select(selection); router.push({ pathname: '/save', params: { memoryShare: '1' } }); }} />
      </View>
    </ScrollView>
    <Modal visible={menu || !!editor} transparent animationType="fade"
      onRequestClose={() => { if (!busy) { setMenu(false); setEditor(undefined); setError(''); } }}>
      <KeyboardAvoidingView style={s.overlay} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Pressable accessible={false} style={StyleSheet.absoluteFill} disabled={busy} onPress={() => { setMenu(false); setEditor(undefined); setError(''); }} />
        <View accessibilityViewIsModal style={[s.sheet, { paddingBottom: Math.max(24, insets.bottom) }]}>
          {menu ? <>
            <AppText weight="bold" style={s.panelTitle}>기억 더보기</AppText>
            <ActionButton secondary title="링크 복사" onPress={() => {
              setMenu(false);
              void copyText(memory.url).then(() => setStatus('링크를 복사했어요.')).catch(() => setStatus('링크를 복사하지 못했어요.'));
            }} />
            <ActionButton secondary title="닫기" onPress={() => setMenu(false)} />
          </> : <>
            <AppText weight="bold" style={s.panelTitle}>{editorTitle}</AppText>
            <TextInput accessibilityLabel={editorTitle} multiline maxLength={500} value={draft} onChangeText={setDraft}
              editable={!busy} placeholder={editor === 'visit' ? '오늘의 추억을 남겨보세요' : '댓글을 입력해주세요'} placeholderTextColor={colors.muted} style={s.input} />
            {!!error && <AppText accessibilityRole="alert" style={s.error}>{error}</AppText>}
            <ActionButton title={busy ? '저장 중…' : '저장하기'} disabled={busy || (editor === 'comment' && !draft.trim())} onPress={() => { void saveEntry(); }} />
            <ActionButton title="취소" secondary disabled={busy} onPress={() => { setEditor(undefined); setError(''); }} />
          </>}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  </MemoryScreen>;
}

const s = StyleSheet.create({
  content: { paddingHorizontal: 24, paddingTop: 12, paddingBottom: 24, gap: 20 },
  hero: { aspectRatio: 345 / 195, borderRadius: 24 },
  more: { fontSize: 24, letterSpacing: 1, color: scheduleColors.caption },
  titleGroup: { gap: 8 },
  sourceRow: { minHeight: 23, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  badge: { fontSize: 11, lineHeight: 17, color: scheduleColors.caption, paddingHorizontal: 8 },
  title: { fontSize: 25, lineHeight: 35 },
  profileRow: { minHeight: 75, flexDirection: 'row', alignItems: 'center', gap: 10 },
  profile: { width: 52, alignItems: 'center', gap: 4 },
  self: { width: 52, height: 52, borderRadius: 26, backgroundColor: scheduleColors.disabled, justifyContent: 'center', alignItems: 'center' },
  record: { flex: 1, gap: 2 },
  small: { fontSize: 12, lineHeight: 18, color: scheduleColors.caption },
  panel: { borderRadius: 24, backgroundColor: colors.surface, padding: 16, gap: 10 },
  appointment: { gap: 12 },
  panelTitle: { fontSize: 16, lineHeight: 22 },
  visitAction: { minHeight: 48, paddingVertical: 8 },
  comment: { minHeight: 18, alignSelf: 'flex-start', alignItems: 'flex-start' },
  commentLabel: { fontSize: 13, lineHeight: 18 },
  actions: { gap: 10, paddingTop: 12 },
  overlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.36)' },
  sheet: { backgroundColor: colors.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 24, gap: 10 },
  input: { minHeight: 100, borderRadius: 16, backgroundColor: scheduleColors.background, padding: 14, color: colors.text, fontFamily: fonts.regular, textAlignVertical: 'top' },
  error: { color: colors.error, fontSize: 13 },
});
