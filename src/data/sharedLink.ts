import { normalizeUrl } from './model.ts';

type Payload = { shareType?: string; value?: string };

export function isSharingPath(path: string): boolean {
  return /^mimo:\/\/expo-sharing\/?$/i.test(path);
}

export function parseSharedLink(payloads: Payload[]): string | undefined {
  for (const type of ['url', 'text']) {
    for (const payload of payloads) {
      if (payload.shareType !== type || !payload.value) continue;
      const text = payload.value.slice(0, 32_768).trim();
      const candidates = text.match(/https?:\/\/[^\s<>"“”‘’]+/giu) ?? [];
      for (const match of candidates) {
        const address = text === match ? match : match.replace(/[),.\]};!?、。，！？]+$/u, '');
        if (address.length > 8192) continue;
        try { return normalizeUrl(address); } catch { /* Look for the next valid web link. */ }
      }
    }
  }
  return undefined;
}
