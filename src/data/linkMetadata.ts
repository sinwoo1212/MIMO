import { Parser } from 'htmlparser2';
import { isShopBrandImage, isShopImage, productPage, productRedirect, productSource, readProductMetadata } from './productPreview.ts';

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
  'pcmap.place.naver.com': '네이버지도',
  'blog.naver.com': '네이버 블로그',
  'm.blog.naver.com': '네이버 블로그',
  'news.naver.com': '네이버 뉴스',
  'n.news.naver.com': '네이버 뉴스',
  'map.kakao.com': '카카오맵',
  'place.map.kakao.com': '카카오맵',
  'kko.to': '카카오',
};

const imageDomains = ['ytimg.com', 'cdninstagram.com', 'fbcdn.net', 'pstatic.net', 'kakaocdn.net'];
const naverMapHosts = ['map.naver.com', 'm.map.naver.com', 'place.map.naver.com'];
const naverPlaceHosts = ['m.place.naver.com', 'pcmap.place.naver.com'];
const naverPlacePhotoHost = /^(?:[a-z0-9-]+-)?phinf\.pstatic\.net$/;

function publicPreviewUrl(value: string, base?: string) {
  try {
    const url = new URL(value, base);
    return url.protocol === 'https:' && !url.username && !url.password && !url.port ? url : undefined;
  } catch {
    return undefined;
  }
}

export function linkSource(url: URL) {
  return productSource(url) ?? (Object.hasOwn(platforms, url.hostname) ? platforms[url.hostname]! : url.hostname);
}

export function isPreviewPage(url: string) {
  const parsed = publicPreviewUrl(url);
  return !!parsed && (Object.hasOwn(platforms, parsed.hostname) || !!productPage(parsed) || !!productRedirect(parsed));
}

export function isNaverPreviewPage(url: string) {
  const host = publicPreviewUrl(url)?.hostname;
  return host !== undefined && Object.hasOwn(platforms, host) && (host === 'naver.me' || host.endsWith('.naver.com'));
}

export function isPreviewRedirect(from: URL, to: URL) {
  if (!isPreviewPage(to.href)) return false;
  const shop = productPage(from)?.shop ?? productRedirect(from);
  const nextShop = productPage(to)?.shop ?? productRedirect(to);
  if (shop) return shop === nextShop;
  if (from.hostname === 'naver.me') return nextShop === 'naver' || isNaverPreviewPage(to.href);
  return !nextShop;
}

export function naverPlacePage(url: string) {
  const page = publicPreviewUrl(url);
  if (!page) return undefined;
  const id = naverPlaceHosts.includes(page.hostname) && /^\/share\/?$/.test(page.pathname)
    ? page.searchParams.get('id')
    : naverMapHosts.includes(page.hostname) && /^\/(?:p\/|v5\/)?(?:entry\/)?place\/([0-9]{1,20})(?:\/.*)?$/.exec(page.pathname)?.[1];
  return id && /^[0-9]{1,20}$/.test(id) ? `https://m.place.naver.com/place/${id}/home` : undefined;
}

export function isNaverFallbackTitle(url: string, title: string) {
  if (!isNaverPreviewPage(url)) return false;
  const page = new URL(url);
  const name = title.trim().toLowerCase();
  return [page.hostname, linkSource(page).toLowerCase()].includes(name) ||
    /^(?:네이버\s*(?:지도|맵|플레이스|블로그|뉴스)?|naver(?:\s+maps?)?)$/i.test(name);
}

export function previewThumbnail(value: unknown, base?: string) {
  if (typeof value !== 'string' || !value.trim() || value.length > 2048) return undefined;
  const url = publicPreviewUrl(value.trim(), base);
  if (!url) return undefined;
  if (isShopImage(url, 'musinsa') || isShopImage(url, 'naver') || isShopImage(url, 'coupang')) return url.href;
  if (['shopping-phinf.pstatic.net', 'shop-phinf.pstatic.net'].includes(url.hostname) ||
      !imageDomains.some(domain => url.hostname === domain || url.hostname.endsWith(`.${domain}`))) return undefined;
  if (url.hostname.endsWith('.pstatic.net') && !naverPlacePhotoHost.test(url.hostname)) {
    const image = url.hostname === 'search.pstatic.net' ? url.searchParams.get('src') ?? url.pathname : url.pathname;
    if (isShopBrandImage(url) || /\b(?:logo|map-icon|no[_-]?image|default[_-]?(?:image|thumb)|og[_-]?(?:map|default))\b/i.test(image)) return undefined;
  }
  return url.href;
}

