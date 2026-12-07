export type MapProvider = 'naver' | 'kakao';
export type MapPlace = {
  provider: MapProvider;
  provider_place_id: string;
  canonical_url: string;
  name: string | null;
  category: string | null;
  region: string | null;
  address: string | null;
  latitude: number | null;
  longitude: number | null;
};

const naverMap = ['map.naver.com', 'm.map.naver.com', 'place.map.naver.com'];
const naverPlace = ['m.place.naver.com', 'pcmap.place.naver.com'];
const kakaoMap = ['map.kakao.com', 'm.map.kakao.com'];
type MapLink = { provider: MapProvider; url: URL; place?: Pick<MapPlace, 'provider_place_id' | 'canonical_url'> };

export function parseMapLink(input: string): MapLink | undefined {
  let url: URL;
  try { url = new URL(input); } catch { return undefined; }
  if (input.length > 8192 || !['http:', 'https:'].includes(url.protocol) || url.port || url.username || url.password) return undefined;
  const host = url.hostname;
  const path = url.pathname;
  const short = /^\/[a-z0-9_-]{1,80}\/?$/i.test(path);
  url.protocol = 'https:';
  url.hash = '';

  if (host === 'naver.me' && short) return { provider: 'naver', url };
  if (['kko.to', 'kko.kakao.com'].includes(host) && short) return { provider: 'kakao', url };

  let id: string | undefined;
  if (naverMap.includes(host) || naverPlace.includes(host)) {
    const detail = /^\/(?:(?:p|v5)\/)?(?:entry\/)?(?:place|restaurant|cafe|hospital|hairshop|beauty|accommodation|attraction)\/([0-9]{1,20})(?:\/(?:home|menu|review|information|photo|feed|room|ticket|price|location)(?:\/[^?#]*)?)?\/?$/.exec(path);
    const shareId = path === '/share' || path === '/share/' ? url.searchParams.get('id') : null;
    id = detail?.[1] ?? (shareId && /^[0-9]{1,20}$/.test(shareId) ? shareId : undefined);
    if (id) return { provider: 'naver', url, place: { provider_place_id: id, canonical_url: `https://m.place.naver.com/place/${id}/home` } };
  }
  if (host === 'place.map.kakao.com' || kakaoMap.includes(host)) {
    id = (host === 'place.map.kakao.com' ? /^\/([0-9]{1,20})\/?$/ : /^\/link\/map\/([0-9]{1,20})\/?$/).exec(path)?.[1];
    if (id) return { provider: 'kakao', url, place: { provider_place_id: id, canonical_url: `https://place.map.kakao.com/${id}` } };
  }
  return undefined;
}
