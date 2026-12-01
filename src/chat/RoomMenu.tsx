import { useCallback, useEffect, useRef, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Animated, { cancelAnimation, Easing, runOnJS, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import { AppText, Touch } from '../components/ui';
import { Avatar } from '../friends/components';
import type { FriendProfile } from '../friends/types';
import { colors } from '../theme';
import { ChatAvatar } from './ChatAvatar';
import { chatTitle } from './model';
import type { Chat } from './types';

type Props = {
  peer?: FriendProfile;
  group?: Extract<Chat, { kind: 'group' }>;
  onClose(): void;
  onLinks(): void;
  onLeave(): Promise<void>;
  onLeft(): void;
};

// Mounted until the closing animation finishes; the native Modal owns Android back.
export function RoomMenu({ peer, group, onClose, onLinks, onLeave, onLeft }: Props) {
  const { width } = useWindowDimensions();
  const panelWidth = Math.min(width * 0.8, 400);
  const progress = useSharedValue(0);
  const reducedMotion = useReducedMotion();
  const closing = useRef(false);
  const busy = useRef(false);
  const mounted = useRef(true);
  const [opening, setOpening] = useState(true);
  const [confirm, setConfirm] = useState(false);
  const [profile, setProfile] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; cancelAnimation(progress); };
  }, [progress]);
  const opened = useCallback(() => { if (mounted.current) setOpening(false); }, []);
  const finish = (action?: () => void) => {
    if (!mounted.current) return;
    onClose();
    action?.();
  };
  const close = (action?: () => void) => {
    if (closing.current || busy.current) return;
    closing.current = true;
    setOpening(true);
    const complete = () => finish(action);
    progress.value = withTiming(0, { duration: reducedMotion ? 0 : 260, easing: Easing.out(Easing.cubic) }, done => {
      if (done) runOnJS(complete)();
    });
  };
  const back = () => {
    if (busy.current) return;
    if (confirm) { setConfirm(false); setError(''); }
    else if (profile) setProfile(false);
    else close();
  };
  const leave = async () => {
    if (busy.current || closing.current) return;
    busy.current = true; setLeaving(true); setError('');
    try {
      await onLeave();
      if (!mounted.current) return;
      busy.current = false;
      setConfirm(false);
      close(onLeft);
    } catch (cause) {
      if (mounted.current) {
        setError(cause instanceof Error ? cause.message : '채팅방을 나가지 못했어요. 다시 시도해주세요.');
        setLeaving(false);
      }
    } finally { busy.current = false; }
  };
  const panelStyle = useAnimatedStyle(() => ({ transform: [{ translateX: (1 - progress.value) * panelWidth }] }));
  const backdropStyle = useAnimatedStyle(() => ({ opacity: progress.value * 0.3 }));
  return <Modal transparent visible animationType="none" statusBarTranslucent navigationBarTranslucent onRequestClose={back}
    onShow={() => {
      if (closing.current) return;
      progress.value = withTiming(1, { duration: reducedMotion ? 0 : 280, easing: Easing.out(Easing.cubic) }, done => {
        if (done) runOnJS(opened)();
      });
    }}>
    <View style={s.overlay}>
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, s.backdrop, backdropStyle]} />
      <Pressable accessibilityRole="button" accessibilityLabel="채팅방 메뉴 닫기" accessibilityElementsHidden={confirm}
        importantForAccessibility={confirm ? 'no-hide-descendants' : 'yes'} style={StyleSheet.absoluteFill} onPress={() => close()} />
      <Animated.View accessibilityViewIsModal accessibilityElementsHidden={confirm} importantForAccessibility={confirm ? 'no-hide-descendants' : 'yes'}
        style={[s.panel, { width: panelWidth }, panelStyle]}>
        <SafeAreaView style={s.safe} edges={['top', 'right', 'bottom']}>
          <View style={s.header}>
            <AppText weight="bold" style={s.title}>{profile ? '프로필' : '채팅방 설정'}</AppText>
            <Touch accessibilityLabel={profile ? '채팅방 설정으로 돌아가기' : '채팅방 메뉴 닫기'} onPress={back} style={s.close}>
              <AppText style={s.closeText}>{profile ? '‹' : '×'}</AppText>
            </Touch>
          </View>
          <ScrollView style={{ flex: 1 }} contentContainerStyle={s.content}>
            <View style={s.person}>
              {group ? <ChatAvatar chat={group} /> : peer && <Avatar profile={peer} size={52} />}
              <View style={{ flex: 1, gap: 4 }}>
                <AppText weight="semibold">{group ? chatTitle(group) : peer?.name ?? '개인 채팅'}</AppText>
                {profile && peer && <AppText style={s.hint}>@{peer.username}</AppText>}
              </View>
            </View>
            {!profile && <>
              <View style={s.notification}>
                <View style={s.row}>
                  <AppText>채팅방 알림</AppText>
                  <View accessible accessibilityRole="switch" accessibilityLabel="채팅방 알림, 지원 준비 중"
                    accessibilityState={{ disabled: true }} style={s.switch}><View style={s.knob} /></View>
                </View>
                <AppText style={s.hint}>채팅방별 알림 설정은 아직 지원하지 않아요.</AppText>
              </View>
              {!group && <Touch disabled={opening || !peer} accessibilityLabel="프로필 보기" style={s.row} onPress={() => setProfile(true)}>
                <AppText>프로필 보기</AppText><AppText style={s.chevron}>›</AppText>
              </Touch>}
              <Touch disabled={opening} accessibilityLabel="공유한 링크 모아보기" style={s.row} onPress={() => close(onLinks)}>
                <AppText>공유한 링크 모아보기</AppText><AppText style={s.chevron}>›</AppText>
              </Touch>
            </>}
          </ScrollView>
          <Touch disabled={opening} accessibilityLabel="채팅방 나가기" style={s.leave} onPress={() => { setError(''); setConfirm(true); }}>
            <AppText weight="medium" style={{ color: '#B72236' }}>채팅방 나가기</AppText>
          </Touch>
        </SafeAreaView>
      </Animated.View>
      {confirm && <View style={s.confirmOverlay} accessibilityViewIsModal>
        <Pressable style={StyleSheet.absoluteFill} accessibilityRole="button" accessibilityLabel="나가기 취소" disabled={leaving} onPress={back} />
        <View style={s.dialog}>
          <AppText accessibilityRole="header" weight="bold" style={s.question}>채팅방에서 나갈까요?</AppText>
          <AppText style={s.explanation}>{group ? '채팅 목록에서 사라지고 이 방의 메시지를 더 이상 받을 수 없어요.' : '내 채팅 목록에서 숨겨져요. 대화는 보존되며 새 메시지를 주고받으면 다시 표시돼요.'}</AppText>
          {!!error && <AppText accessibilityRole="alert" style={{ color: colors.error }}>{error}</AppText>}
          <View style={s.actions}>
            <Touch disabled={leaving} onPress={back} style={[s.action, { backgroundColor: colors.background }]}><AppText weight="medium">취소</AppText></Touch>
            <Touch disabled={leaving} accessibilityLabel="나가기 확인" onPress={() => { void leave(); }} style={[s.action, { backgroundColor: '#B72236' }]}>
              <AppText weight="semibold" style={{ color: colors.surface }}>{leaving ? '나가는 중…' : '나가기'}</AppText>
            </Touch>
          </View>
        </View>
      </View>}
    </View>
  </Modal>;
}

