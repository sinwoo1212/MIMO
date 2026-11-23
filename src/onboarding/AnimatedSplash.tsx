import { useCallback, useEffect, useRef, useState } from 'react';
import { Image } from 'expo-image';
import * as NativeSplash from 'expo-splash-screen';
import { AppState, StatusBar, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Animated, { cancelAnimation, Easing, runOnJS, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withSequence, withTiming } from 'react-native-reanimated';
import { onboardingAssets } from './assets';

export function AnimatedSplash({ prepared, onComplete }: { prepared: boolean; onComplete(): void }) {
  const reducedMotion = useReducedMotion();
  const progress = useSharedValue(0);
  const [laidOut, setLaidOut] = useState(false);
  const [imageLoaded, setImageLoaded] = useState(false);
  const [nativeHidden, setNativeHidden] = useState(false);
  const completed = useRef(false);
  const callback = useRef(onComplete);
  callback.current = onComplete;
  const finish = useCallback(() => {
    if (completed.current) return;
    completed.current = true;
    callback.current();
  }, []);
  useEffect(() => {
    if (!laidOut) return;
    let mounted = true;
    NativeSplash.hideAsync().then(() => { if (mounted) setNativeHidden(true); }).catch(() => { if (mounted) setNativeHidden(true); });
    return () => { mounted = false; };
  }, [laidOut]);
  useEffect(() => {
    if (!prepared || !imageLoaded || !nativeHidden || completed.current) return;
    if (reducedMotion) { progress.value = 1; finish(); return; }
    progress.value = withSequence(
      withDelay(150, withTiming(1, { duration: 1300, easing: Easing.inOut(Easing.cubic) })),
      withDelay(200, withTiming(1, { duration: 0 }, done => { if (done) runOnJS(finish)(); })),
    );
    const listener = AppState.addEventListener('change', state => {
      if (state !== 'active') { cancelAnimation(progress); progress.value = 1; finish(); }
    });
    return () => { listener.remove(); cancelAnimation(progress); };
  }, [prepared, imageLoaded, nativeHidden, reducedMotion, progress, finish]);
  const maskStyle = useAnimatedStyle(() => ({ width: progress.value * 175 }));
  return <SafeAreaView style={s.screen} onLayout={() => setLaidOut(true)}>
    <StatusBar barStyle="light-content" />
    <View accessible accessibilityLabel="mimo. 시작 중" style={s.logo}>
      <Animated.View style={[s.mask, maskStyle]}>
        <Image source={onboardingAssets.splashLogo} style={s.image} contentFit="contain" onLoad={() => setImageLoaded(true)} />
      </Animated.View>
    </View>
  </SafeAreaView>;
}
const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#000000', alignItems: 'center', justifyContent: 'center' },
  // Original export includes the strokes that extend beyond the Figma frame.
  logo: { width: 175, height: 48 },
  mask: { height: 48, overflow: 'hidden' },
  image: { width: 175, height: 48 },
});
