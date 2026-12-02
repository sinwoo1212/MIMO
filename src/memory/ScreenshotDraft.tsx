import { useEffect, useRef, useState } from 'react';
import { BackHandler, ScrollView, TextInput, View } from 'react-native';
import { Image } from 'expo-image';
import { randomUUID } from 'expo-crypto';
import { trace } from '../data/mediaDiagnostics';
import { pickPhoto, discardPhoto } from '../data/sharePhoto';
import { router, useNavigation } from 'expo-router';
import { useAuth } from '../auth/AuthProvider';
import { chatService, useChats } from '../chat/ChatProvider';
import { directChat, newClientId } from '../chat/model';
import type { MessageLink } from '../chat/types';
import { AppText, Button, Touch } from '../components/ui';
import { useApp } from '../data/AppProvider';
import { screenshotThumbnail, screenshotUrl, type Screenshot, type ScreenshotAnalysis } from '../data/screenshot';
import { analyzeScreenshot, uploadScreenshot } from '../data/screenshotService';
import { shareTags, type ShareTag } from '../data/linkTags';
import { useFriends } from '../friends/FriendProvider';
import { MemoryPhoto, MemoryScreen } from './components';
import { ImagePlaceEditor } from './ImagePlaceEditor';
import { confirmPlace, type PlaceCandidate, type PlaceFields } from '../data/imagePlace';

