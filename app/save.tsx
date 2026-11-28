import { useEffect, useRef, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { fetch } from 'expo/fetch';
import { Image } from 'expo-image';
import { Keyboard, KeyboardAvoidingView, Platform, Pressable, ScrollView, Share, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { chatService, useChats } from '../src/chat/ChatProvider';
import { newClientId } from '../src/chat/model';
import { AppText, Icon, Touch } from '../src/components/ui';
import { useApp } from '../src/data/AppProvider';
import { linkSource, type LinkMetadata } from '../src/data/linkMetadata';
import { loadLinkPreview } from '../src/data/linkPreview';
import { normalizeUrl } from '../src/data/model';
import { copyText, readText } from '../src/friends/clipboard';
import { Avatar } from '../src/friends/components';
import { colors, fonts } from '../src/theme';

const linkIcon = require('../assets/figma/save-link.svg');
const closeIcon = require('../assets/figma/save-close.svg');

type Preview = { url: string; source: string; metadata?: LinkMetadata };
type Operation = 'preview' | 'save' | 'share';

function PreviewThumbnail({ url }: { url?: string }) {
  const [failed, setFailed] = useState(false);
  return <View style={s.thumbnail}>
    {url && !failed
      ? <Image source={url} style={StyleSheet.absoluteFill} contentFit="cover" onError={() => setFailed(true)} accessible={false} />
      : <Image source={linkIcon} style={s.linkIcon} contentFit="contain" accessible={false} />}
  </View>;
}

export default function SaveScreen() {
  const { shareRequest, sharedUrl, shareError } = useLocalSearchParams();
  let initialUrl: string | undefined;
  if (typeof sharedUrl === 'string' && sharedUrl.length <= 8192) {
    try { initialUrl = normalizeUrl(sharedUrl); } catch { /* Treat invalid deep-link parameters as empty. */ }
  }
  const initialError = shareError === 'no-link' ? '공유된 내용에서 웹 링크를 찾을 수 없어요.'
    : shareError === 'no-copied-link' ? '복사한 웹 링크가 없어요. 링크를 다시 복사해 주세요.' : '';
  return <SaveDraft key={typeof shareRequest === 'string' ? shareRequest : 'manual'}
    initialUrl={initialUrl} initialError={initialError} />;
}

function SaveDraft({ initialUrl, initialError }: { initialUrl?: string; initialError: string }) {
  const insets = useSafeAreaInsets();
  const { data, friends, saveLink } = useApp();
  const { chats, refresh } = useChats();
  const [url, setUrl] = useState(initialUrl ?? '');
  const [title, setTitle] = useState('');
  const [note, setNote] = useState('');
  const [preview, setPreview] = useState<Preview | undefined>(() => initialUrl
    ? { url: initialUrl, source: linkSource(new URL(initialUrl)) }
    : undefined);
  const [selectedId, setSelectedId] = useState<string>();
  const [operation, setOperation] = useState<Operation | undefined>(initialUrl ? 'preview' : undefined);
  const [status, setStatus] = useState('');
  const [error, setError] = useState(initialError);
  const locked = useRef(!!initialUrl);
  const pendingSend = useRef(new Map<string, string>());
  const busy = operation !== undefined;
  const selectedFriend = friends.find(friend => friend.id === selectedId);

  useEffect(() => {
    if (!initialUrl) return;
    let active = true;
    void loadLinkPreview(initialUrl, fetch).then(metadata => {
      if (!active) return;
      setPreview({ url: initialUrl, source: linkSource(new URL(initialUrl)), metadata });
      locked.current = false;
      setOperation(undefined);
    });
    return () => { active = false; };
  }, [initialUrl]);

  function close() { if (router.canGoBack()) router.back(); else router.replace('/'); }
  async function run(next: Operation, work: () => Promise<void>) {
    if (locked.current) return;
    locked.current = true;
    setOperation(next);
    setStatus('');
    setError('');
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
      Keyboard.dismiss();
      setUrl(address);
      setPreview({ url: address, source: linkSource(new URL(address)), metadata: await loadLinkPreview(address, fetch) });
    });
  }
  function save() {
    if (!preview) { importLink(); return; }
    void run('save', async () => {
      const { url: address, metadata } = preview;
      if (!selectedFriend) {
        await saveLink(address, title, metadata, note);
        close();
        return;
      }
      const room = chats.find(chat => chat.peer.id === selectedFriend.id)
        ?? (await chatService.list()).find(chat => chat.peer.id === selectedFriend.id);
      if (!room) throw new Error('친구의 채팅방을 찾을 수 없어요. 잠시 후 다시 시도해 주세요.');
      const body = [note.trim(), address].filter(Boolean).join('\n');
      if (body.length > 4000) throw new Error('링크와 메모를 4000자 이내로 줄여 주세요.');
      if (!data.links.some(link => link.url === address)) await saveLink(address, title, metadata, note);
      const key = `${room.id}:\n${body}`;
      const clientId = pendingSend.current.get(key) ?? newClientId();
      pendingSend.current.set(key, clientId);
      try { await chatService.send(room.id, body, clientId); }
      catch { throw new Error('링크는 저장됐어요. 친구에게 보내지 못했으니 다시 시도해 주세요.'); }
      pendingSend.current.delete(key);
      void refresh();
      router.replace({ pathname: '/chat/[id]', params: { id: room.id } });
    });
  }
  function share() {
    void run('share', async () => {
      const address = normalizeUrl(url);
      const text = [note.trim(), address].filter(Boolean).join('\n');
      if (Platform.OS !== 'web') { await Share.share({ message: text }); return; }
      if (!navigator.share) {
        await copyText(text);
        setStatus('링크를 복사했어요. 카카오톡 대화에 붙여넣을 수 있어요.');
        return;
      }
      try { await navigator.share({ text }); }
      catch (cause) { if (!(cause instanceof Error && cause.name === 'AbortError')) throw cause; }
    });
  }
  function editLink() {
    setPreview(undefined);
    setTitle('');
    setError('');
    setStatus('');
  }
  const actionLabel = operation === 'preview' ? '가져오는 중…' : operation === 'save' ? '저장 중…'
    : preview ? '저장 · 공유' : url.trim() ? '미리보기' : '링크를 입력해 주세요';

  return <KeyboardAvoidingView style={[s.screen, preview && s.imported]} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
    <View style={[s.layout, { paddingTop: Math.max(insets.top + 4, 57), paddingBottom: Math.max(insets.bottom, 12) }]}>
      <View style={s.header}>
        <AppText weight="bold" style={s.title}>링크 저장</AppText>
        <Touch accessibilityLabel="닫기" onPress={close} disabled={busy} style={s.close}>
          <Image source={closeIcon} style={s.closeIcon} contentFit="contain" accessible={false} />
        </Touch>
      </View>
      <ScrollView style={s.form} contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
        {preview ? <View style={s.importSummary}>
          <Touch accessibilityLabel="링크 주소 수정" accessibilityHint="누르면 링크 주소를 다시 입력할 수 있어요." onPress={editLink} disabled={busy} style={s.importSource}>
            <Image source={linkIcon} style={s.linkIcon} contentFit="contain" accessible={false} />
            <AppText style={s.hint}>{preview.source}에서 가져왔어요</AppText>
          </Touch>
          <View style={s.previewCard}>
            <PreviewThumbnail key={preview.metadata?.thumbnailUrl ?? preview.url} url={preview.metadata?.thumbnailUrl} />
            <View style={s.previewText}>
              <AppText numberOfLines={1} style={s.previewMeta}>{preview.source} · {new URL(preview.url).hostname}</AppText>
              <TextInput accessibilityLabel="링크 제목" accessibilityHint="선택 사항. 비워 두면 미리보기 제목으로 저장돼요." placeholder={preview.metadata?.title || preview.source} placeholderTextColor={colors.text} value={title} onChangeText={setTitle}
                maxLength={120} multiline editable={!busy} style={s.previewTitle} />
              <AppText numberOfLines={1} style={s.previewMeta}>{preview.url}</AppText>
            </View>
          </View>
        </View> : <>
          <View style={s.intro}>
            <AppText weight="bold" style={s.sectionTitle}>저장할 링크를 입력해 주세요</AppText>
            <AppText style={s.hint}>마음에 드는 장소를 친구들과 함께 모아보세요.</AppText>
          </View>
          <View style={s.urlField}>
            <Image source={linkIcon} style={s.linkIcon} contentFit="contain" accessible={false} />
            <TextInput accessibilityLabel="링크 주소" placeholder="링크를 붙여넣어 주세요" placeholderTextColor={colors.muted} value={url} onChangeText={value => { setUrl(value); setError(''); }} autoCapitalize="none" autoCorrect={false} keyboardType="url" returnKeyType="go" onSubmitEditing={() => importLink()} editable={!busy} style={s.urlInput} />
            <Touch accessibilityLabel="붙여넣기" onPress={() => importLink(true)} disabled={busy} style={s.paste}>
              <AppText weight="semibold" style={s.smallButton}>붙여넣기</AppText>
            </Touch>
          </View>
          <AppText style={s.hint}>Instagram, 네이버지도 등 링크를 담을 수 있어요.</AppText>
        </>}
        <AppText weight="bold" style={s.sectionTitle}>어디에 담을까요?</AppText>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={[s.friendStrip, preview && s.importedStrip]} keyboardShouldPersistTaps="handled">
          {friends.map(friend => <Touch key={friend.id} accessibilityLabel={friend.name} accessibilityState={{ selected: selectedId === friend.id, disabled: busy }}
            onPress={() => setSelectedId(id => id === friend.id ? undefined : friend.id)} disabled={busy} style={s.friend}>
            <View style={[s.avatarRing, selectedId === friend.id && s.selected]}><Avatar profile={friend} /></View>
            <AppText weight="medium" numberOfLines={1} style={s.friendLabel}>{friend.name}</AppText>
          </Touch>)}
          {(!preview || !friends.length) && <Touch accessibilityLabel="친구 추가" onPress={() => router.push('/invite')} disabled={busy} style={s.friend}>
            <View style={s.avatarRing}><View style={s.add}><Icon name="plus" /></View></View>
            <AppText weight="medium" style={s.friendLabel}>추가</AppText>
          </Touch>}
        </ScrollView>
        <TextInput accessibilityLabel="한마디 남기기" placeholder="+ 한마디 남기기 (선택)" placeholderTextColor={colors.muted} value={note} onChangeText={setNote} maxLength={280} editable={!busy} style={[s.note, preview && s.noteImported]} />
        <AppText style={s.hint}>{selectedFriend ? `${selectedFriend.name}에게 MIMO 채팅으로 공유해요.` : '친구를 고르면 함께 저장하고 공유해요.'}</AppText>
        {error ? <AppText accessibilityRole="alert" accessibilityLiveRegion="polite" style={[s.hint, s.error]}>{error}</AppText> : null}
        {status ? <AppText accessibilityLiveRegion="polite" style={s.hint}>{status}</AppText> : null}
      </ScrollView>
      <Pressable accessibilityRole="button" accessibilityLabel={actionLabel} onPress={save} disabled={busy || !url.trim()} style={({ pressed }) => [s.primary, !url.trim() && s.primaryDisabled, pressed && { opacity: 0.75 }]}>
        <AppText weight="semibold" style={[s.primaryText, !url.trim() && s.primaryTextDisabled]}>{actionLabel}</AppText>
      </Pressable>
      <Touch accessibilityHint="공유 메뉴에서 카카오톡을 선택해 주세요." onPress={share} disabled={busy || !url.trim()} style={s.share}>
        <AppText style={s.hint}>카카오톡으로도 공유하기 ↗</AppText>
      </Touch>
    </View>
  </KeyboardAvoidingView>;
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  imported: { backgroundColor: colors.surface },
  layout: { flex: 1, width: '100%', maxWidth: 480, alignSelf: 'center', paddingHorizontal: 24 },
  header: { height: 50, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontSize: 20, lineHeight: 28 },
  close: { marginRight: -12 },
  closeIcon: { width: 20, height: 20 },
  linkIcon: { width: 16, height: 16 },
  form: { flex: 1 },
  content: { paddingTop: 14, paddingBottom: 20, gap: 10 },
  intro: { gap: 6 },
  sectionTitle: { fontSize: 18, lineHeight: 25, marginTop: 2 },
  hint: { color: colors.muted, fontSize: 12, lineHeight: 17 },
  urlField: { minHeight: 56, backgroundColor: colors.surface, borderRadius: 18, paddingLeft: 16, paddingRight: 4, flexDirection: 'row', alignItems: 'center', gap: 10 },
  urlInput: { flex: 1, minWidth: 0, minHeight: 48, color: colors.text, fontFamily: fonts.regular, fontSize: 14 },
  paste: { minWidth: 84, borderRadius: 14, backgroundColor: colors.background, paddingHorizontal: 8 },
  smallButton: { fontSize: 12 },
  importSummary: { gap: 18, paddingBottom: 4 },
  importSource: { minHeight: 24, flexDirection: 'row', alignSelf: 'flex-start', justifyContent: 'flex-start', gap: 10 },
  previewCard: { minHeight: 100, flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 14 },
  thumbnail: { width: 82, height: 88, borderRadius: 17, backgroundColor: colors.background, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  previewText: { flex: 1, gap: 4 },
  previewMeta: { color: colors.muted, fontSize: 11, lineHeight: 16 },
  previewTitle: { minHeight: 38, maxHeight: 57, padding: 0, color: colors.text, fontFamily: fonts.semibold, fontSize: 15, lineHeight: 20 },
  friendStrip: { gap: 16, alignItems: 'flex-start', paddingVertical: 5 },
  importedStrip: { flexGrow: 1, justifyContent: 'space-between' },
  friend: { width: 58, gap: 3, justifyContent: 'flex-start' },
  avatarRing: { width: 58, height: 58, borderRadius: 29, borderWidth: 2, borderColor: 'transparent', alignItems: 'center', justifyContent: 'center' },
  selected: { borderColor: colors.text },
  friendLabel: { fontSize: 12, lineHeight: 17, textAlign: 'center', width: 58 },
  add: { width: 52, height: 52, borderRadius: 26, backgroundColor: '#CED1D3', alignItems: 'center', justifyContent: 'center' },
  note: { minHeight: 44, borderRadius: 18, backgroundColor: colors.surface, paddingHorizontal: 18, color: colors.text, fontFamily: fonts.regular, fontSize: 14, marginBottom: 4 },
  noteImported: { marginTop: 6 },
  error: { color: colors.error },
  primary: { minHeight: 54, backgroundColor: colors.black, borderRadius: 18, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center' },
  primaryDisabled: { backgroundColor: '#E4E6E9' },
  primaryText: { color: colors.surface, fontSize: 16, lineHeight: 22 },
  primaryTextDisabled: { color: colors.muted },
  share: { minHeight: 39 },
});
