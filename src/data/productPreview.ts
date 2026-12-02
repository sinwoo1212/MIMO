const shopHosts = {
  musinsa: ['www.musinsa.com', 'musinsa.com', 'm.musinsa.com', 'store.musinsa.com'],
  naverCatalog: ['search.shopping.naver.com', 'msearch.shopping.naver.com', 'shopping.naver.com', 'm.shopping.naver.com'],
  naverStore: ['smartstore.naver.com', 'm.smartstore.naver.com', 'brand.naver.com', 'm.brand.naver.com'],
  coupang: ['www.coupang.com', 'coupang.com', 'm.coupang.com'],
};

type Shop = 'musinsa' | 'naver' | 'coupang';
type ProductPage = { shop: Shop; path: string };

export function productPage(url: URL): ProductPage | undefined {
  const { hostname, pathname } = url;
  let shop: Shop;
  let match: RegExpExecArray | null;
  if (shopHosts.musinsa.includes(hostname)) {
    shop = 'musinsa';
    match = /^\/(?:products|app\/goods)\/([0-9]{1,20})\/?$/.exec(pathname);
  } else if (shopHosts.naverCatalog.includes(hostname)) {
    shop = 'naver';
    match = /^\/(catalog\/[0-9]{1,20})\/?$/.exec(pathname);
  } else if (shopHosts.naverStore.includes(hostname)) {
    shop = 'naver';
    match = /^\/([\w-]+\/products\/[0-9]{1,20})\/?$/.exec(pathname);
  } else if (shopHosts.coupang.includes(hostname)) {
    shop = 'coupang';
    match = /^\/vp\/products\/([0-9]{1,20})\/?$/.exec(pathname);
  } else return undefined;
  const path = match?.[1];
  return path ? { shop, path } : undefined;
}

export function productRedirect(url: URL): Shop | undefined {
  if (url.hostname === 'link.coupang.com' && (/^\/a\/[\w-]+\/?$/.test(url.pathname) ||
    (url.pathname === '/re/AFFSDP' && /^[0-9]{1,20}$/.test(url.searchParams.get('pageKey') ?? '')))) return 'coupang';
  if (shopHosts.naverCatalog.includes(url.hostname) && /^\/gate\.nhn$/.test(url.pathname) && /^[0-9]{1,20}$/.test(url.searchParams.get('id') ?? '')) return 'naver';
  return undefined;
}

const shopTitles: Record<Shop, string> = { musinsa: '무신사', naver: '네이버 쇼핑', coupang: '쿠팡' };

export function productSource(url: URL): string | undefined {
  const shop = productPage(url)?.shop ?? productRedirect(url);
  return shop && shopTitles[shop];
}

const commonTitle = /^(?:무신사(?:\s*스토어)?|musinsa|네이버\s*(?:쇼핑|플러스\s*스토어|스마트스토어|가격비교)?|스마트스토어|naver(?:\s*shopping)?|쿠팡(?:\(주\))?!?|coupang!?|로그인|상품\s*상세|홈)$/i;
const unavailableTitle = /^(?:(?:access denied|forbidden|captcha|security check|just a moment|page not found|404|로그인)(?:[\s.!:|–-]|$)|접근(?:이)?\s*(?:제한|거부)|(?:해당\s*)?상품을\s*찾을\s*수\s*없|판매\s*(?:중지|종료)된\s*상품|존재하지\s*않는\s*(?:상품|페이지)|페이지를\s*찾을\s*수\s*없|서비스\s*이용에\s*불편)/i;

export function productTitle(value: string | undefined, url: URL): string | undefined {
  const name = value?.replace(/[\s\u001c-\u001f]+/g, ' ').trim()
    .replace(/\s+[|:–-]\s+(?:무신사(?:\s*스토어)?|musinsa|네이버\s*(?:쇼핑|플러스\s*스토어|스마트스토어|가격비교)|스마트스토어|쿠팡|coupang)$/i, '')
    .replace(/\s+-\s+사이즈\s*&\s*후기$/, '').trim();
  if (!name || name === url.hostname || name === url.href || commonTitle.test(name) || unavailableTitle.test(name)) return undefined;
  return name.slice(0, 120);
}

export function sharedProductTitle(value: string | undefined, url: URL) {
  const name = value?.replace(/^\s*\[(?:무신사|네이버\s*쇼핑|스마트스토어|쿠팡)]\s*/i, '').trim();
  if (!name || /https?:\/\/|쿠팡은\s*로켓배송|쿠팡을\s*추천합니다|상품을\s*(?:추천합니다|확인해\s*보세요)/i.test(name)) return undefined;
  return productTitle(name, url);
}

