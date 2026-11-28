import { fromByteArray } from 'base64-js';
import { CryptoDigestAlgorithm, digest, getRandomValues } from 'expo-crypto';
import 'fast-text-encoding';

export function installAuthCrypto() {
  // Supabase uses Web Crypto for PKCE. Fill the missing pieces on native.
  const crypto: Partial<Crypto> = globalThis.crypto ?? {};
  if (typeof crypto.getRandomValues !== 'function') {
    Object.defineProperty(crypto, 'getRandomValues', { value: getRandomValues });
  }
  if (typeof crypto.subtle?.digest !== 'function') {
    Object.defineProperty(crypto, 'subtle', {
      value: {
        digest(algorithm: AlgorithmIdentifier, data: BufferSource) {
          if (algorithm !== 'SHA-256') throw new Error('Unsupported PKCE digest');
          return digest(CryptoDigestAlgorithm.SHA256, data);
        },
      },
    });
  }
  if (!globalThis.crypto) Object.defineProperty(globalThis, 'crypto', { value: crypto });
  if (typeof globalThis.btoa !== 'function') {
    globalThis.btoa = value => fromByteArray(Uint8Array.from(value, character => {
      const byte = character.charCodeAt(0);
      if (byte > 255) throw new DOMException('Invalid Base64 character', 'InvalidCharacterError');
      return byte;
    }));
  }
}
