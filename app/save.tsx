import { useEffect, useRef, useState } from "react";
import { router, useLocalSearchParams, useNavigation } from "expo-router";
import { fetch } from "expo/fetch";
import { Image } from "expo-image";
import { randomUUID } from "expo-crypto";
import {
  ActivityIndicator,
  BackHandler,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
  useWindowDimensions,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ChatAvatar } from "../src/chat/ChatAvatar";
import { chatService, useChats } from "../src/chat/ChatProvider";
import { chatTitle, directChat, newClientId } from "../src/chat/model";
import type { Chat } from "../src/chat/types";
import { useAuth } from "../src/auth/AuthProvider";
import { AppText, Touch } from "../src/components/ui";
import { useApp } from "../src/data/AppProvider";
import { shareToKakao } from "../src/data/kakaoShare";
import {
  isNaverPreviewPage,
  linkSource,
} from "../src/data/linkMetadata";
import { loadLinkPreview } from "../src/data/linkPreview";
import {
  createLinkSender,
  recipientLabel,
  shareBody,
  type ShareTarget,
} from "../src/data/linkShare";
import { shareTags, type ShareTag } from "../src/data/linkTags";
import { normalizeUrl } from "../src/data/model";
import { productSource, productTitle, sharedProductTitle } from "../src/data/productPreview";
import { overlayShare } from "../src/data/overlayShare";
import { createPhotoSender } from "../src/data/photoShare";
import { analyzePhotoShare, uploadScreenshot } from "../src/data/screenshotService";
import { discardPhoto, forgetIncomingPhoto, incomingPhoto, pickPhoto, type SharePhoto } from "../src/data/sharePhoto";
import { suggestLinkTag, type LinkSuggestionMetadata } from "../src/data/shareSuggestions";
import { parseSharedLink } from "../src/data/sharedLink";
import { readText } from "../src/friends/clipboard";
import { Avatar } from "../src/friends/components";
import { useFriends } from "../src/friends/FriendProvider";
import type { FriendProfile } from "../src/friends/types";
import { MemoryPhoto } from "../src/memory/components";
import { useMemoryFlow } from "../src/memory/MemoryFlowProvider";
import { colors, fonts } from "../src/theme";

import { ScreenshotDraft } from "../src/memory/ScreenshotDraft";

const closeIcon = require("../assets/figma/save-close.svg");
const selectedIcon = require("../assets/figma/share-selected.svg");
type ShareMetadata = LinkSuggestionMetadata;
type Preview = { url: string; source: string; sharedTitle?: string; metadata?: ShareMetadata };
type Step = "input" | "friends" | "compose" | "selfSave";
type Operation = "preview" | "save" | "send" | "share" | "pick" | "analyze";
type Kind = "link" | "photo";
type Recipient = { key: string; name: string } & (
  | { kind: "friend"; profile: FriendProfile }
  | { kind: "group"; room: Extract<Chat, { kind: "group" }> }
);

async function fetchPreview(url: string, copiedTitle?: string): Promise<ShareMetadata> {
  const page = new URL(url);
  const product = productSource(page);
  const shoppingCandidate = product || page.hostname === "naver.me";
  if (shoppingCandidate) copiedTitle = sharedProductTitle(copiedTitle, page);
  let native: ShareMetadata | null | undefined;
  const nativePreview = overlayShare?.linkPreview ?? (isNaverPreviewPage(url) ? overlayShare?.naverLinkPreview : undefined);
  if ((product || isNaverPreviewPage(url)) && nativePreview) {
    try {
      native = await nativePreview(url);
    } catch {
      /* An older native receiver can still use the HTML preview. */
    }
  }
  let pageInfo: Pick<ShareMetadata, "resolvedUrl" | "description" | "pageType"> | undefined;
  const fetched =
    native?.thumbnailUrl && (copiedTitle || native.title) && (product || native.resolvedUrl)
      ? undefined
      : await loadLinkPreview(url, fetch, info => { pageInfo = info; });
  return {
    resolvedUrl: pageInfo?.resolvedUrl ?? native?.resolvedUrl,
    description: pageInfo?.description ?? native?.description,
    pageType: pageInfo?.pageType ?? native?.pageType,
    title: shoppingCandidate ? native?.title || fetched?.title || copiedTitle : copiedTitle || native?.title || fetched?.title,
    thumbnailUrl: native?.thumbnailUrl || fetched?.thumbnailUrl,
  };
}

