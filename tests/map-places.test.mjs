import assert from 'node:assert/strict';
import test from 'node:test';
import { parseMapLink } from '../src/data/mapLinks.ts';
import { visibleToAccount } from '../src/data/model.ts';
import { resolveMapPlace } from '../supabase/functions/resolve-map-places/resolver.ts';

const naver = 'https://map.naver.com/p/entry/place/123456?c=15.00&lat=37&lng=127';
const naverPage = 'https://m.place.naver.com/place/123456/home';
const kakao = 'https://place.map.kakao.com/654321';
const html = body => new Response(body, { headers: { 'content-type': 'text/html;charset=utf-8' } });

test('only single-place URL paths or supported short links become map candidates', () => {
  assert.equal(parseMapLink(naver).place.canonical_url, naverPage);
  assert.equal(parseMapLink('https://m.place.naver.com/share?id=123456').place.provider_place_id, '123456');
  assert.equal(parseMapLink('https://m.place.naver.com/restaurant/123456/home').place.canonical_url, naverPage);
  assert.equal(parseMapLink('http://map.kakao.com/link/map/654321').place.canonical_url, kakao);
  assert.equal(parseMapLink('https://kko.to/demo').place, undefined);
  for (const url of ['https://map.naver.com/p/search/coffee', 'https://map.kakao.com/link/to/654321',
    'https://map.kakao.com/link/map/name,37,127', 'https://naver.me.evil.test/demo', 'https://u:p@naver.me/demo',
    'https://place.map.kakao.com:1234/654321', 'https://map.naver.com/p?lat=37&lng=127',
    'https://map.naver.com/p/entry/place/123456/directions']) assert.equal(parseMapLink(url), undefined);
  assert.equal(visibleToAccount({ savedBy: 'owner' }, 'other'), false);
  assert.equal(visibleToAccount({}, 'other'), true);
});

test('Naver short links follow same-provider redirects and use coordinates attached to the requested place', async () => {
  const short = 'https://naver.me/demo';
  const typed = 'https://m.place.naver.com/restaurant/123456/home';
  const state = { 'PlaceDetailBase:123456': { name: '성수 카페', category: '카페', address: '서울 성동구 성수동2가 123',
    roadAddress: '서울 성동구 성수이로 123', x: '127.05123', y: '37.54456' }, 'PlaceDetailBase:999': { x: 128, y: 38 } };
  const pages = new Map([[short, () => html(`<meta http-equiv="refresh" content="0;url=${naver}"/>`)],
    [naverPage, () => Response.redirect(typed)], [typed, () => html(`<script>window.__APOLLO_STATE__ = ${JSON.stringify(state)};</script>`)]]);
  const result = await resolveMapPlace(short, {}, async (url, options) => {
    assert.equal(options.redirect, 'manual');
    return pages.get(url)();
  });
  assert.deepEqual(result.place, { provider: 'naver', provider_place_id: '123456', canonical_url: naverPage, name: '성수 카페', category: '카페',
    region: '서울 성동구 성수동2가', address: '서울 성동구 성수이로 123', latitude: 37.54456, longitude: 127.05123 });
});

test('Kakao short links only enrich against an exact place ID from the Local API', async () => {
  const short = 'https://kko.to/demo';
  const response = await resolveMapPlace(short, { kakao: 'test-key' }, async (url, options) => {
    if (url === short) return Response.redirect('http://map.kakao.com/link/map/654321');
    if (url === kakao) return html('<meta property="og:title" content="카카오맵 - 강남 카페"/>');
    assert.equal(url.origin, 'https://dapi.kakao.com');
    assert.equal(options.headers.Authorization, 'KakaoAK test-key');
    return Response.json({ documents: [
      { id: '1', place_name: '강남 카페', place_url: 'https://place.map.kakao.com/1', x: '129', y: '39' },
      { id: '654321', place_url: kakao, place_name: '강남 카페', category_name: '음식점 > 카페',
        address_name: '서울 강남구 역삼동 123', road_address_name: '서울 강남구 강남대로 123', x: '127.028', y: '37.498' },
    ] });
  });
  assert.equal(response.place.longitude, 127.028);
  assert.equal(response.place.latitude, 37.498);
  assert.equal(response.place.category, '음식점 > 카페');
  assert.equal(response.place.region, '서울 강남구 역삼동');
});

test('missing coordinates stay null and a short link never follows unrelated redirect destinations', async () => {
  const result = await resolveMapPlace(naver, {}, async () => html(`<script type="application/ld+json">${JSON.stringify({
    '@type': 'Place', url: 'https://m.place.naver.com/place/999/home', name: 'Another place', geo: { latitude: 37, longitude: 127 },
  })}</script>`));
  assert.equal(result.place.name, null);
  assert.equal(result.place.latitude, null);
  assert.equal(result.place.longitude, null);
  let requests = 0;
  for (const target of ['https://evil.test/redirect', 'https://map.naver.com/p/search/coffee', kakao]) {
    assert.equal((await resolveMapPlace('https://naver.me/demo', {}, async () => { requests++; return Response.redirect(target); })).place, null);
  }
  assert.equal(requests, 3);
  assert.equal((await resolveMapPlace('https://naver.me/demo', {}, async () => { throw new Error('offline'); })).place, null);
  assert.equal((await resolveMapPlace(kakao, {}, async () => { throw new Error('offline'); })).place.latitude, null);
});
