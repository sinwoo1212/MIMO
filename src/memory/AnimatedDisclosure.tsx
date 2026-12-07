import { useEffect, useState, type PropsWithChildren } from 'react';
import { View } from 'react-native';
import Animated, { Easing, ReduceMotion, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

/** Keep measured children mounted so interruption reverses the current height. */
export function AnimatedDisclosure({ open, children, order = 0 }: PropsWithChildren<{ open: boolean; order?: number }>) {
  const [height, setHeight] = useState(0);
  const size = useSharedValue(0);
  const progress = useSharedValue(0);
  useEffect(() => {
    const config = { duration: 300, easing: Easing.inOut(Easing.cubic), reduceMotion: ReduceMotion.System };
    size.value = withTiming(open ? height : 0, config);
    progress.value = withTiming(open ? 1 : 0, config);
  }, [open, height, size, progress]);
  const frame = useAnimatedStyle(() => ({ height: size.value }));
  const body = useAnimatedStyle(() => {
    const start = Math.min(order * 0.06, 0.35);
    const p = Math.max(0, Math.min(1, (progress.value - start) / (1 - start)));
    return { opacity: p, transform: [{ translateY: -8 * (1 - p) }] };
  });
  return <Animated.View style={[{ overflow: 'hidden' }, frame]} pointerEvents={open ? 'auto' : 'none'}
    accessibilityElementsHidden={!open} importantForAccessibility={open ? 'auto' : 'no-hide-descendants'}>
    <Animated.View style={[{ position: 'absolute', top: 0, left: 0, right: 0 }, body]}>
      <View onLayout={event => setHeight(event.nativeEvent.layout.height)}>{children}</View>
    </Animated.View>
  </Animated.View>;
}