export default function SaveScreen() {
  const {
    shareRequest,
    sharedUrl,
    sharedTitle,
    shareError,
    memoryShare,
    intent,
  } = useLocalSearchParams();
  const { selection } = useMemoryFlow();
  const memory = memoryShare === "1" ? selection?.memory : undefined;
  let initialUrl: string | undefined;
  const receivedUrl = memory?.url ?? sharedUrl;
  if (typeof receivedUrl === "string" && receivedUrl.length <= 8192) {
    try {
      initialUrl = normalizeUrl(receivedUrl);
    } catch {
      /* Show manual input for invalid links. */
    }
  }
  const initialPage = initialUrl ? new URL(initialUrl) : undefined;
  const initialTitle = initialPage && (productSource(initialPage) || initialPage.hostname === "naver.me") &&
    !productTitle(memory?.title, initialPage) ? undefined : memory?.title;
  const requestId = typeof shareRequest === "string" ? shareRequest : undefined;
  const initialPhoto = requestId ? incomingPhoto(requestId) : undefined;
  const initialError =
    shareError === "photo-read"
      ? "공유한 사진을 읽지 못했어요. 앨범에서 다시 선택해 주세요."
      : shareError === "no-link"
        ? "공유된 내용에서 웹 링크를 찾을 수 없어요."
        : shareError === "no-copied-link"
          ? "복사한 웹 링크가 없어요. 링크를 다시 복사해 주세요."
          : "";
  if (memory?.screenshot) return <ScreenshotDraft initial={memory.screenshot} />;
  return (
    <SaveDraft
      key={
        memory?.id ??
        (typeof shareRequest === "string" ? shareRequest : "manual")
      }
      initialUrl={initialUrl}
      initialPhoto={initialPhoto}
      requestId={requestId}
      photoError={shareError === "photo-read"}
      initialError={initialError}
      initialTitle={initialTitle}
      initialThumbnail={memory?.thumbnailUrl}
      copiedTitle={
        !memory && typeof sharedTitle === "string"
          ? sharedTitle.trim().slice(0, 120)
          : undefined
      }
      copiedLinkIntent={intent === "save"}
      existingMemory={!!memory}
    />
  );
}

