import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { randomUUID } from 'expo-crypto';
import { Image } from 'expo-image';
import { Animated, Easing, FlatList, Keyboard, KeyboardAvoidingView, Modal, PanResponder, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useReducedMotion } from 'react-native-reanimated';
import { AppText, Touch } from '../components/ui';
import { Avatar, SocialStatus } from '../friends/components';
import { useFriends } from '../friends/FriendProvider';
import { colors, fonts } from '../theme';
import { chatService } from './ChatProvider';

const fullHeight = 526;
const keyboardHeight = 426;
const useNativeDriver = Platform.OS !== 'web';

export function NewChatModal({ onClose, onStarted }: { onClose(): void; onStarted(id: string): void }) {
  const social = useFriends();
  const insets = useSafeAreaInsets();
  const reducedMotion = useReducedMotion();
  const [query, setQuery] = useState('');
  const [selection, setSelection] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [keyboard, setKeyboard] = useState(false);
  const [sheetHeight, setSheetHeight] = useState(fullHeight + insets.bottom);
  const [slide] = useState(() => new Animated.Value(1));
  const phase = useRef<'opening' | 'ready' | 'dragging' | 'settling' | 'closing'>('opening');
  const dragStart = useRef(0);
  const requestId = useRef<string | null>(null);
  const pending = useRef(false);
  const mounted = useRef(false);

  useLayoutEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; slide.stopAnimation(); };
  }, [slide]);
  useEffect(() => {
    const show = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', () => setKeyboard(true));
    const hide = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () => setKeyboard(false));
    return () => { show.remove(); hide.remove(); };
  }, []);
  useEffect(() => { void social.refresh(); }, [social.refresh]);

  const animate = useCallback((toValue: number, duration: number, onEnd: () => void) => {
    Animated.timing(slide, {
      toValue, duration: reducedMotion ? 0 : duration, easing: Easing.out(Easing.cubic), useNativeDriver,
    }).start(({ finished }) => { if (finished && mounted.current) onEnd(); });
  }, [reducedMotion, slide]);
  const show = useCallback(() => {
    if (phase.current === 'opening') animate(0, 300, () => { phase.current = 'ready'; });
  }, [animate]);
  const close = useCallback(() => {
    if (pending.current || phase.current === 'closing') return;
    phase.current = 'closing';
    animate(1, 220, () => { Keyboard.dismiss(); onClose(); });
  }, [animate, onClose]);
  const restore = useCallback(() => {
    if (phase.current !== 'dragging') return;
    phase.current = 'settling';
    animate(0, 180, () => { phase.current = 'ready'; });
  }, [animate]);
  const drag = useMemo(() => PanResponder.create({
    onMoveShouldSetPanResponderCapture: (_, { dx, dy }) => {
      if (phase.current !== 'ready' || pending.current || dy <= 6 || dy <= Math.abs(dx)) return false;
      // PanResponder resets dy when it grants the gesture.
      dragStart.current = dy;
      return true;
    },
    onPanResponderGrant: () => { phase.current = 'dragging'; slide.setValue(Math.min(1, dragStart.current / sheetHeight)); },
    onPanResponderMove: (_, { dy }) => {
      if (phase.current === 'dragging') slide.setValue(Math.min(1, Math.max(0, (dragStart.current + dy) / sheetHeight)));
    },
    onPanResponderRelease: (_, { dy, vy }) => {
      if (phase.current !== 'dragging') return;
      const distance = dragStart.current + dy;
      if (distance >= Math.min(120, sheetHeight * 0.3) || (distance >= 16 && vy >= 0.65)) close();
      else restore();
    },
    onPanResponderTerminate: restore,
  }), [close, restore, sheetHeight, slide]);
  const translateY = useMemo(() => Animated.multiply(slide, sheetHeight), [slide, sheetHeight]);
  const dim = useMemo(() => slide.interpolate({ inputRange: [0, 1], outputRange: [0.28, 0] }), [slide]);

  const selected = selection.flatMap(id => {
    const friend = social.friends.find(profile => profile.id === id);
    return friend ? [friend] : [];
  });
  const term = query.trim().normalize('NFC').toLocaleLowerCase();
  const results = social.friends.filter(friend => friend.name.normalize('NFC').toLocaleLowerCase().includes(term));
  const cta = selected.length === 0 ? '채팅 시작하기' : selected.length === 1 ? '개인 채팅 시작하기' : '그룹 채팅 만들기';
  const toggle = (id: string) => {
    if (pending.current || phase.current === 'closing') return;
    requestId.current = null;
    setError('');
    setSelection(current => current.includes(id) ? current.filter(value => value !== id) : [...current, id]);
  };
  const start = async () => {
    if (pending.current || phase.current !== 'ready' || selected.length === 0) return;
    pending.current = true;
    setSubmitting(true);
    setError('');
    Keyboard.dismiss();
    try {
      const ids = selected.map(friend => friend.id);
      const roomId = await chatService.start(ids, requestId.current ??= randomUUID());
      if (mounted.current) onStarted(roomId);
    } catch (cause) {
      if (mounted.current) setError(cause instanceof Error ? cause.message : '채팅방을 열지 못했어요. 다시 시도해주세요.');
    } finally {
      pending.current = false;
      if (mounted.current) setSubmitting(false);
    }
  };

  return <Modal visible transparent animationType="none" statusBarTranslucent navigationBarTranslucent onShow={show} onRequestClose={close}>
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={s.overlay}>
      <Animated.View pointerEvents="none" style={[s.backdrop, { opacity: dim }]} />
      <Pressable style={StyleSheet.absoluteFill} accessibilityRole="button" accessibilityLabel="새 채팅 닫기"
        disabled={submitting} onPress={close} />
      <Animated.View accessibilityViewIsModal onLayout={event => {
        const height = event.nativeEvent.layout.height;
        if (height > 0) setSheetHeight(height);
      }} style={[s.sheet, {
        height: keyboard ? keyboardHeight : fullHeight + insets.bottom,
        paddingBottom: keyboard ? 10 : 11 + insets.bottom,
        transform: [{ translateY }],
      }]}>
        <View style={s.dragArea} {...drag.panHandlers}>
          <View style={s.handle} />
          <View style={s.header}>
            <AppText accessibilityRole="header" weight="bold" style={s.title}>새 채팅</AppText>
            <Touch accessibilityLabel="새 채팅 닫기" disabled={submitting} onPress={close} style={s.close}>
              <Image source={require('../../assets/figma/invite-close.png')} style={s.closeIcon} accessible={false} />
            </Touch>
          </View>
        </View>
        <View style={s.search}>
          <Image source={require('../../assets/figma/chat-search.png')} style={s.searchIcon} accessible={false} />
          <TextInput accessibilityLabel="친구 이름 검색" value={query} onChangeText={setQuery} editable={!submitting}
            placeholder="친구 이름 검색" placeholderTextColor={colors.muted} style={s.input} returnKeyType="search" />
          {!!query && <Touch accessibilityLabel="검색어 지우기" disabled={submitting} onPress={() => setQuery('')}>
            <Image source={require('../../assets/figma/invite-close.png')} style={s.clearIcon} accessible={false} />
          </Touch>}
        </View>
        {!!selected.length && <View style={s.selected}>
          <ScrollView horizontal contentContainerStyle={s.chips} showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled">
            {selected.map(friend => <Touch key={friend.id} accessibilityLabel={`${friend.name} 선택 해제`}
              disabled={submitting} onPress={() => toggle(friend.id)} style={s.chip}>
              <AppText numberOfLines={1} style={s.chipName}>{friend.name}</AppText>
              <Image source={require('../../assets/figma/invite-close.png')} style={s.clearIcon} accessible={false} />
            </Touch>)}
          </ScrollView>
        </View>}
        <FlatList data={results} keyExtractor={friend => friend.id} style={s.list} keyboardShouldPersistTaps="handled"
          ItemSeparatorComponent={() => <View style={selected.length ? s.selectedRowGap : s.rowGap} />}
          ListEmptyComponent={!social.ready || social.error
            ? <SocialStatus {...social} retry={() => { void social.refresh(); }} />
            : <AppText style={s.empty}>{term ? '검색 결과가 없어요' : '아직 추가한 친구가 없어요'}</AppText>}
          renderItem={({ item }) => {
            const checked = selection.includes(item.id);
            return <Touch accessibilityLabel={item.name} accessibilityRole="checkbox" accessibilityState={{ checked, disabled: submitting }}
              disabled={submitting} onPress={() => toggle(item.id)} style={[s.friend, checked && s.checked]}>
              <View style={s.avatarSlot}><Avatar profile={item} /></View>
              <AppText weight="semibold" numberOfLines={1} style={s.friendName}>{item.name}</AppText>
              <Image source={checked ? require('../../assets/figma/chat-circle-selected.png') : require('../../assets/figma/chat-circle.png')}
                style={s.indicator} accessible={false} />
            </Touch>;
          }}
        />
        {!!error && <AppText accessibilityRole="alert" style={s.error}>{error}</AppText>}
        <View style={s.footer}>
          <Pressable testID="start-chat" accessibilityRole="button" disabled={!selected.length || submitting}
            accessibilityState={{ disabled: !selected.length || submitting, busy: submitting }}
            onPress={() => { void start(); }} style={({ pressed }) => [s.cta, !selected.length && s.ctaDisabled, pressed && s.ctaPressed]}>
            <AppText weight="semibold" style={[s.ctaText, !selected.length && s.ctaTextDisabled]}>
              {submitting ? '채팅방 여는 중…' : cta}
            </AppText>
          </Pressable>
        </View>
      </Animated.View>
    </KeyboardAvoidingView>
  </Modal>;
}

