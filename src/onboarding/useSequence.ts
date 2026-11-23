import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { useNavigation } from 'expo-router';
import { cancelAnimation, Easing, runOnJS, useReducedMotion, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';

export function useSequence(kind: 'copy' | 'cards', active: boolean, alreadyPlayed = false, onComplete?: () => void) {
  const reduced = useReducedMotion();
  const initial = alreadyPlayed || reduced ? 1 : 0;
  const c0 = useSharedValue(initial), c1 = useSharedValue(initial), c2 = useSharedValue(initial), c3 = useSharedValue(initial);
  const message = useSharedValue(initial), actions = useSharedValue(initial);
  const [messageReady, setMessageReady] = useState(!!initial);
  const [actionsReady, setActionsReady] = useState(!!initial);
  const [readyCards, setReadyCards] = useState([!!initial, !!initial, !!initial, !!initial]);
  const revealCard = useCallback((index: number) => setReadyCards(previous => previous.map((ready, i) => ready || i === index)), []);
  const navigation = useNavigation();
  const completeRef = useRef(onComplete);
  completeRef.current = onComplete;
  const played = useRef(alreadyPlayed || reduced);
  const done = useCallback(() => { played.current = true; setActionsReady(true); completeRef.current?.(); }, []);
  const settle = useCallback(() => {
    for (const value of [c0, c1, c2, c3, message, actions]) { cancelAnimation(value); value.value = 1; }
    setReadyCards([true, true, true, true]); setMessageReady(true); done();
  }, [c0, c1, c2, c3, message, actions, done]);
  // Listen for an actual navigation blur; effect cleanup alone also runs during
  // Strict Mode's rehearsal and must not mark an unseen animation as completed.
  useEffect(() => navigation.addListener('blur', settle), [navigation, settle]);
  useEffect(() => {
    if (!active) return;
    if (played.current || reduced || alreadyPlayed) { settle(); return; }
    const fade = { duration: 450, easing: Easing.out(Easing.cubic) };
    const revealCopy = () => {
      'worklet';
      message.value = withDelay(120, withTiming(1, fade, finished => { if (finished) runOnJS(setMessageReady)(true); }));
      actions.value = withDelay(300, withTiming(1, { duration: 400, easing: Easing.out(Easing.cubic) }, finished => { if (finished) runOnJS(done)(); }));
    };
    if (kind === 'copy') {
      revealCopy();
    } else {
      const config = { duration: 500, easing: Easing.out(Easing.cubic) };
      c0.value = withDelay(150, withTiming(1, config, finished => { if (finished) runOnJS(revealCard)(0); }));
      c1.value = withDelay(280, withTiming(1, config, finished => { if (finished) runOnJS(revealCard)(1); }));
      c2.value = withDelay(410, withTiming(1, config, finished => { if (finished) runOnJS(revealCard)(2); }));
      c3.value = withDelay(540, withTiming(1, config, finished => { if (finished) { runOnJS(revealCard)(3); revealCopy(); } }));
    }
    // Resume at the completed state if the app was interrupted, never stuck hidden.
    const listener = AppState.addEventListener('change', state => { if (state !== 'active') settle(); });
    return () => {
      listener.remove();
      for (const value of [c0, c1, c2, c3, message, actions]) cancelAnimation(value);
    };
  }, [active, alreadyPlayed, reduced, kind, c0, c1, c2, c3, message, actions, done, settle, revealCard]);
  return { cards: [c0, c1, c2, c3] as const, readyCards, message, actions, messageReady, actionsReady };
}