function SaveDraft({
  initialUrl,
  initialPhoto,
  requestId,
  photoError,
  initialError,
  initialTitle,
  initialThumbnail,
  copiedTitle,
  copiedLinkIntent,
  existingMemory,
}: {
  initialUrl?: string;
  initialPhoto?: SharePhoto;
  requestId?: string;
  photoError: boolean;
  initialError: string;
  initialTitle?: string;
  initialThumbnail?: string;
  copiedTitle?: string;
  copiedLinkIntent: boolean;
  existingMemory: boolean;
}) {
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const navigation = useNavigation();
  const { session } = useAuth();
  const app = useApp();
  const social = useFriends();
  const chat = useChats();
  const [step, setStep] = useState<Step>(initialUrl && (copiedLinkIntent || existingMemory) ? "friends" : "input");
  const selfSaveOrigin = useRef<"input" | "friends" | "compose">("input");
  const [kind, setKind] = useState<Kind>(initialPhoto || photoError ? "photo" : "link");
  const [photo, setPhoto] = useState(initialPhoto);
  const [photoTitle, setPhotoTitle] = useState("");
  const [photoTag, setPhotoTag] = useState<ShareTag>();
  const photoAnalysis = useRef<{ uri: string; userId: string; id: string; path?: string; completed?: boolean }>(undefined);
  const localPhoto = useRef(initialPhoto);
  const formScroll = useRef<ScrollView>(null);
  const memoFocused = useRef(false);
  const [url, setUrl] = useState(initialUrl ?? "");
  const pastedLink = useRef<ReturnType<typeof parseSharedLink>>(undefined);
  const [title, setTitle] = useState(
    initialTitle?.slice(0, 120) ?? "",
  );
  const [note, setNote] = useState("");
  // undefined follows analysis. null records an explicit deselection.
  const [linkTag, setLinkTag] = useState<ShareTag | null>();
  const [editingLink, setEditingLink] = useState(false);
  const previewedUrl = useRef(initialUrl);
  const [preview, setPreview] = useState<Preview | undefined>(() =>
    initialUrl
      ? {
          url: initialUrl,
          source: linkSource(new URL(initialUrl)),
          sharedTitle: copiedTitle,
          metadata: { title: initialTitle ?? copiedTitle, thumbnailUrl: initialThumbnail },
        }
      : undefined,
  );
  const previewUrl = preview?.url;
  const sharedPreviewTitle = preview?.sharedTitle;
  const [loadingSharedPreview, setLoadingSharedPreview] = useState(!!initialUrl);
  const [selectedId, setSelectedId] = useState<string>();
  const [operation, setOperation] = useState<Operation>();
  const [status, setStatus] = useState("");
  const [error, setError] = useState(initialError);
  const locked = useRef(false);
  const previewTask = useRef<{
    url: string;
    result: Promise<ShareMetadata>;
  }>(undefined);
  const latest = useRef({ app, chat });
  latest.current = { app, chat };
  const sender = useRef<ReturnType<typeof createLinkSender> | null>(null);
  const roomFor = async (friendId: string) =>
    (directChat(latest.current.chat.chats, friendId) ?? directChat(await chatService.list(), friendId))?.id;
  const photoSender = useRef<ReturnType<typeof createPhotoSender> | null>(null);
  if (!photoSender.current) photoSender.current = createPhotoSender(roomFor, chatService.sendPhoto);
  if (!sender.current) {
    sender.current = createLinkSender({
      roomFor,
      save: (draft) => latest.current.app.saveSharedLink(draft),
      send: (roomId, body, clientId, link) =>
        chatService.sendLink(roomId, body, clientId, link),
      newId: newClientId,
    });
  }
  const busy = operation !== undefined;
  const recipients: Recipient[] = app.friends.map(profile => ({ kind: "friend", key: `friend:${profile.id}`, name: profile.name, profile }));
  for (const room of chat.chats) {
    if (room.kind === "group") recipients.push({ kind: "group", key: `group:${room.id}`, name: chatTitle(room), room });
  }
  const selected = recipients.find(recipient => recipient.key === selectedId);
  const tag = kind === "photo" ? photoTag : linkTag === undefined ? preview && suggestLinkTag(preview.url, preview.metadata) : linkTag;
  const hasContent = kind === "photo" ? !!photo : !!preview;
  const validLink = !!parseSharedLink([{ shareType: "text", value: url }]);

  const photoCleanup = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => {
    clearTimeout(photoCleanup.current);
    return () => {
      photoCleanup.current = setTimeout(() => {
        if (localPhoto.current) discardPhoto(localPhoto.current.uri);
        if (requestId) forgetIncomingPhoto(requestId);
      }, 0);
    };
  }, [requestId]);
  useEffect(() => {
    if (step === "friends") void chat.refresh();
  }, [step, chat.refresh]);

  useEffect(() => {
    const subscription = Keyboard.addListener("keyboardDidShow", () => {
      if (memoFocused.current) formScroll.current?.scrollToEnd({ animated: true });
    });
    return () => subscription.remove();
  }, []);

  useEffect(() => {
    if (!previewUrl) return;
    let active = true;
    const retained = previewUrl === initialUrl;
    setLoadingSharedPreview(true);
    const result = fetchPreview(previewUrl, sharedPreviewTitle).catch((): ShareMetadata => ({})).then(metadata => ({
      ...metadata,
      title: (retained && initialTitle) || metadata.title || sharedPreviewTitle,
      thumbnailUrl: (retained && initialThumbnail) || metadata.thumbnailUrl,
    }));
    previewTask.current = { url: previewUrl, result };
    void result.then((metadata) => {
      if (!active || previewTask.current?.result !== result) return;
      setPreview((current) =>
        current?.url === previewUrl ? { ...current, metadata } : current,
      );
      setLoadingSharedPreview(false);
    });
    return () => {
      active = false;
    };
  }, [previewUrl, sharedPreviewTitle, initialUrl, initialTitle, initialThumbnail]);
  useEffect(() => {
    const stop = navigation.addListener("beforeRemove", (event) => {
      if (locked.current) event.preventDefault();
    });
    const back = BackHandler.addEventListener(
      "hardwareBackPress",
      () => {
        if (locked.current) return true;
        if (step === "friends" && kind === "photo") {
          Keyboard.dismiss();
          setError("");
          setStep("input");
          return true;
        }
        if (step !== "selfSave") return false;
        Keyboard.dismiss();
        setError("");
        setStep(selfSaveOrigin.current);
        return true;
      },
    );
    return () => {
      stop();
      back.remove();
    };
  }, [navigation, step, kind]);

  function close() {
    if (locked.current) return;
    Keyboard.dismiss();
    if (router.canGoBack()) router.back();
    else router.replace("/home");
  }
  async function run(next: Operation, work: () => Promise<void>) {
    if (locked.current) return;
    locked.current = true;
    setOperation(next);
    setStatus("");
    setError("");
    try {
      await work();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "잠시 후 다시 시도해 주세요.",
      );
    } finally {
      locked.current = false;
      setOperation(undefined);
    }
  }
  function importLink(paste = false) {
    void run("preview", async () => {
      let input = url;
      if (paste) {
        try {
          input = await readText();
        } catch {
          throw new Error(
            "붙여넣기 권한을 확인하거나 링크를 직접 입력해 주세요.",
          );
        }
        if (!input.trim()) throw new Error("복사한 링크가 없어요.");
      }
      const link = parseSharedLink([{ shareType: "text", value: input }]);
      if (!link)
        throw new Error("올바른 http 또는 https 링크를 입력해 주세요.");
      resetLinkIfChanged(link.url);
      Keyboard.dismiss();
      setUrl(link.url);
      if (paste) {
        pastedLink.current = link;
        return;
      }
      if (preview?.url === link.url) {
        setEditingLink(false);
        return;
      }
      previewedUrl.current = link.url;
      const sharedTitle = link.title || (pastedLink.current?.url === link.url ? pastedLink.current.title : undefined);
      setPreview({
        url: link.url,
        source: linkSource(new URL(link.url)),
        sharedTitle,
        metadata: { title: sharedTitle },
      });
      setEditingLink(false);
    });
  }
  function resetLinkIfChanged(nextUrl?: string) {
    if (nextUrl === previewedUrl.current) return;
    previewedUrl.current = undefined;
    previewTask.current = undefined;
    setLoadingSharedPreview(false);
    setPreview(undefined);
    setLinkTag(undefined);
    setTitle("");
  }
  function metadataFor(item: Preview) {
    const pending = previewTask.current;
    return pending?.url === item.url ? pending.result : item.metadata;
  }
  function updatePhoto(next?: SharePhoto) {
    const previous = localPhoto.current;
    if (previous && previous.uri !== next?.uri) discardPhoto(previous.uri);
    localPhoto.current = next;
    setPhoto(next);
    if (previous?.uri !== next?.uri) {
      photoAnalysis.current = undefined;
      setPhotoTitle("");
      setPhotoTag(undefined);
    }
    setError("");
  }
  function selectPhoto() {
    void run("pick", async () => {
      Keyboard.dismiss();
      const result = await pickPhoto();
      if (result) updatePhoto(result);
    });
  }
  function prepareShare() {
    if (!selected || !hasContent || locked.current) return;
    if (kind !== "photo" || !photo) {
      changeStep("compose");
      return;
    }
    const userId = session?.userId;
    const previous = photoAnalysis.current;
    if (previous?.completed && previous.uri === photo.uri && previous.userId === userId) {
      changeStep("compose");
      return;
    }
    void run("analyze", async () => {
      let failed = false;
      try {
        if (!userId) throw new Error("로그인이 필요해요.");
        const draft = previous?.uri === photo.uri && previous.userId === userId
          ? previous : { uri: photo.uri, userId, id: randomUUID() };
        photoAnalysis.current = draft;
        draft.path ??= await uploadScreenshot(photo.uri, userId, draft.id);
        const shareSuggestion = await analyzePhotoShare(draft.path);
        draft.completed = !!(shareSuggestion?.title || shareSuggestion?.tag);
        failed = !draft.completed;
        setPhotoTitle(current => current || shareSuggestion?.title || "");
        setPhotoTag(current => current ?? shareSuggestion?.tag);
      } catch {
        failed = true;
      }
      setStep("compose");
      if (failed) setError("사진을 분석하지 못했어요. 제목과 태그를 직접 입력해 보낼 수 있어요.");
    });
  }
  function send() {
    if (!selected || !hasContent || !tag) return;
    const target: ShareTarget = selected.kind === "group" ? { roomId: selected.room.id } : { friendId: selected.profile.id };
    void run("send", async () => {
      let roomId: string;
      if (kind === "photo" && photo) {
        roomId = await photoSender.current!(target, photo, {
          title: photoTitle.trim(),
          note: note.trim(),
          tags: [tag],
        });
      } else if (kind === "link" && preview) {
        setLinkTag(tag);
        const metadata = await metadataFor(preview);
        roomId = await sender.current!.send({
          ...target,
          url: preview.url,
          title,
          note,
          tag,
          metadata,
        });
      } else return;
      Keyboard.dismiss();
      void chat.refresh();
      locked.current = false;
      router.replace({ pathname: "/chat/[id]", params: { id: roomId } });
    });
  }
  function saveOnly() {
    if (!preview || !tag) return;
    void run("save", async () => {
      setLinkTag(tag);
      await app.saveLink(
        preview.url,
        title,
        await metadataFor(preview),
        note,
        tag,
      );
      locked.current = false;
      close();
    });
  }
  function shareWithKakao() {
    void run("share", async () => {
      Keyboard.dismiss();
      const result = await shareToKakao(shareBody(url, note));
      if (result === "opened")
        setStatus("카카오톡에서 받을 사람이나 채팅방을 선택해 주세요.");
      if (result === "copied")
        setStatus("링크를 복사했어요. 카카오톡 대화에 붙여넣을 수 있어요.");
    });
  }
  function changeStep(next: Step) {
    if (!locked.current) {
      Keyboard.dismiss();
      setError("");
      setStatus("");
      setStep(next);
    }
  }
  function openSelfSave(origin: "input" | "friends" | "compose") {
    selfSaveOrigin.current = origin;
    changeStep("selfSave");
  }
  const label = recipientLabel(selected?.name);
  const currentPreviewTitle = preview?.metadata?.title || preview?.source;
  const showInputPreview = !!preview && !editingLink;

  return (
    <KeyboardAvoidingView
      style={s.overlay}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <Pressable
        accessibilityLabel="공유 모달 닫기"
        accessibilityRole="button"
        style={s.backdrop}
        onPress={close}
        disabled={busy}
      />
      <View
        accessibilityViewIsModal
        style={[
          s.sheet,
          {
            maxHeight: height - insets.top - 6,
            ...(step === "compose" ? { height: kind === "photo" ? 792 : 670 } : {}),
            paddingBottom: Math.max(18, insets.bottom + 6),
          },
        ]}
      >
        <View style={s.header}>
          <AppText accessibilityRole="header" weight="bold" style={s.title}>
            {step === "selfSave" ? "나에게 링크 저장" : step === "input" ? (kind === "photo" ? "사진 저장" : "링크 저장") : "친구에게 보내기"}
          </AppText>
          <Touch
            accessibilityLabel="닫기"
            disabled={busy}
            onPress={() => {
              if (step === "selfSave") changeStep(selfSaveOrigin.current);
              else if (step === "friends" && kind === "photo") changeStep("input");
              else close();
            }}
            style={s.close}
          >
            <Image source={closeIcon} style={s.closeIcon} accessible={false} />
          </Touch>
        </View>
        <ScrollView
          ref={formScroll}
          style={[s.scroll, step === "compose" && s.composeScroll]}
          contentContainerStyle={[
            s.content,
            { gap: step === "compose" ? 18 : 12 },
          ]}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
        >
          {step === "input" && (
            <View accessibilityRole="tablist" style={s.tabs}>
              {(["link", "photo"] as const).map(value => (
                <Touch key={value} accessibilityRole="tab" accessibilityState={{ selected: kind === value }}
                  disabled={busy} onPress={() => { Keyboard.dismiss(); setKind(value); setError(""); }}
                  style={[s.tab, kind === value && s.activeTab]}>
                  <AppText weight="semibold" style={[s.tabText, kind === value && s.activeTabText]}>
                    {value === "link" ? "링크" : "사진·스크린샷"}
                  </AppText>
                </Touch>
              ))}
            </View>
          )}
          {step === "input" && kind === "photo" && (photo ? (
            <View style={s.photoActions}>
              <AppText style={[s.caption, s.photoLabel]}>사진 1장 선택됨</AppText>
              <Touch accessibilityLabel="사진 변경" onPress={selectPhoto} disabled={busy} style={s.mini}>
                <AppText weight="semibold">변경</AppText>
              </Touch>
              <Touch accessibilityLabel="사진 제거" onPress={() => updatePhoto()} disabled={busy} style={s.mini}>
                <AppText weight="semibold">제거</AppText>
              </Touch>
            </View>
          ) : <PhotoPicker busy={busy} onPress={selectPhoto} />)}
          {step === "input" && kind === "link" && (
            showInputPreview && preview ? (
              <Touch accessibilityRole="button" accessibilityLabel={`${currentPreviewTitle ?? "링크"}, 링크 주소 다시 편집`}
                disabled={busy} onPress={() => { setEditingLink(true); setError(""); }} style={s.previewCard}>
                <MemoryPhoto url={preview.metadata?.thumbnailUrl} style={s.thumbnail} />
                <View style={s.previewText}>
                  <AppText style={s.caption} numberOfLines={1}>{preview.source}</AppText>
                  <AppText weight="semibold" numberOfLines={2}>{title.trim() || currentPreviewTitle}</AppText>
                </View>
              </Touch>
            ) : (
              <View style={s.urlField}>
                <TextInput
                  accessibilityLabel="링크 주소"
                  placeholder="링크를 붙여넣어 주세요"
                  placeholderTextColor={colors.muted}
                  value={url}
                  onChangeText={(value) => {
                    if (locked.current) return;
                    pastedLink.current = undefined;
                    resetLinkIfChanged(parseSharedLink([{ shareType: "text", value }])?.url);
                    setUrl(value);
                    setError("");
                  }}
                  autoCapitalize="none"
                  autoCorrect={false}
                  autoFocus={editingLink}
                  keyboardType="url"
                  returnKeyType="go"
                  onSubmitEditing={() => { if (validLink) importLink(); }}
                  editable={!busy}
                  style={s.urlInput}
                />
                <Touch
                  accessibilityLabel="붙여넣기"
                  disabled={busy}
                  onPress={() => importLink(true)}
                >
                  <AppText weight="semibold">붙여넣기</AppText>
                </Touch>
              </View>
            )
          )}
          {kind === "link" && !editingLink && preview && loadingSharedPreview && (
            <AppText accessibilityLiveRegion="polite" style={s.caption}>
              링크 정보를 불러오는 중이에요.
            </AppText>
          )}
          {step === "friends" && (
            <>
              {kind === "link" && preview && (
                <View style={s.previewCard}>
                  <MemoryPhoto url={preview.metadata?.thumbnailUrl} style={s.thumbnail} />
                  <View style={s.previewText}>
                    <AppText weight="semibold" numberOfLines={2}>
                      {title.trim() || currentPreviewTitle}
                    </AppText>
                    <AppText style={s.caption} numberOfLines={1}>{preview.source}</AppText>
                  </View>
                </View>
              )}
              <View style={s.friendList}>
                {recipients.map((recipient) => (
                  <Touch
                    key={recipient.key}
                    accessibilityLabel={recipient.kind === "group" ? `${recipient.name}, 그룹 채팅` : recipient.name}
                    accessibilityState={{
                      selected: recipient.key === selectedId,
                      disabled: busy,
                    }}
                    disabled={busy}
                    onPress={() => setSelectedId(recipient.key)}
                    style={s.friendRow}
                  >
                    {recipient.kind === "group" ? <ChatAvatar chat={recipient.room} /> : <Avatar profile={recipient.profile} size={48} />}
                    <View style={s.friendInfo}>
                      <AppText weight="semibold" style={s.friendName}>
                        {recipient.name}
                      </AppText>
                      <AppText style={s.caption}>{recipient.kind === "group" ? `그룹 채팅 · ${recipient.room.participants.length + 1}명` : "MIMO 친구"}</AppText>
                    </View>
                    {recipient.key === selectedId && (
                      <Image
                        source={selectedIcon}
                        style={s.check}
                        accessible={false}
                      />
                    )}
                  </Touch>
                ))}
                {(!social.ready || !chat.ready) && (
                  <AppText style={s.caption}>받는 사람을 불러오는 중이에요.</AppText>
                )}
                {social.error && (
                  <Touch
                    disabled={busy || social.refreshing}
                    onPress={() => {
                      void social.refresh();
                    }}
                  >
                    <AppText style={s.error}>친구 목록 다시 불러오기</AppText>
                  </Touch>
                )}
                {chat.error && (
                  <Touch disabled={busy || chat.refreshing} onPress={() => { void chat.refresh(); }}>
                    <AppText style={s.error}>그룹 채팅 목록 다시 불러오기</AppText>
                  </Touch>
                )}
                {social.ready && chat.ready && !social.error && !chat.error && !recipients.length && (
                  <View style={s.empty}>
                    <AppText>보낼 친구를 추가해 주세요.</AppText>
                    <Touch onPress={() => router.push("/invite")}>
                      <AppText weight="semibold">친구 추가</AppText>
                    </Touch>
                  </View>
                )}
              </View>
              <Primary
                label={operation === "analyze" ? "사진 분석 중…" : label}
                loading={operation === "analyze"}
                disabled={busy || !selected || !hasContent}
                onPress={prepareShare}
              />
              {kind === "link" && <Touch
                accessibilityHint="받을 사람은 카카오톡에서 선택해요."
                disabled={busy || !url.trim()}
                onPress={shareWithKakao}
                style={s.secondary}
              >
                <AppText weight="semibold" style={s.buttonLabel}>
                  카카오톡 친구에게 공유
                </AppText>
              </Touch>}
              {copiedLinkIntent && kind === "link" && preview && (
                <Touch disabled={busy} onPress={() => openSelfSave("friends")}>
                  <AppText weight="semibold">나에게 링크 저장</AppText>
                </Touch>
              )}
            </>
          )}
          {(step === "compose" || step === "selfSave") && (
            <>
              {step === "compose" && <Touch
                accessibilityLabel={
                  selected ? "받는 사람 다시 선택" : "받는 사람 선택"
                }
                disabled={busy}
                onPress={() => changeStep("friends")}
                style={s.recipient}
              >
                {selected ? (
                  <>
                    <View style={s.recipientAvatar}>
                      {selected.kind === "group" ? <ChatAvatar chat={selected.room} /> : <Avatar profile={selected.profile} size={52} />}
                      <AppText
                        weight="medium"
                        numberOfLines={1}
                        style={s.avatarName}
                      >
                        {selected.name}
                      </AppText>
                    </View>
                    <View style={s.recipientInfo}>
                      <AppText weight="semibold" style={s.friendName}>
                        {selected.name}에게 보내요
                      </AppText>
                      <AppText style={s.detailCaption}>
                        선택한 콘텐츠와 함께 전달돼요.
                      </AppText>
                    </View>
                  </>
                ) : (
                  <AppText weight="semibold">받는 사람 선택</AppText>
                )}
              </Touch>}
              {kind === "photo" && photo && (
                <Image key={photo.uri} source={photo.uri} contentFit="contain" style={s.attachment}
                  accessibilityLabel="보낼 사진" accessible />
              )}
              {kind === "photo" && (
                <View style={s.section}>
                  <AppText weight="semibold" style={s.sectionTitle}>사진 제목</AppText>
                  <TextInput accessibilityLabel="사진 제목" value={photoTitle} onChangeText={setPhotoTitle}
                    placeholder="사진 제목을 입력해 주세요" placeholderTextColor={colors.muted}
                    maxLength={120} editable={!busy} style={[s.linkTitle, s.composeTitle]} />
                  {!!error && <AppText accessibilityRole="alert" accessibilityLiveRegion="polite" style={s.error}>{error}</AppText>}
                </View>
              )}
              {kind === "link" && preview && (
                <View style={s.section}>
                  <AppText weight="semibold" style={s.sectionTitle}>
                    링크 제목
                  </AppText>
                  <View style={s.previewCard}>
                    {(copiedLinkIntent || preview.metadata?.thumbnailUrl) && (
                      <MemoryPhoto
                        url={preview.metadata?.thumbnailUrl}
                        style={s.thumbnail}
                      />
                    )}
                    <View style={s.previewText}>
                      <TextInput
                        accessibilityLabel="링크 제목"
                        value={title}
                        onChangeText={setTitle}
                        placeholder={currentPreviewTitle}
                        placeholderTextColor={preview.metadata?.title ? colors.text : colors.muted}
                        maxLength={120}
                        editable={!busy}
                        style={[s.linkTitle, s.composeTitle]}
                      />
                      {copiedLinkIntent && (
                        <AppText numberOfLines={1} style={s.caption}>
                          {preview.url}
                        </AppText>
                      )}
                    </View>
                  </View>
                </View>
              )}
              <View style={s.section}>
                <AppText weight="semibold" style={s.sectionTitle}>
                  태그
                </AppText>
                <View accessibilityRole="radiogroup" style={s.tags}>
                  {shareTags.map((value) => (
                    <Touch
                      key={value}
                      accessibilityRole="radio"
                      accessibilityLabel={value}
                      accessibilityState={{
                        checked: tag === value,
                        disabled: busy,
                      }}
                      disabled={busy}
                      onPress={() => kind === "photo" ? setPhotoTag(value) : setLinkTag(tag === value ? null : value)}
                      style={[s.tag, tag === value && s.selectedTag]}
                    >
                      <AppText
                        weight="medium"
                        style={[s.tagText, tag === value && s.selectedTagText]}
                      >
                        {value}
                      </AppText>
                    </Touch>
                  ))}
                </View>
              </View>
              <View style={s.section}>
                <View style={s.memoHeading}>
                  <AppText weight="semibold" style={s.sectionTitle}>
                    한 줄 메모
                  </AppText>
                  <AppText style={s.detailCaption}>선택</AppText>
                </View>
                <View style={s.memoBox}>
                  <TextInput
                    accessibilityLabel="한 줄 메모"
                    placeholder="함께 보내고 싶은 말을 적어보세요."
                    placeholderTextColor="#696E79"
                    value={note}
                    onChangeText={setNote}
                    onFocus={() => {
                      memoFocused.current = true;
                      if (Keyboard.isVisible()) formScroll.current?.scrollToEnd({ animated: true });
                    }}
                    onBlur={() => { memoFocused.current = false; }}
                    maxLength={100}
                    editable={!busy}
                    multiline
                    textAlignVertical="top"
                    style={s.memo}
                  />
                  <AppText style={[s.detailCaption, s.counter]}>
                    {note.length} / 100
                  </AppText>
                </View>
              </View>
              {step === "compose" && kind === "link" && copiedLinkIntent && preview && (
                <Touch disabled={busy} onPress={() => openSelfSave("compose")}>
                  <AppText weight="semibold">
                    나에게 링크 저장
                  </AppText>
                </Touch>
              )}
            </>
          )}
          {!!error && !(kind === "photo" && step === "compose") && (
            <AppText
              accessibilityRole="alert"
              accessibilityLiveRegion="polite"
              style={s.error}
            >
              {error}
            </AppText>
          )}
          {!!status && (
            <AppText accessibilityLiveRegion="polite" style={s.detailCaption}>
              {status}
            </AppText>
          )}
        </ScrollView>
        {step === "input" && (
          <Primary label={operation === "preview" ? "가져오는 중…" :
            (kind === "photo" || showInputPreview) ? "친구에게 보내기" : "미리보기"}
            disabled={busy || (kind === "photo" ? !photo : !validLink)}
            onPress={() => {
              if (kind === "photo" || showInputPreview) changeStep("friends");
              else importLink();
            }} />
        )}
        {step === "input" && kind === "link" && showInputPreview && (
          <Touch disabled={busy} onPress={() => openSelfSave("input")} style={s.secondary}>
            <AppText weight="semibold">나에게 링크 저장</AppText>
          </Touch>
        )}
        {step === "selfSave" && <Primary label={operation === "save" ? "저장 중…" : "저장하기"}
          disabled={busy || !tag || !preview} onPress={saveOnly} />}
        {step === "compose" && <Primary label={operation === "send" ? "보내는 중…" : label}
          disabled={busy || !tag || !selected || !hasContent} onPress={send} />}
      </View>
    </KeyboardAvoidingView>
  );
}