const s = StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'flex-end', alignItems: 'center' },
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: colors.black },
  sheet: { width: '100%', maxWidth: 520, maxHeight: '94%', backgroundColor: colors.surface, borderTopLeftRadius: 30, borderTopRightRadius: 30, paddingHorizontal: 24 },
  dragArea: { marginHorizontal: -24, paddingHorizontal: 24, paddingTop: 9 },
  handle: { alignSelf: 'center', width: 36, height: 4, borderRadius: 4, backgroundColor: colors.line },
  header: { marginTop: 7, marginBottom: 8, height: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontSize: 22, lineHeight: 31 },
  close: { marginRight: -6 },
  closeIcon: { width: 24, height: 24 },
  clearIcon: { width: 16, height: 16 },
  search: { height: 48, borderRadius: 20, paddingLeft: 16, backgroundColor: colors.background, flexDirection: 'row', alignItems: 'center', gap: 10 },
  searchIcon: { width: 20, height: 20 },
  input: { flex: 1, height: '100%', paddingVertical: 0, color: colors.text, fontFamily: fonts.regular, fontSize: 14 },
  selected: { height: 36, marginTop: 12 },
  chips: { gap: 8 },
  chip: { flexDirection: 'row', justifyContent: 'space-between', gap: 20, paddingLeft: 12, paddingRight: 13, minWidth: 88, minHeight: 36 },
  chipName: { maxWidth: 112 },
  list: { flex: 1, minHeight: 0, marginTop: 12 },
  friend: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-start', minHeight: 64, paddingLeft: 12, paddingRight: 16, gap: 2, borderRadius: 18 },
  rowGap: { height: 10 },
  selectedRowGap: { height: 4 },
  avatarSlot: { width: 58, alignItems: 'center' },
  checked: { backgroundColor: '#F4F4F4' },
  friendName: { flex: 1, fontSize: 16, lineHeight: 22 },
  indicator: { width: 24, height: 24 },
  empty: { color: colors.muted, marginTop: 32, textAlign: 'center' },
  error: { color: colors.error, marginVertical: 5 },
  footer: { flexShrink: 0, borderTopWidth: 1, borderColor: colors.line, paddingTop: 9 },
  cta: { height: 54, backgroundColor: colors.text, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  ctaDisabled: { backgroundColor: '#E8E9ED' },
  ctaPressed: { opacity: 0.7 },
  ctaText: { fontSize: 16, color: colors.surface },
  ctaTextDisabled: { color: '#626873' },
});
