import { useRef, useState, type PropsWithChildren } from 'react';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Animated, { useAnimatedStyle, type SharedValue } from 'react-native-reanimated';
import { AppText } from '../../src/components/ui';
import { AuthButton, BrandLogo, RequestMessage, useStatusBar } from '../../src/auth/components';
import { useAuth } from '../../src/auth/AuthProvider';
import { onboardingAssets } from '../../src/onboarding/assets';
import { useSequence } from '../../src/onboarding/useSequence';
import { colors } from '../../src/theme';

function Card({ progress, children, dark, visible }: PropsWithChildren<{ progress: SharedValue<number>; dark?: string; visible?: boolean }>) {
  const animated = useAnimatedStyle(() => ({ opacity: progress.value, transform: [{ translateY: (1 - progress.value) * 32 }] }));
  return <Animated.View accessibilityElementsHidden={!visible} importantForAccessibility={visible ? 'auto' : 'no-hide-descendants'} style={[s.card, dark ? { backgroundColor: dark, minHeight: 136, justifyContent: 'center', paddingHorizontal: 16 } : { minHeight: 194 }, animated]}>{children}</Animated.View>;
}
export default function Introduction() {
  useStatusBar(false);
  const auth = useAuth();
  const [layout, setLayout] = useState(false);
  const [cafeLoaded, setCafeLoaded] = useState(false), [beachLoaded, setBeachLoaded] = useState(false);
  const sequence = useSequence('cards', layout && cafeLoaded && beachLoaded, auth.introPlayed, auth.markIntroPlayed);
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const locked = useRef(false);
  const copyStyle = useAnimatedStyle(() => ({ opacity: sequence.message.value }));
  const actionStyle = useAnimatedStyle(() => ({ opacity: sequence.actions.value }));
  async function proceed(kakao: boolean) {
    if (locked.current) return;
    locked.current = true; setBusy(true); setError('');
    try {
      await auth.completeOnboarding();
      if (kakao) { auth.acceptSession(await auth.service.startKakao()); router.replace('/home'); }
      else router.navigate('/login');
    } catch (cause) { setError(cause instanceof Error ? cause.message : '다시 시도해주세요.'); }
    finally { setBusy(false); locked.current = false; }
  }
  return <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }} onLayout={() => setLayout(true)}>
    <ScrollView contentContainerStyle={s.page}>
      <View style={s.body}>
        <View style={{ alignItems: 'center' }}><BrandLogo /></View>
        <View style={s.grid}>
          <View style={s.column}>
            <Card progress={sequence.cards[0]} visible={sequence.readyCards[0]}><AppText weight="bold" style={s.cardText}>{'마음에 든 장소\n바로 저장'}</AppText><Image source={onboardingAssets.cafe} style={s.photo} contentFit="cover" onLoad={() => setCafeLoaded(true)} /></Card>
            <Card progress={sequence.cards[2]} visible={sequence.readyCards[2]} dark="#3E3E3E"><AppText weight="bold" style={[s.cardText, s.white]}>{'흩어진 장소도\n쉽게 모으기'}</AppText></Card>
          </View>
          <View style={s.column}>
            <Card progress={sequence.cards[1]} visible={sequence.readyCards[1]} dark="#313131"><AppText weight="bold" style={[s.cardText, s.white]}>{'가고 싶은 곳을\n쉽게 공유'}</AppText></Card>
            <Card progress={sequence.cards[3]} visible={sequence.readyCards[3]}><Image source={onboardingAssets.beach} style={s.photo} contentFit="cover" onLoad={() => setBeachLoaded(true)} /><AppText weight="bold" style={s.cardText}>{'함께한 추억을\n차곡차곡'}</AppText></Card>
          </View>
        </View>
        <Animated.View style={[{ paddingTop: 4 }, copyStyle]} accessibilityElementsHidden={!sequence.messageReady} importantForAccessibility={sequence.messageReady ? 'auto' : 'no-hide-descendants'}>
          <AppText weight="bold" style={s.copy}>{'좋아하는 걸 모으면,\n우리의 다음이 되니까.'}</AppText>
        </Animated.View>
      </View>
      <Animated.View style={[s.actions, actionStyle]} pointerEvents={sequence.actionsReady ? 'auto' : 'none'} accessibilityElementsHidden={!sequence.actionsReady} importantForAccessibility={sequence.actionsReady ? 'auto' : 'no-hide-descendants'}>
        <RequestMessage>{error}</RequestMessage>
        <AuthButton title="로그인" onPress={() => proceed(false)} disabled={!sequence.actionsReady || busy} />
        <AuthButton title="카카오로 시작하기" variant="kakao" onPress={() => proceed(true)} disabled={!sequence.actionsReady || busy} busy={busy} />
        <AppText style={s.terms}>계속하면 서비스 이용약관 및 개인정보 처리방침에 동의해요.</AppText>
      </Animated.View>
    </ScrollView>
  </SafeAreaView>;
}
const s = StyleSheet.create({
  page: { flexGrow: 1, justifyContent: 'space-between' },
  body: { paddingHorizontal: 24, paddingTop: 24, paddingBottom: 20, gap: 28 },
  grid: { flexDirection: 'row', gap: 14, paddingVertical: 16, minHeight: 376, alignItems: 'center' },
  column: { flex: 1, gap: 14 },
  card: { backgroundColor: colors.surface, padding: 14, gap: 10, borderRadius: 26, boxShadow: '0px 3px 6px rgba(0,0,0,0.05)' },
  cardText: { fontSize: 18, lineHeight: 25 },
  white: { color: colors.surface },
  photo: { height: 106, width: '100%', borderRadius: 16 },
  copy: { fontSize: 27, lineHeight: 38, textAlign: 'center' },
  actions: { paddingTop: 12, paddingBottom: 8, paddingHorizontal: 24, gap: 12 },
  terms: { textAlign: 'center', fontSize: 10, lineHeight: 16, color: '#61656E' },
});
