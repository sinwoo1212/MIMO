import { openURL } from 'expo-linking';
import { Platform } from 'react-native';

export async function kakaoRedirect() {
  if (Platform.OS === 'web') {
    return new URL('/auth/callback', window.location.origin).href;
  }

  // Supabase uses Web Crypto to generate and hash the PKCE verifier.
  const crypto = globalThis.crypto ?? {};
  if (!globalThis.crypto?.getRandomValues || !globalThis.crypto.subtle?.digest) {
    const { CryptoDigestAlgorithm, digest, getRandomValues } = await import('expo-crypto');
    if (!globalThis.crypto?.getRandomValues) {
      Object.defineProperty(crypto, 'getRandomValues', { value: getRandomValues });
    }
    if (!globalThis.crypto?.subtle?.digest) {
      const subtle = globalThis.crypto?.subtle ?? {};
      Object.defineProperty(subtle, 'digest', {
        value(algorithm: string, data: BufferSource) {
          if (algorithm !== 'SHA-256') throw new Error('Unsupported digest algorithm');
          return digest(CryptoDigestAlgorithm.SHA256, data);
        },
      });
      if (!globalThis.crypto?.subtle) Object.defineProperty(crypto, 'subtle', { value: subtle });
    }
    if (!globalThis.crypto) Object.defineProperty(globalThis, 'crypto', { value: crypto });
  }
  return 'mimo://auth/callback';
}

export function openKakaoLogin(url: string) {
  if (Platform.OS === 'web') {
    window.location.assign(url);
    return Promise.resolve();
  }
  return openURL(url);
}