export function readLinkPreviewPage(html: string, pageUrl: string): { metadata: LinkMetadata; nextPage?: string; description?: string; pageType?: string } {
  const meta = new Map<string, string>();
  const page = new URL(pageUrl);
  const product = productPage(page);
  const redirect = productRedirect(page);
  const scripts: string[] = [];
  let structuredData: string | undefined;
  let canonical: string | undefined;
  let pageTitle = '';
  let inTitle = false;
  let pastHead = false;
  new Parser({
    onopentag(tag, attrs) {
      if (product && tag === 'script' && attrs.type?.trim().toLowerCase() === 'application/ld+json') structuredData = '';
      if (tag === 'body') pastHead = true;
      if (pastHead) return;
      if (tag === 'title') inTitle = true;
      if (tag === 'link' && attrs.rel?.toLowerCase() === 'canonical') canonical ??= attrs.href;
      if (tag === 'meta' && attrs.content) {
        const name = (attrs.property || attrs.name || attrs['http-equiv'])?.toLowerCase();
        if (name && !meta.has(name)) meta.set(name, attrs.content);
      }
    },
    ontext(text) {
      if (structuredData !== undefined) structuredData += text;
      if (inTitle && !pastHead) pageTitle += text;
    },
    onclosetag(tag) {
      if (tag === 'script' && structuredData !== undefined) {
        scripts.push(structuredData);
        structuredData = undefined;
      }
      if (tag === 'title') inTitle = false;
      if (tag === 'head') pastHead = true;
    },
  }).end(html);

  const naver = isNaverPreviewPage(pageUrl);
  const host = page.hostname;
  const place = naver && (naverPlaceHosts.includes(host) || naverMapHosts.includes(host) || host === 'naver.me');
  const refresh = /^\s*\d+(?:\.\d+)?\s*;\s*url\s*=\s*(.+)$/i.exec(meta.get('refresh') ?? '')?.[1]?.trim().replace(/^['"]|['"]$/g, '');
  const nextPage = naver || redirect || product ? [refresh, host === 'naver.me' || redirect ? meta.get('og:url') : undefined]
    .map(value => value ? publicPreviewUrl(value, pageUrl) : undefined)
    .find(value => value && value.href !== pageUrl && isPreviewRedirect(page, value))?.href : undefined;
  const description = (meta.get('og:description') || meta.get('description'))?.slice(0, 500);
  const pageType = meta.get('og:type');
  if (product) return { metadata: refresh ? {} : readProductMetadata(page, product, meta, pageTitle, canonical, scripts,
    value => previewThumbnail(value, pageUrl)), nextPage, description, pageType };
  const shortTarget = host === 'naver.me' && meta.get('og:url');
  if (redirect || refresh || (shortTarget && publicPreviewUrl(shortTarget, pageUrl)?.href !== pageUrl)) return { metadata: {}, nextPage };
  const title = [meta.get('og:title'), meta.get('twitter:title'), pageTitle]
    .map(value => {
      const name = value?.replace(/[\s\u001c-\u001f]+/g, ' ').trim();
      return naver ? name?.replace(/\s*[:|–—-]\s*네이버(?:\s*(?:지도|플레이스))?$/, '').trim() : name;
    })
    .find(name => name && !isNaverFallbackTitle(pageUrl, name))?.slice(0, 120);
  const thumbnailUrl = [meta.get('og:image:secure_url'), meta.get('og:image'), meta.get('twitter:image')]
    .map(value => previewThumbnail(value, pageUrl)).find(value => {
      if (!value || !place) return !!value;
      const image = new URL(value);
      const source = image.hostname === 'search.pstatic.net' ? image.searchParams.get('src') : value;
      return !!source && naverPlacePhotoHost.test(publicPreviewUrl(source)?.hostname ?? '');
    });
  const metadata = naver ? { ...(title ? { title } : {}), ...(thumbnailUrl ? { thumbnailUrl } : {}) } : { title, thumbnailUrl };
  return { metadata, nextPage, description, pageType };
}

export function readLinkMetadata(html: string, pageUrl: string): LinkMetadata {
  return readLinkPreviewPage(html, pageUrl).metadata;
}
