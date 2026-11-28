import { NativeModules, Platform, Share } from 'react-native';
import { copyText } from '../friends/clipboard';

type KakaoShareModule = { open(text: string): Promise<boolean> };

export async function shareToKakao(text: string): Promise<'opened' | 'chooser' | 'copied' | 'cancelled'> {
  if (Platform.OS === 'android') {
    const kakao = NativeModules.MimoKakaoShare as KakaoShareModule | undefined;
    if (kakao && await kakao.open(text)) return 'opened';
  }
  if (Platform.OS !== 'web') {
    const result = await Share.share({ message: text });
    return result.action === Share.dismissedAction ? 'cancelled' : 'chooser';
  }
  if (!navigator.share) {
    await copyText(text);
    return 'copied';
  }
  try {
    await navigator.share({ text });
    return 'chooser';
  } catch (cause) {
    if (cause instanceof Error && cause.name === 'AbortError') return 'cancelled';
    throw cause;
  }
}
