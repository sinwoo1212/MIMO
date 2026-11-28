import { Parser } from 'htmlparser2';

export type LinkMetadata = { title?: string; thumbnailUrl?: string };

const platforms: Record<string, string> = {
  'youtube.com': '유튜브',
  'www.youtube.com': '유튜브',
  'm.youtube.com': '유튜브',
  'youtu.be': '유튜브',
  'instagram.com': '인스타그램',
  'www.instagram.com': '인스타그램',
  'naver.me': '네이버',
  'map.naver.com': '네이버지도',
  'm.map.naver.com': '네이버지도',
  'place.map.naver.com': '네이버지도',
  'm.place.naver.com': '네이버지도',
  'map.kakao.com': '카카오맵',
  'place.map.kakao.com': '카카오맵',
  'kko.to': '카카오',
};

const imageDomains = ['ytimg.com', 'cdninstagram.com', 'fbcdn.net', 'pstatic.net', 'kakaocdn.net'];

function publicPreviewUrl(value: string, base?: string) {
  try {
    const url = new URL(value, base);
    return url.protocol === 'https:' && !url.username && !url.password && !url.port ? url : undefined;
  } catch {
    return undefined;
  }
}

export function linkSource(url: URL) {
  return Object.hasOwn(platforms, url.hostname) ? platforms[url.hostname]! : url.hostname;
}

export function isPreviewPage(url: string) {
  const parsed = publicPreviewUrl(url);
  return !!parsed && Object.hasOwn(platforms, parsed.hostname);
}

export function previewThumbnail(value: unknown, base?: string) {
  if (typeof value !== 'string' || !value.trim() || value.length > 2048) return undefined;
  const url = publicPreviewUrl(value.trim(), base);
  if (!url || !imageDomains.some(domain => url.hostname === domain || url.hostname.endsWith(`.${domain}`))) return undefined;
  return url.href;
}

export function readLinkMetadata(html: string, pageUrl: string): LinkMetadata {
  const meta = new Map<string, string>();
  let pageTitle = '';
  let inTitle = false;
  let pastHead = false;
  new Parser({
    onopentag(tag, attrs) {
      if (tag === 'body') pastHead = true;
      if (pastHead) return;
      if (tag === 'title') inTitle = true;
      if (tag === 'meta' && attrs.content) {
        const name = (attrs.property || attrs.name)?.toLowerCase();
        if (name && !meta.has(name)) meta.set(name, attrs.content);
      }
    },
    ontext(text) { if (inTitle && !pastHead) pageTitle += text; },
    onclosetag(tag) {
      if (tag === 'title') inTitle = false;
      if (tag === 'head') pastHead = true;
    },
  }).end(html);

  const title = [meta.get('og:title'), meta.get('twitter:title'), pageTitle]
    .map(value => value?.replace(/\s+/g, ' ').trim().slice(0, 120)).find(Boolean);
  const thumbnailUrl = [meta.get('og:image:secure_url'), meta.get('og:image'), meta.get('twitter:image')]
    .map(value => previewThumbnail(value, pageUrl)).find(Boolean);
  return { title, thumbnailUrl };
}