function PhotoPicker({ busy, onPress }: { busy: boolean; onPress(): void }) {
  return <Touch accessibilityLabel="앨범에서 선택" disabled={busy} onPress={onPress} style={s.picker}>
    <AppText weight="semibold" style={s.plus}>+</AppText>
    <AppText weight="semibold">앨범에서 선택</AppText>
    <AppText style={s.caption}>사진 또는 스크린샷 1장</AppText>
  </Touch>;
}

function Primary({
  label,
  disabled,
  loading = false,
  onPress,
}: {
  label: string;
  disabled: boolean;
  loading?: boolean;
  onPress(): void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled, busy: loading }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [s.primary, disabled && s.disabled, pressed && s.primaryPressed]}
    >
      {loading && <ActivityIndicator color={colors.surface} />}
      <AppText
        weight="semibold"
        numberOfLines={1}
        style={[s.buttonLabel, s.primaryText, disabled && s.disabledText]}
      >
        {label}
      </AppText>
    </Pressable>
  );
}

const s = StyleSheet.create({
  overlay: { flex: 1, justifyContent: "flex-end" },
  backdrop: {
    position: "absolute",
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: "rgba(0,0,0,0.28)",
  },
  sheet: {
    width: "100%",
    maxWidth: 480,
    flexShrink: 1,
    alignSelf: "center",
    backgroundColor: colors.surface,
    borderTopLeftRadius: 30,
    borderTopRightRadius: 30,
    paddingHorizontal: 24,
    gap: 12,
    paddingTop: 18,
  },
  header: { flexDirection: "row", alignItems: "center", gap: 12, height: 46 },
  title: { flex: 1, fontSize: 22, lineHeight: 31 },
  close: { width: 44, height: 44 },
  closeIcon: { width: 20, height: 20 },
  scroll: { flexGrow: 0, flexShrink: 1 },
  composeScroll: { flexGrow: 1 },
  content: { gap: 24 },
  friendList: { gap: 20 },
  friendRow: {
    flexDirection: "row",
    justifyContent: "flex-start",
    gap: 12,
    paddingVertical: 8,
    minHeight: 64,
  },
  friendInfo: { flex: 1, gap: 4 },
  friendName: { fontSize: 16, lineHeight: 23 },
  caption: { fontSize: 12, lineHeight: 17, color: colors.muted },
  detailCaption: { fontSize: 12, lineHeight: 17, color: "#696E79" },
  check: { width: 24, height: 24 },
  recipient: {
    flexDirection: "row",
    justifyContent: "flex-start",
    gap: 16,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 18,
    backgroundColor: "#F3F4F6",
  },
  recipientAvatar: { width: 58, alignItems: "center", gap: 6 },
  avatarName: { fontSize: 12, lineHeight: 17, maxWidth: 58 },
  recipientInfo: { flex: 1, gap: 4 },
  section: { gap: 12 },
  attachment: { width: "100%", height: 148, borderRadius: 16, backgroundColor: colors.background },
  sectionTitle: { fontSize: 16, lineHeight: 23 },
  tags: { flexDirection: "row", gap: 8 },
  tag: {
    flex: 1,
    minWidth: 0,
    minHeight: 38,
    paddingVertical: 10,
    borderRadius: 99,
    backgroundColor: colors.surface,
  },
  selectedTag: { backgroundColor: colors.text },
  tagText: { fontSize: 13, lineHeight: 18, color: "#73777E" },
  selectedTagText: { color: colors.surface },
  memoHeading: { flexDirection: "row", alignItems: "center", gap: 8 },
  memoBox: {
    borderWidth: 1,
    borderColor: "#E3E5E9",
    borderRadius: 16,
    backgroundColor: "#F3F4F6",
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 12,
    gap: 12,
  },
  memo: {
    minHeight: 44,
    padding: 0,
    fontSize: 14,
    lineHeight: 20,
    fontFamily: fonts.regular,
    color: colors.text,
  },
  counter: { textAlign: "right" },
  primary: {
    flexDirection: "row",
    gap: 8,
    justifyContent: "center",
    alignItems: "center",
    minHeight: 52,
    paddingHorizontal: 20,
    paddingVertical: 16,
    borderRadius: 18,
    backgroundColor: colors.black,
  },
  buttonLabel: { fontSize: 16, lineHeight: 22 },
  primaryText: { color: colors.surface },
  primaryPressed: { opacity: 0.7 },
  disabled: { backgroundColor: "#757575" },
  disabledText: { color: "#EAEAEA" },
  secondary: { paddingVertical: 16, minHeight: 54, borderRadius: 18 },
  error: { color: colors.error, fontSize: 13, lineHeight: 19 },
  empty: { gap: 12, paddingVertical: 12 },
  tabs: { flexDirection: "row", gap: 6 },
  tab: { flex: 1, backgroundColor: "#F3F4F6", borderRadius: 11, minHeight: 36 },
  activeTab: { backgroundColor: colors.text },
  tabText: { fontSize: 14, color: colors.muted },
  activeTabText: { color: colors.surface },
  picker: { minHeight: 116, gap: 5, backgroundColor: "#F3F4F6", borderRadius: 16 },
  plus: { fontSize: 23, lineHeight: 26 },
  photoActions: { flexDirection: "row", alignItems: "center", gap: 6 },
  photoLabel: { flex: 1 },
  mini: { minHeight: 40, paddingHorizontal: 12, borderRadius: 12, backgroundColor: "#F3F4F6" },
  urlField: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderRadius: 18,
    backgroundColor: "#F3F4F6",
    paddingHorizontal: 12,
  },
  urlInput: {
    flex: 1,
    minHeight: 54,
    color: colors.text,
    fontFamily: fonts.regular,
    fontSize: 14,
  },
  previewCard: { flexDirection: "row", gap: 14, alignItems: "center" },
  thumbnail: {
    width: 64,
    height: 64,
    borderRadius: 16,
    backgroundColor: "#F3F4F6",
  },
  previewText: { flex: 1, gap: 4 },
  linkTitle: {
    fontSize: 15,
    fontFamily: fonts.semibold,
    color: colors.text,
    padding: 0,
    minHeight: 32,
  },
  composeTitle: {
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: 16,
    backgroundColor: colors.background,
  },
});
