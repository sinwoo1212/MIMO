import { normalizeUrl } from './model.ts';
import { isNaverFallbackTitle, isNaverPreviewPage } from './linkMetadata.ts';
import { productSource, sharedProductTitle } from './productPreview.ts';

type Payload = { shareType?: string; value?: string; mimeType?: string };
type ImportedLink = { url: string; title?: string };
const addressSuffix = /(?:^|\s)(?:[가-힣]+(?:특별자치시|특별자치도|특별시|광역시|도|시|군|구|읍|면|동|리)\s+)*[가-힣0-9·.]+(?:대로|로|길)\s+\d+(?:-\d+)?(?:\s.*)?$/u;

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

function naverSharedTitle(value: string, url: string) {
  const link = [...webLinks(value)].find(item => item.url === url);
  if (!link) return undefined;
  for (const line of value.slice(0, link.start).split(/\r\n|[\n\r\u2028\u2029]/u)) {
    const name = line.replace(/^\s*\[네이버\s*(?:지도|맵|플레이스|블로그|뉴스)?\]\s*/u, '')
      .replace(/\s*[:|–—-]\s*네이버(?:\s*(?:지도|플레이스))?\s*$/u, '')
      .replace(/[\s\u001c-\u001f]+/gu, ' ').trim()
      .replace(/[(（]\s*$/u, '').trim()
      .replace(addressSuffix, '').trim()
      .slice(0, 120).trimEnd();
    if (name && !isNaverFallbackTitle(url, name) && !/https?:\/\//iu.test(name)) return name;
  }
  return undefined;
}

export function parseSharedLink(payloads: Payload[]): ImportedLink | undefined {
  for (const type of ['url', 'text']) {
    for (const payload of payloads) {
      if (payload.shareType !== type || !payload.value) continue;
      const url = webLinks(payload.value).next().value?.url;
      if (!url) continue;
      const page = new URL(url);
      if (productSource(page)) {
        const text = [payload, ...payloads.filter(item => item !== payload && item.shareType === 'text')];
        const title = text.flatMap(item => {
          const link = [...webLinks(item.value ?? '')].find(match => match.url === url);
          return link ? item.value!.slice(0, link.start).split(/\r?\n/) : [];
        }).map(line => sharedProductTitle(line.trim().replace(/\($/, ''), page)).find(Boolean);
        return title ? { url, title } : { url };
      }
      if (!isNaverPreviewPage(url)) return { url };
      const title = naverSharedTitle(payload.value, url) ?? payloads
        .filter(item => item !== payload && item.shareType === 'text' && item.value)
        .map(item => naverSharedTitle(item.value!, url))
        .find(Boolean);
      return title ? { url, title } : { url };
    }
  }
  return undefined;
}

export function classifySharedContent(payloads: Payload[]) {
  const image = payloads.find(item => item.shareType === 'image' || item.mimeType?.toLowerCase().startsWith('image/'));
  if (image) return { kind: 'photo' as const, uri: image.value };
  const link = parseSharedLink(payloads);
  return link ? { kind: 'link' as const, ...link } : undefined;
}