export function isShopBrandImage(url: URL) {
  return /(?:^|[\/_.-])(?:logo|favicon|no[_-]?(?:image|img|photo)|(?:default|placeholder|og)[_-]?(?:image|img|thumb)|og[_-]?(?:default|logo)|placeholder)(?=[\/_.-]|$)|\/(?:_brand|brand_logo)\//i.test(url.pathname);
}

export function isShopImage(url: URL, shop: Shop) {
  if (isShopBrandImage(url)) return false;
  if (shop === 'musinsa') return url.hostname === 'image.msscdn.net' && /^\/images\/(?:goods_img|prd_img)\//.test(url.pathname);
  if (shop === 'naver') return ['shopping-phinf.pstatic.net', 'shop-phinf.pstatic.net'].includes(url.hostname);
  return /^(?:thumbnail\d*|image)\.coupangcdn\.com$/.test(url.hostname);
}

function object(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

function productNodes(value: unknown, depth = 0): Record<string, unknown>[] {
  if (depth > 8) return [];
  if (Array.isArray(value)) return value.flatMap(node => productNodes(node, depth + 1));
  const node = object(value);
  if (!node) return [];
  const types = Array.isArray(node['@type']) ? node['@type'] : [node['@type']];
  if (types.some(type => typeof type === 'string' && /^(?:https?:\/\/schema\.org\/)?Product$/.test(type))) return [node];
  return [node['@graph'], node.mainEntity].flatMap(child => productNodes(child, depth + 1));
}

function sameProduct(value: string, page: URL, product: ProductPage) {
  try {
    const url = new URL(value, page);
    const other = productPage(url);
    const itemId = page.searchParams.get('itemId');
    const vendorId = page.searchParams.get('vendorItemId');
    return url.protocol === 'https:' && !url.username && !url.password && !url.port &&
      other?.shop === product.shop && other.path === product.path &&
      (!itemId || !url.searchParams.has('itemId') || url.searchParams.get('itemId') === itemId) &&
      (!vendorId || !url.searchParams.has('vendorItemId') || url.searchParams.get('vendorItemId') === vendorId);
  } catch { return false; }
}

export function readProductMetadata(page: URL, product: ProductPage, meta: Map<string, string>, documentTitle: string,
  canonical: string | undefined, scripts: string[], thumbnail: (value: unknown) => string | undefined) {
  const declaredUrl = canonical || meta.get('og:url');
  if ((declaredUrl && !sameProduct(declaredUrl, page, product)) || unavailableTitle.test(documentTitle.trim())) return {};
  let title = productTitle(meta.get('og:title'), page);
  const productThumbnail = (value: unknown) => {
    const url = thumbnail(value);
    return url && isShopImage(new URL(url), product.shop) ? url : undefined;
  };
  let thumbnailUrl = [meta.get('og:image:secure_url'), meta.get('og:image')].map(productThumbnail).find(Boolean);
  if (!title || !thumbnailUrl) {
    const products = scripts.flatMap(script => {
      try { return productNodes(JSON.parse(script)); } catch { return []; }
    });
    const candidates = products.map(node => {
      const references = [node.url, node['@id'], object(node.mainEntityOfPage)?.['@id'] ?? node.mainEntityOfPage]
        .filter((value): value is string => typeof value === 'string' && !!value && !value.startsWith('#'));
      return { node, references };
    });
    const match = candidates.find(({ references }) => references.length > 0 && references.every(value => sameProduct(value, page, product))) ??
      (candidates.length === 1 && candidates[0]?.references.length === 0 ? candidates[0] : undefined);
    const image = match?.node.image;
    const name = match?.node.name;
    title ??= typeof name === 'string' ? productTitle(name, page) : undefined;
    thumbnailUrl ??= (Array.isArray(image) ? image : [image])
      .map(value => object(value)?.contentUrl ?? object(value)?.url ?? value).map(productThumbnail).find(Boolean);
  }
  thumbnailUrl ??= productThumbnail(meta.get('twitter:image'));
  title ??= productTitle(meta.get('twitter:title'), page) ?? (thumbnailUrl ? productTitle(documentTitle, page) : undefined);
  return { ...(title ? { title } : {}), ...(thumbnailUrl ? { thumbnailUrl } : {}) };
}