export function ScreenshotDraft({ initial, incomingUri }: { initial?: Screenshot; incomingUri?: string }) {
  const { session } = useAuth();
  const app = useApp();
  const social = useFriends();
  const chats = useChats();
  const [uri, setUri] = useState(incomingUri);
  const ownedUri = useRef(incomingUri);
  const cleanup = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => {
    clearTimeout(cleanup.current);
    return () => { cleanup.current = setTimeout(() => { if (ownedUri.current) discardPhoto(ownedUri.current); }, 0); };
  }, []);
  const [path, setPath] = useState(initial?.path ?? '');
  const [fileId, setFileId] = useState(() => randomUUID());
  const uploaded = !!path;
  const [analysis, setAnalysis] = useState<ScreenshotAnalysis>(initial ?? { title: '', description: '', keywords: [], text: '' });
  const dirty = useRef(new Set<keyof ScreenshotAnalysis>(initial ? ['title', 'description', 'keywords', 'text'] : []));
  const [candidates, setCandidates] = useState<PlaceCandidate[]>();
  const [place, setPlace] = useState<PlaceFields | undefined>(initial?.place);
  const selectedCandidate = useRef<PlaceCandidate | undefined>(undefined);
  const [friend, setFriend] = useState('');
  const [keywordInput, setKeywordInput] = useState(initial?.keywords.join(', ') ?? '');
  const [tag, setTag] = useState<ShareTag>('재미있어');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const lock = useRef(false);
  const identities = useRef(new Map<string, string>());
  const navigation = useNavigation();
  useEffect(() => {
    const stop = navigation.addListener('beforeRemove', event => { if (lock.current) event.preventDefault(); });
    const back = BackHandler.addEventListener('hardwareBackPress', () => lock.current);
    return () => { stop(); back.remove(); };
  }, [navigation]);
  async function run(label: string, work: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true; setBusy(label); setError(''); setStatus('');
    try { await work(); } catch (cause) { setError(cause instanceof Error ? cause.message : '다시 시도해 주세요.'); }
    finally { lock.current = false; setBusy(''); }
  }
  async function ensureUpload() {
    if (!session) throw new Error('로그인 후 다시 시도해 주세요.');
    if (!uploaded) {
      if (!uri) throw new Error('스크린샷을 선택해 주세요.');
      setBusy('원본 업로드 중…');
      const saved = await uploadScreenshot(uri, session.userId, fileId);
      setPath(saved); return saved;
    }
    return path;
  }
  function pick() { void run('갤러리 여는 중…', async () => {
    const result = await pickPhoto();
    if (!result) return;
    if (ownedUri.current) discardPhoto(ownedUri.current);
    ownedUri.current = result.uri;
    setUri(result.uri); setPath(''); setFileId(randomUUID());
    setAnalysis({ title: '', description: '', keywords: [], text: '' });
    setKeywordInput('');
    dirty.current.clear(); setCandidates(undefined); setPlace(undefined); selectedCandidate.current = undefined;
  }); }
  function analyze() { void run('AI 분석 중…', async () => {
    const savedPath = await ensureUpload(); setBusy('AI 분석 중…');
    const result = await analyzeScreenshot(savedPath);
    setAnalysis(current => ({
      title: dirty.current.has('title') ? current.title : result.title,
      description: dirty.current.has('description') ? current.description : result.description,
      text: dirty.current.has('text') ? current.text : result.text,
      keywords: result.keywords,
    }));
    if (!dirty.current.has('keywords')) setKeywordInput(result.keywords.join(', '));
    setCandidates(result.place_candidates);
    trace('analysis.apply'); setStatus('추천 내용을 확인하고 수정해 주세요.');
  }); }
  function save(send: boolean) { void run(send ? '공유 중…' : '저장 중…', async () => {
    const savedPath = await ensureUpload();
    setBusy('기억 저장 중…');
    const confirmed = place && confirmPlace(place);
    const screenshot: Screenshot = { description: analysis.description, text: analysis.text, keywords: keywordInput.split(',').map(k => k.trim()).filter(Boolean).slice(0, 30).map(k => k.slice(0, 80)), title: analysis.title.trim(), path: savedPath, ...(confirmed && { place: confirmed }) };
    await app.saveScreenshot(screenshot, send ? tag : undefined);
    if (!send) { setStatus('기억에 저장했어요. 검색에서 찾을 수 있어요.'); return; }
    if (!friend) throw new Error('기억은 저장됐어요. 받을 친구를 선택해 주세요.');
    const room = directChat(chats.chats, friend) ?? directChat(await chatService.list(), friend);
    if (!room) throw new Error('기억은 저장됐어요. 친구의 채팅방을 다시 불러와 주세요.');
    const link: MessageLink = { url: screenshotUrl(savedPath), title: screenshot.title, note: '', tags: [tag], screenshot };
    const key = JSON.stringify([room.id, link]);
    const id = identities.current.get(key) ?? newClientId(); identities.current.set(key, id);
    try { await chatService.sendScreenshot(room.id, id, link); }
    catch (error) { if (error instanceof Error) throw error; throw new Error('기억은 저장됐어요. 공유에 실패했으니 다시 보내기를 눌러 주세요.'); }
    void chats.refresh(); lock.current = false; router.replace({ pathname: '/chat/[id]', params: { id: room.id } });
  }); }
  const disabled = !!busy;
  const change = <K extends keyof ScreenshotAnalysis>(key: K, value: ScreenshotAnalysis[K]) => {
    dirty.current.add(key); setAnalysis(current => ({ ...current, [key]: value }));
  };
  return <MemoryScreen title="스크린샷 기억" onBack={() => { if (!lock.current) router.canGoBack() ? router.back() : router.replace('/home'); }}>
    <ScrollView automaticallyAdjustKeyboardInsets keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 24, gap: 16 }}>
      {uri ? <Image source={uri} contentFit="contain" style={{ height: 300 }} /> : uploaded ? <MemoryPhoto url={screenshotThumbnail(path)} contain style={{ height: 300 }} /> : null}
      <Button title="갤러리에서 스크린샷 선택" secondary disabled={disabled} onPress={pick} />
      <AppText>AI 분석을 누르면 원본 이미지를 업로드하고 AI에 전달해요. 이미지에서 확인되는 내용만 추천하며, 저장 전에 수정할 수 있어요.</AppText>
      <Button title={analysis.title ? '다시 분석하기' : 'AI로 분석하기'} disabled={disabled || (!uri && !uploaded)} onPress={analyze} />
      <AppText>제목</AppText>
      <TextInput accessibilityLabel="스크린샷 제목" value={analysis.title} onChangeText={v => change('title', v)} maxLength={120} editable={!disabled} style={{ backgroundColor: 'white', padding: 14 }} />
      <AppText>설명</AppText>
      <TextInput accessibilityLabel="스크린샷 설명" value={analysis.description} onChangeText={v => change('description', v)} multiline maxLength={1000} editable={!disabled} style={{ backgroundColor: 'white', padding: 14, minHeight: 90 }} />
      <AppText>검색 키워드 (쉼표로 구분)</AppText>
      <TextInput accessibilityLabel="검색 키워드" value={keywordInput} onChangeText={v => { dirty.current.add('keywords'); setKeywordInput(v); }} maxLength={2458} editable={!disabled} style={{ backgroundColor: 'white', padding: 14 }} />
      <ImagePlaceEditor candidates={candidates ?? []} analyzed={!!candidates} place={place} disabled={disabled}
        onChange={value => { if (!value) selectedCandidate.current = undefined; setPlace(value); }}
        onSelect={p => { selectedCandidate.current = p; setPlace(p); }}
        onExclude={p => {
          setCandidates(items => items?.filter(item => item !== p));
          const selected = selectedCandidate.current;
          if (selected && selected.name === p.name && selected.region === p.region && selected.address === p.address) {
            selectedCandidate.current = undefined; setPlace(undefined);
          }
        }} />
      {!!analysis.text && <View><AppText>이미지에서 읽은 텍스트 · 검색에 사용돼요</AppText><TextInput accessibilityLabel="이미지에서 읽은 텍스트" value={analysis.text} onChangeText={v => change('text', v)} multiline maxLength={12000} editable={!disabled} style={{ backgroundColor: 'white', padding: 14 }} /></View>}
      {!!busy && <AppText accessibilityLiveRegion="polite">{busy}</AppText>}
      {!!error && <AppText accessibilityRole="alert">{error}</AppText>}
      {!!status && <AppText accessibilityLiveRegion="polite">{status}</AppText>}
      <Button title="기억으로 저장" disabled={disabled || !analysis.title.trim() || (!uri && !uploaded)} onPress={() => save(false)} />
      <AppText>친구에게 공유</AppText>
      {social.friends.map(f => <Touch key={f.id} disabled={disabled} accessibilityState={{ selected: friend === f.id }} onPress={() => setFriend(f.id)}><AppText>{friend === f.id ? '✓ ' : ''}{f.name}</AppText></Touch>)}
      {!!social.error && <Button title="친구 목록 다시 불러오기" secondary disabled={disabled} onPress={() => { void social.refresh(); }} />}
      {social.ready && !social.friends.length && <AppText>공유할 친구를 먼저 추가해 주세요.</AppText>}
      <View style={{ flexDirection: 'row', gap: 12 }}>{shareTags.map(t => <Touch key={t} disabled={disabled} onPress={() => setTag(t)}><AppText>{tag === t ? '✓ ' : ''}{t}</AppText></Touch>)}</View>
      <Button title="친구에게 보내기" disabled={disabled || !friend || !analysis.title.trim() || (!uri && !uploaded)} onPress={() => save(true)} />
    </ScrollView>
  </MemoryScreen>;
}
