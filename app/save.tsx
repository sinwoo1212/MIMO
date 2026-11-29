import { useEffect, useRef, useState } from 'react';
import { router, useLocalSearchParams, useNavigation } from 'expo-router';
import { fetch } from 'expo/fetch';
import { Image } from 'expo-image';
import { BackHandler, Keyboard, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, TextInput, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { chatService, useChats } from '../src/chat/ChatProvider';
import { newClientId } from '../src/chat/model';
import { AppText, Touch } from '../src/components/ui';
import { useApp } from '../src/data/AppProvider';
import { shareToKakao } from '../src/data/kakaoShare';
import { isNaverPreviewPage, linkSource, type LinkMetadata } from '../src/data/linkMetadata';
import { loadLinkPreview } from '../src/data/linkPreview';
import { createLinkSender, recipientLabel, shareBody } from '../src/data/linkShare';
import { shareTags, type ShareTag } from '../src/data/linkTags';
import { normalizeUrl } from '../src/data/model';
import { overlayShare } from '../src/data/overlayShare';
import { readText } from '../src/friends/clipboard';
import { Avatar } from '../src/friends/components';
import { useFriends } from '../src/friends/FriendProvider';
import { useMemoryFlow } from '../src/memory/MemoryFlowProvider';
import { colors, fonts } from '../src/theme';

const linkIcon = require('../assets/figma/save-link.svg');
const selectedIcon = require('../assets/figma/share-selected.svg');
type Preview = { url: string; source: string; metadata?: LinkMetadata };
type Step = 'link' | 'friends' | 'compose';
type Operation = 'preview' | 'save' | 'share';

async function fetchPreview(url: string) {
  if (isNaverPreviewPage(url) && overlayShare?.naverLinkPreview) {
    try {
      const metadata = await overlayShare.naverLinkPreview(url);
      if (metadata?.title) return metadata;
    } catch { /* An older native receiver can still use the HTML preview. */ }
  }
  return loadLinkPreview(url, fetch);
}

export default function SaveScreen() {
  const { shareRequest, sharedUrl, shareError, memoryShare, intent } = useLocalSearchParams();
  const { selection } = useMemoryFlow();
  const memory = memoryShare === '1' ? selection?.memory : undefined;
  let initialUrl: string | undefined;
  const receivedUrl = memory?.url ?? sharedUrl;
  if (typeof receivedUrl === 'string' && receivedUrl.length <= 8192) {
    try { initialUrl = normalizeUrl(receivedUrl); } catch { /* Show manual input for invalid links. */ }
  }
  const initialError = shareError === 'no-link' ? '공유된 내용에서 웹 링크를 찾을 수 없어요.'
    : shareError === 'no-copied-link' ? '복사한 웹 링크가 없어요. 링크를 다시 복사해 주세요.' : '';
  return <SaveDraft key={memory?.id ?? (typeof shareRequest === 'string' ? shareRequest : 'manual')}
    initialUrl={initialUrl} initialError={initialError} initialTitle={memory?.title} initialThumbnail={memory?.thumbnailUrl}
    shareIntent={intent === 'share'} />;
}

function SaveDraft({ initialUrl, initialError, initialTitle, initialThumbnail, shareIntent }:
  { initialUrl?: string; initialError: string; initialTitle?: string; initialThumbnail?: string; shareIntent: boolean }) {
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const navigation = useNavigation();
  const app = useApp();
  const social = useFriends();
  const chat = useChats();
  const [step, setStep] = useState<Step>(initialUrl ? 'friends' : 'link');
  const [url, setUrl] = useState(initialUrl ?? '');
  const [title, setTitle] = useState(initialTitle?.slice(0, 120) ?? '');
  const [note, setNote] = useState('');
  const [tag, setTag] = useState<ShareTag>();
  const [preview, setPreview] = useState<Preview | undefined>(() => initialUrl
    ? { url: initialUrl, source: linkSource(new URL(initialUrl)), metadata: initialThumbnail ? { thumbnailUrl: initialThumbnail } : undefined }
    : undefined);
  const [selectedId, setSelectedId] = useState<string>();
  const [operation, setOperation] = useState<Operation>();
  const [status, setStatus] = useState('');
  const [error, setError] = useState(initialError);
  const locked = useRef(false);
  const previewTask = useRef<{ url: string; result: Promise<LinkMetadata | undefined> }>(undefined);
  const latest = useRef({ app, chat });
  latest.current = { app, chat };
  const sender = useRef<ReturnType<typeof createLinkSender> | null>(null);
  if (!sender.current) sender.current = createLinkSender({
    async roomFor(friendId) {
      return (latest.current.chat.chats.find(room => room.peer.id === friendId)
        ?? (await chatService.list()).find(room => room.peer.id === friendId))?.id;
    },
    save: draft => latest.current.app.saveSharedLink(draft),
    send: (roomId, body, clientId, link) => chatService.sendLink(roomId, body, clientId, link),
    newId: newClientId,
  });
  const busy = operation !== undefined;
  const selectedFriend = app.friends.find(friend => friend.id === selectedId);

  useEffect(() => {
    if (!initialUrl || initialThumbnail) return;
    let active = true;
    const result = fetchPreview(initialUrl);
    previewTask.current = { url: initialUrl, result };
    void result.then(metadata => {
      if (active) setPreview(current => current?.url === initialUrl ? { ...current, metadata } : current);
    });
    return () => { active = false; };
  }, [initialUrl, initialThumbnail]);
  useEffect(() => {
    const stop = navigation.addListener('beforeRemove', event => { if (locked.current) event.preventDefault(); });
    const back = BackHandler.addEventListener('hardwareBackPress', () => locked.current);
    return () => { stop(); back.remove(); };
  }, [navigation]);

  function close() {
    if (locked.current) return;
    Keyboard.dismiss();
    if (router.canGoBack()) router.back(); else router.replace('/home');
  }
  async function run(next: Operation, work: () => Promise<void>) {
    if (locked.current) return;
    locked.current = true;
    setOperation(next); setStatus(''); setError('');
    try { await work(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : '잠시 후 다시 시도해 주세요.'); }
    finally { locked.current = false; setOperation(undefined); }
  }
  function importLink(paste = false) {
    void run('preview', async () => {
      let input = url;
      if (paste) {
        try { input = await readText(); }
        catch { throw new Error('붙여넣기 권한을 확인하거나 링크를 직접 입력해 주세요.'); }
        if (!input.trim()) throw new Error('복사한 링크가 없어요.');
      }
      const address = normalizeUrl(input);
      Keyboard.dismiss(); setUrl(address);
      setPreview({ url: address, source: linkSource(new URL(address)), metadata: await fetchPreview(address) });
    });
  }
  function metadataFor(item: Preview) {
    const pending = previewTask.current;
    return item.metadata ?? (pending?.url === item.url ? pending.result : undefined);
  }
  function send() {
    if (!selectedFriend || !preview || !tag) return;
    void run('save', async () => {
      const roomId = await sender.current!.send({ friendId: selectedFriend.id, url: preview.url, title, note, tag, metadata: await metadataFor(preview) });
      Keyboard.dismiss(); void chat.refresh();
      locked.current = false;
      router.replace({ pathname: '/chat/[id]', params: { id: roomId } });
    });
  }
  function saveOnly() {
    if (!preview) return;
    void run('save', async () => {
      await app.saveLink(preview.url, title, await metadataFor(preview), note);
      locked.current = false; close();
    });
  }
  function shareWithKakao() {
    void run('share', async () => {
      Keyboard.dismiss();
      const result = await shareToKakao(shareBody(url, note));
      if (result === 'opened') setStatus('카카오톡에서 받을 사람이나 채팅방을 선택해 주세요.');
      if (result === 'copied') setStatus('링크를 복사했어요. 카카오톡 대화에 붙여넣을 수 있어요.');
    });
  }
  function changeStep(next: Step) { if (!locked.current) { Keyboard.dismiss(); setError(''); setStatus(''); setStep(next); } }
  const label = recipientLabel(selectedFriend?.name);

  return <KeyboardAvoidingView style={s.overlay} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
    <Pressable accessibilityLabel="공유 모달 닫기" accessibilityRole="button" style={s.backdrop} onPress={close} disabled={busy} />
    <View accessibilityViewIsModal style={[s.sheet, { maxHeight: height - insets.top - 12, paddingBottom: Math.max(30, insets.bottom + 12), paddingTop: step === 'compose' ? 24 : 20, gap: step === 'compose' ? 24 : 20 }]}>
      <View style={s.header}>
        <AppText accessibilityRole="header" weight="bold" style={s.title}>{step === 'link' && !shareIntent ? '링크 저장' : '친구에게 보내기'}</AppText>
        <Touch accessibilityLabel="닫기" disabled={busy} onPress={close} style={s.close}><AppText style={s.closeText}>✕</AppText></Touch>
      </View>
      <ScrollView style={s.scroll} contentContainerStyle={[s.content, { gap: step === 'compose' ? 24 : 20 }]} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
        {step === 'link' && <>
          <View style={s.urlField}>
            <TextInput accessibilityLabel="링크 주소" placeholder="링크를 붙여넣어 주세요" placeholderTextColor={colors.muted} value={url}
              onChangeText={value => { setUrl(value); setPreview(undefined); setError(''); }} autoCapitalize="none" autoCorrect={false} keyboardType="url" returnKeyType="go"
              onSubmitEditing={() => importLink()} editable={!busy} style={s.urlInput} />
            <Touch accessibilityLabel="붙여넣기" disabled={busy} onPress={() => importLink(true)}><AppText weight="semibold">붙여넣기</AppText></Touch>
          </View>
          {preview ? <View style={s.previewCard}>
            <Image source={preview.metadata?.thumbnailUrl ? { uri: preview.metadata.thumbnailUrl } : linkIcon} style={s.thumbnail} contentFit="contain" accessible={false} />
            <View style={s.previewText}>
              <AppText style={s.caption}>{preview.source}</AppText>
              <TextInput accessibilityLabel="링크 제목" value={title} onChangeText={setTitle} placeholder={preview.metadata?.title || preview.source} placeholderTextColor={colors.text} maxLength={120} editable={!busy} style={s.linkTitle} />
              <AppText numberOfLines={1} style={s.caption}>{preview.url}</AppText>
            </View>
          </View> : <Primary label={operation === 'preview' ? '가져오는 중…' : '미리보기'} disabled={busy || !url.trim()} onPress={() => importLink()} />}
          {preview && <>
            <Primary label="친구에게 보내기" disabled={busy} onPress={() => changeStep('friends')} />
            <Touch disabled={busy} onPress={saveOnly}><AppText weight="semibold">{operation === 'save' ? '저장 중…' : '나에게 링크 저장'}</AppText></Touch>
          </>}
        </>}
        {step === 'friends' && <>
          <View style={s.friendList}>
            {app.friends.map(friend => <Touch key={friend.id} accessibilityLabel={friend.name} accessibilityState={{ selected: friend.id === selectedId, disabled: busy }}
              disabled={busy} onPress={() => setSelectedId(friend.id)} style={s.friendRow}>
              <Avatar profile={friend} size={48} />
              <View style={s.friendInfo}><AppText weight="semibold" style={s.friendName}>{friend.name}</AppText><AppText style={s.caption}>MIMO 친구</AppText></View>
              {friend.id === selectedId && <Image source={selectedIcon} style={s.check} accessible={false} />}
            </Touch>)}
            {!social.ready && <AppText style={s.caption}>친구를 불러오는 중이에요.</AppText>}
            {social.error && <Touch disabled={busy || social.refreshing} onPress={() => { void social.refresh(); }}><AppText style={s.error}>친구 목록 다시 불러오기</AppText></Touch>}
            {social.ready && !social.error && !app.friends.length && <View style={s.empty}>
              <AppText>링크를 보낼 친구를 추가해 주세요.</AppText>
              <Touch onPress={() => router.push('/invite')}><AppText weight="semibold">친구 추가</AppText></Touch>
            </View>}
          </View>
          <Primary label={label} disabled={busy || !selectedFriend || !preview} onPress={() => changeStep('compose')} />
          <Touch accessibilityHint="받을 사람은 카카오톡에서 선택해요." disabled={busy || !url.trim()} onPress={shareWithKakao} style={s.secondary}><AppText weight="semibold" style={s.buttonLabel}>카카오톡 친구에게 공유</AppText></Touch>
        </>}
        {step === 'compose' && <>
          <Touch accessibilityLabel="친구 다시 선택" accessibilityHint="이전 단계로 돌아가요." disabled={busy} onPress={() => changeStep('friends')} style={s.recipient}>
            {selectedFriend ? <>
              <View style={s.recipientAvatar}><Avatar profile={selectedFriend} size={52} /><AppText weight="medium" numberOfLines={1} style={s.avatarName}>{selectedFriend.name}</AppText></View>
              <View style={s.recipientInfo}><AppText weight="semibold" style={s.friendName}>{selectedFriend.name}에게 보내요</AppText><AppText style={s.detailCaption}>선택한 콘텐츠와 함께 전달돼요.</AppText></View>
            </> : <AppText>친구를 다시 선택해 주세요.</AppText>}
          </Touch>
          <View style={s.section}>
            <AppText weight="semibold" style={s.sectionTitle}>태그</AppText>
            <View accessibilityRole="radiogroup" style={s.tags}>
              {shareTags.map(value => <Touch key={value} accessibilityRole="radio" accessibilityLabel={value} accessibilityState={{ checked: tag === value, disabled: busy }}
                disabled={busy} onPress={() => setTag(value)} style={[s.tag, tag === value && s.selectedTag]}>
                <AppText weight="medium" style={[s.tagText, tag === value && s.selectedTagText]}>{value}</AppText>
              </Touch>)}
            </View>
            <AppText style={s.detailCaption}>보내고 싶은 마음을 골라주세요.</AppText>
          </View>
          <View style={s.section}>
            <View style={s.memoHeading}><AppText weight="semibold" style={s.sectionTitle}>한 줄 메모</AppText><AppText style={s.detailCaption}>선택</AppText></View>
            <View style={s.memoBox}>
              <TextInput accessibilityLabel="한 줄 메모" placeholder="함께 보내고 싶은 말을 적어보세요." placeholderTextColor="#696E79" value={note}
                onChangeText={setNote} maxLength={100} editable={!busy} multiline textAlignVertical="top" style={s.memo} />
              <AppText style={[s.detailCaption, s.counter]}>{note.length} / 100</AppText>
            </View>
          </View>
          <Primary label={operation === 'save' ? '보내는 중…' : label} disabled={busy || !tag || !selectedFriend || !preview} onPress={send} />
        </>}
        {!!error && <AppText accessibilityRole="alert" accessibilityLiveRegion="polite" style={s.error}>{error}</AppText>}
        {!!status && <AppText accessibilityLiveRegion="polite" style={s.detailCaption}>{status}</AppText>}
      </ScrollView>
    </View>
  </KeyboardAvoidingView>;
}

function Primary({ label, disabled, onPress }: { label: string; disabled: boolean; onPress(): void }) {
  return <Touch accessibilityLabel={label} accessibilityState={{ disabled }} disabled={disabled} onPress={onPress} style={[s.primary, disabled && s.disabled]}>
    <AppText weight="semibold" numberOfLines={1} style={[s.buttonLabel, s.primaryText]}>{label}</AppText>
  </Touch>;
}

const s = StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, backgroundColor: 'rgba(0,0,0,0.28)' },
  sheet: { width: '100%', maxWidth: 480, flexShrink: 1, alignSelf: 'center', backgroundColor: colors.surface, borderTopLeftRadius: 30, borderTopRightRadius: 30, paddingHorizontal: 24, gap: 24 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, height: 32 },
  title: { flex: 1, fontSize: 22, lineHeight: 31 },
  close: { marginRight: -10, marginVertical: -6 },
  closeText: { fontSize: 22, lineHeight: 32, color: '#696E79' },
  scroll: { flexGrow: 0, flexShrink: 1 },
  content: { gap: 24 },
  friendList: { gap: 20 },
  friendRow: { flexDirection: 'row', justifyContent: 'flex-start', gap: 12, paddingVertical: 8, minHeight: 64 },
  friendInfo: { flex: 1, gap: 4 },
  friendName: { fontSize: 16, lineHeight: 23 },
  caption: { fontSize: 12, lineHeight: 17, color: colors.muted },
  detailCaption: { fontSize: 12, lineHeight: 17, color: '#696E79' },
  check: { width: 24, height: 24 },
  recipient: { flexDirection: 'row', justifyContent: 'flex-start', gap: 16, paddingHorizontal: 16, paddingVertical: 12, borderRadius: 18, backgroundColor: '#F7F8FA' },
  recipientAvatar: { width: 58, alignItems: 'center', gap: 6 },
  avatarName: { fontSize: 12, lineHeight: 17, maxWidth: 58 },
  recipientInfo: { flex: 1, gap: 4 },
  section: { gap: 12 },
  sectionTitle: { fontSize: 16, lineHeight: 23 },
  tags: { flexDirection: 'row', gap: 8 },
  tag: { flex: 1, minWidth: 0, minHeight: 38, paddingVertical: 10, borderRadius: 99, backgroundColor: colors.surface },
  selectedTag: { backgroundColor: colors.text },
  tagText: { fontSize: 13, lineHeight: 18, color: '#73777E' },
  selectedTagText: { color: colors.surface },
  memoHeading: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  memoBox: { borderWidth: 1, borderColor: '#E3E5E9', borderRadius: 16, backgroundColor: '#F7F8FA', paddingHorizontal: 16, paddingTop: 16, paddingBottom: 12, gap: 12 },
  memo: { minHeight: 44, padding: 0, fontSize: 14, lineHeight: 20, fontFamily: fonts.regular, color: colors.text },
  counter: { textAlign: 'right' },
  primary: { minHeight: 54, paddingHorizontal: 20, paddingVertical: 16, borderRadius: 18, backgroundColor: colors.black },
  buttonLabel: { fontSize: 16, lineHeight: 22 },
  primaryText: { color: colors.surface },
  disabled: { opacity: 0.4 },
  secondary: { paddingVertical: 16, minHeight: 54, borderRadius: 18 },
  error: { color: colors.error, fontSize: 13, lineHeight: 19 },
  empty: { gap: 12, paddingVertical: 12 },
  urlField: { flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 18, backgroundColor: '#F7F8FA', paddingHorizontal: 12 },
  urlInput: { flex: 1, minHeight: 54, color: colors.text, fontFamily: fonts.regular, fontSize: 14 },
  previewCard: { flexDirection: 'row', gap: 14, alignItems: 'center' },
  thumbnail: { width: 64, height: 64, borderRadius: 16, backgroundColor: '#F7F8FA' },
  previewText: { flex: 1, gap: 4 },
  linkTitle: { fontSize: 15, fontFamily: fonts.semibold, color: colors.text, padding: 0, minHeight: 32 },
});