const s = StyleSheet.create({
  overlay: { flex: 1, alignItems: 'flex-end' }, backdrop: { backgroundColor: '#000' },
  panel: { height: '100%', backgroundColor: colors.surface }, safe: { flex: 1, paddingHorizontal: 24 },
  header: { minHeight: 88, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  title: { fontSize: 18, flexShrink: 1 }, close: { borderRadius: 24, backgroundColor: colors.background },
  closeText: { fontSize: 24, lineHeight: 28, color: colors.muted }, content: { paddingBottom: 24 },
  person: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16, borderRadius: 20, backgroundColor: colors.background, marginBottom: 24 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, minHeight: 56, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.line },
  notification: { borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.line, paddingBottom: 10 },
  hint: { fontSize: 11, lineHeight: 16, color: colors.muted }, chevron: { fontSize: 24, lineHeight: 28 },
  switch: { width: 46, height: 28, borderRadius: 20, backgroundColor: colors.line, padding: 4 },
  knob: { width: 20, height: 20, borderRadius: 10, backgroundColor: colors.surface },
  leave: { minHeight: 52, marginBottom: 24, marginTop: 12, borderRadius: 18, backgroundColor: '#FFF1F3' },
  confirmOverlay: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,0.3)', justifyContent: 'center', alignItems: 'center', padding: 24 },
  dialog: { width: '100%', maxWidth: 336, borderRadius: 24, backgroundColor: colors.surface, padding: 20, gap: 16 },
  question: { textAlign: 'center', fontSize: 18, lineHeight: 26 }, explanation: { fontSize: 12, lineHeight: 18, color: colors.muted, textAlign: 'center' },
  actions: { flexDirection: 'row', gap: 8 }, action: { flex: 1, minHeight: 48, borderRadius: 18 },
});
