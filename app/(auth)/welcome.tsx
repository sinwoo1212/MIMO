import { useCallback, useRef, useState } from 'react';
import { Image } from 'expo-image';
import { router, useFocusEffect } from 'expo-router';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';
import { AppText } from '../../src/components/ui';
import { AuthButton, useStatusBar } from '../../src/auth/components';
import { onboardingAssets } from '../../src/onboarding/assets';
import { useSequence } from '../../src/onboarding/useSequence';

export default function Welcome() {
  useStatusBar(true);
  const [layout, setLayout] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const sequence = useSequence('copy', layout && loaded);
  const locked = useRef(false);
  useFocusEffect(useCallback(() => { locked.current = false; }, []));
  const copyStyle = useAnimatedStyle(() => ({ opacity: sequence.message.value }));
  const actionStyle = useAnimatedStyle(() => ({ opacity: sequence.actions.value }));
  function start() { if (!locked.current) { locked.current = true; router.push('/introduction'); } }
  return <SafeAreaView style={s.screen} onLayout={() => setLayout(true)}>
    <ScrollView style={{ flex: 1 }} contentContainerStyle={s.brand}>
      <View style={s.logoSlot} accessible accessibilityLabel="mimo.">
        <Image source={onboardingAssets.welcomeLogo} contentFit="contain" style={{ width: 282, height: 106 }} onLoad={() => setLoaded(true)} />
      </View>
      <Animated.View style={copyStyle} accessibilityElementsHidden={!sequence.messageReady} importantForAccessibility={sequence.messageReady ? 'auto' : 'no-hide-descendants'}>
        <AppText weight="semibold" style={s.copy}>{'우리의 기억을\n한 곳에 모아'}</AppText>
      </Animated.View>
    </ScrollView>
    <Animated.View style={[s.actions, actionStyle]} pointerEvents={sequence.actionsReady ? 'auto' : 'none'} accessibilityElementsHidden={!sequence.actionsReady} importantForAccessibility={sequence.actionsReady ? 'auto' : 'no-hide-descendants'}>
      <AuthButton title="시작하기" variant="welcome" disabled={!sequence.actionsReady} onPress={start} />
    </Animated.View>
  </SafeAreaView>;
}
const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#000000' },
  brand: { flexGrow: 1, justifyContent: 'center', alignItems: 'center', gap: 26, paddingHorizontal: 24, paddingVertical: 18 },
  logoSlot: { width: '100%', maxWidth: 352, height: 184.8, alignItems: 'center', justifyContent: 'center' },
  copy: { fontSize: 32, lineHeight: 43, letterSpacing: -0.8, color: '#FFFFFF', textAlign: 'center' },
  actions: { paddingHorizontal: 24, paddingTop: 8, paddingBottom: 24 },
});
