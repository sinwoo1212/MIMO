import { normalizeUrl } from './model.ts';

type Payload = { shareType?: string; value?: string };

export function* webLinks(value: string): Generator<{ url: string; start: number; end: number }> {
  const text = value.slice(0, 32_768);
  const trimmed = text.trim();
  for (const match of text.matchAll(/https?:\/\/[^\s<>"“”‘’]+/giu)) {
    const address = trimmed === match[0] ? match[0] : match[0].replace(/[),.\]};!?、。，！？]+$/u, '');
    if (address.length > 8192) continue;
    try {
      yield { url: normalizeUrl(address), start: match.index, end: match.index + address.length };
    } catch { /* Look for the next valid web link. */ }
  }
}

export function isSharingPath(path: string): boolean {
  return /^mimo:\/\/expo-sharing\/?$/i.test(path);
}

export function isCopiedLinkPath(path: string): boolean {
  return /^mimo:\/\/copied-link\/?$/i.test(path);
}

export function parseSharedLink(payloads: Payload[]): string | undefined {
  for (const type of ['url', 'text']) {
    for (const payload of payloads) {
      if (payload.shareType !== type || !payload.value) continue;
      for (const link of webLinks(payload.value)) return link.url;
    }
  }
  return undefined;
}
