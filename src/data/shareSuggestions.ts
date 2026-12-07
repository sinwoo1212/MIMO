import { shareTags, type ShareTag } from './linkTags.ts';
import { productSource } from './productPreview.ts';

export type ShareSubject = 'product' | 'place' | 'content';
export const shareSubjects = ['product', 'place', 'content'] as const;
const tags: Record<ShareSubject, ShareTag> = { product: shareTags[0], place: shareTags[1], content: shareTags[2] };
const keywords: Record<ShareSubject, RegExp> = {
  product: /상품|제품|쇼핑|장바구니|구매|판매|₩|\d[\d,]*\s*원|\b(?:product|shopping|buy now)\b/gi,
  place: /카페|맛집|식당|베이커리|음식점|레스토랑|호텔|펜션|전시장|박물관|여행지|공원|\b(?:restaurant|cafe|hotel)\b/gi,
  content: /영상|블로그|기사|뉴스|웹툰|방송|팟캐스트|\b(?:video|article|podcast)\b/gi,
};

function subjectFromText(title = '', description = ''): ShareSubject | undefined {
  const matches = (text: string, pattern: RegExp) => new Set(text.toLowerCase().match(pattern)).size;
  const ranked = (Object.keys(keywords) as ShareSubject[]).map(subject => ({
    subject, score: 2 * matches(title, keywords[subject]) + matches(description, keywords[subject]),
  })).sort((a, b) => b.score - a.score);
  const best = ranked[0];
  return best && best.score > (ranked[1]?.score ?? 0) ? best.subject : undefined;
}

export type LinkSuggestionMetadata = {
  title?: string; thumbnailUrl?: string; resolvedUrl?: string; description?: string; pageType?: string;
};

export function suggestLinkTag(address: string, metadata?: LinkSuggestionMetadata): ShareTag | undefined {
  let page = new URL(address);
  try { if (metadata?.resolvedUrl) page = new URL(metadata.resolvedUrl); } catch { /* Use the original link. */ }
  const host = page.hostname.toLowerCase();
  if (productSource(page)) return tags.product;
  if (['map.naver.com', 'm.map.naver.com', 'place.map.naver.com', 'm.place.naver.com', 'pcmap.place.naver.com',
    'map.kakao.com', 'place.kakao.com', 'kko.to', 'maps.app.goo.gl', 'maps.google.com'].includes(host) ||
    ((host === 'www.google.com' || host === 'google.com') && /^\/maps(?:\/|$)/.test(page.pathname))) return tags.place;
  if (['youtu.be', 'youtube.com', 'instagram.com', 'tiktok.com', 'blog.naver.com', 'm.blog.naver.com',
    'news.naver.com', 'n.news.naver.com', 'vimeo.com', 'tistory.com', 'brunch.co.kr'].some(domain =>
    host === domain || host.endsWith(`.${domain}`))) return tags.content;

  const type = metadata?.pageType?.toLowerCase();
  if (type === 'product') return tags.product;
  if (type === 'place' || type === 'restaurant') return tags.place;
  if (type === 'article' || type?.startsWith('video')) return tags.content;
  if (host === 'naver.me') {
    let imageHost = '';
    try { if (metadata?.thumbnailUrl) imageHost = new URL(metadata.thumbnailUrl).hostname; } catch { /* Ignore invalid thumbnails. */ }
    if (imageHost === 'shop-phinf.pstatic.net' || imageHost === 'shopping-phinf.pstatic.net') return tags.product;
    if (/^(?:[a-z0-9-]+-)?phinf\.pstatic\.net$/.test(imageHost)) return tags.place;
  }
  const subject = subjectFromText(metadata?.title, metadata?.description);
  return subject && tags[subject];
}

export function readPhotoShareSuggestion(value: unknown, text = '', fallback?: { title?: unknown; description?: unknown }) {
  const candidate = value && typeof value === 'object'
    ? value as { name?: unknown; subject?: unknown; product_heading?: unknown } : undefined;
  const normalize = (value: string) => value.normalize('NFKC').replace(/\s+/gu, ' ').trim();
  const heading = typeof candidate?.product_heading === 'string' && candidate.product_heading.length <= 240
    ? normalize(candidate.product_heading) : '';
  const verifiedHeading = heading && normalize(text).includes(heading) ? heading : undefined;
  const cleanTitle = (name: unknown) => {
    if (typeof name !== 'string') return undefined;
    const title = normalize(name).replace(/^(?:\[(?:무료\s*배송|N배송|특가|쿠폰|광고)\]\s*)+/iu, '')
      .replace(/(?:\s*(?:[|·:]\s*)?(?:₩\s*[\d,]+|[\d,]+\s*원|무료\s*배송|(?:판매|구매|추천)(?:\s*(?:중|하기|합니다|해요))?)[.!]?)+$/u, '')
      .trim().slice(0, 120).trimEnd();
    return title && !/^(?:이름\s*(?:없음|불명|미상)|알\s*수\s*없음|미확인|사진|이미지|스크린샷|상품|제품|가게|매장|(?:블로그|영상|상품|검색)\s*화면|unknown|untitled)$/iu.test(title)
      ? title : undefined;
  };
  const reported = candidate?.subject;
  const explicit = reported === 'product' || reported === 'place' || reported === 'content' ? reported : undefined;
  const name = cleanTitle(candidate?.name);
  const baseTitle = cleanTitle(fallback?.title);
  const description = typeof fallback?.description === 'string' ? fallback.description : '';
  const subject = explicit ?? (verifiedHeading ? 'product' : subjectFromText(name ?? baseTitle, `${description} ${text}`));
  const title = (subject === 'product' && cleanTitle(verifiedHeading)) || name || (subject ? baseTitle : undefined);
  if (!candidate && !title && !subject) return undefined;
  return { title, tag: subject && tags[subject] };
}
