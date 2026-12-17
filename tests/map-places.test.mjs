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

test('current Naver Place pages embed Apollo JSON among other statements and nest exact place coordinates', async () => {
  const short = 'https://naver.me/xxoLMLli';
  const detail = 'https://map.naver.com/p/entry/place/16505186?lng=129.0143610&lat=35.2404695';
  const canonical = 'https://m.place.naver.com/place/16505186/home';
  const typed = 'https://m.place.naver.com/restaurant/16505186/home';
  const state = {
    'PlaceDetailBase:16505186': {
      id: '16505186', name: '맥도날드 화명DT점', category: '햄버거',
      roadAddress: '부산 북구 금곡대로 360', address: '부산 북구 화명동 193-1',
      coordinate: { x: '129.014361', y: '35.2404695' },
      metadata: 'escaped " quote and } brace',
    },
    'PlaceDetailBase:999': { id: '999', coordinate: { x: '127', y: '37' } },
  };
  const routes = new Map([
    [short, () => Response.redirect(detail)],
    [canonical, () => Response.redirect(typed)],
    [typed, () => html(`<meta property="og:url" content="${typed}"><script>
      var naver = {}; naver.place = {};
      window.__APOLLO_STATE__ = ${JSON.stringify(state)};
      window.__PLACE_STATE__ = {"locale":"ko"};
    </script>`)],
  ]);
  const result = await resolveMapPlace(short, {}, async url => routes.get(url)());
  assert.equal(result.place.provider_place_id, '16505186');
  assert.equal(result.place.name, '맥도날드 화명DT점');
  assert.equal(result.place.address, '부산 북구 금곡대로 360');
  assert.equal(result.place.category, '햄버거');
  assert.equal(result.place.latitude, 35.2404695);
  assert.equal(result.place.longitude, 129.014361);
  assert.equal(result.retrySeconds, 30 * 86400);
});

test('Naver map center and an unrelated Apollo coordinate must not become the saved venue location', async () => {
  const data = { 'PlaceDetailBase:999': { id: '999', coordinate: { x: 129, y: 35 } } };
  const result = await resolveMapPlace(naver, {}, async () =>
    html(`<script>var naver={};\nwindow.__APOLLO_STATE__ = ${JSON.stringify(data)};\nwindow.other = {};</script>`));
  assert.equal(result.place.latitude, null);
  assert.equal(result.place.longitude, null);
});

test('self-referencing canonical short link uses verified og detail and falls back to desktop Place data', async () => {
  const short = 'https://naver.me/example';
  const desktop = 'https://pcmap.place.naver.com/place/123456/home';
  const state = { 'PlaceDetailBase:123456': { id: '123456', name: 'Cafe', category: 'Cafe', roadAddress: '서울 성동구', coordinate: { x: '127.05', y: '37.54' } } };
  const requests = [];
  const result = await resolveMapPlace(short, {}, async url => {
    requests.push(url);
    if (url === short) return html(`<link rel="canonical" href="${short}"><meta property="og:url" content="${naver}">`);
    if (url === naverPage) return new Response('Unavailable', { status: 403 });
    if (url === desktop) return html(`<script>window.__APOLLO_STATE__ = ${JSON.stringify(state)};</script>`);
    throw new Error('Unexpected URL');
  });
  assert.deepEqual(requests, [short, naverPage, desktop]);
  assert.equal(result.place.latitude, 37.54);
  assert.equal(result.place.longitude, 127.05);
  assert.equal(result.reason, 'resolved');
});

test('provider failures are distinguishable without assigning unverified coordinates', async () => {
  const result = await resolveMapPlace('https://naver.me/example', {}, async () => new Response('Denied', { status: 403 }));
  assert.equal(result.place, null);
  assert.equal(result.reason, 'provider_http_error');
  assert.equal(result.httpStatus, 403);
});

test('Naver 429 honors Retry-After and does not try another web endpoint', async () => {
  const requests = [];
  const short = 'https://naver.me/example';
  const result = await resolveMapPlace(short, {}, async url => {
    requests.push(url);
    if (url === short) return Response.redirect(naver);
    return new Response('Rate limited', { status: 429, headers: { 'Retry-After': '7200' } });
  });
  assert.deepEqual(requests, [short, naverPage]);
  assert.equal(result.reason, 'provider_rate_limited');
  assert.equal(result.place.provider_place_id, '123456');
  assert.equal(result.place.latitude, null);
  assert.equal(result.retrySeconds, 7200);
  assert.equal(result.webRetrySeconds, 7200);
  const skipped = await resolveMapPlace(naver, {}, async () => assert.fail('No web request during provider backoff'), { webRetrySeconds: 7200 });
  assert.equal(skipped.place.provider_place_id, '123456');
  assert.equal(skipped.retrySeconds, 7200);
});

test('cached Naver identity and saved title use official API only for exact returned Naver ID', async () => {
  const short = 'https://naver.me/example';
  const cachedPlace = { provider: 'naver', provider_place_id: '123456', canonical_url: naverPage,
    name: null, category: null, region: null, address: null, latitude: null, longitude: null };
  const keys = { naverId: 'test-id', naverSecret: 'test-secret' };
  const wrong = { title: 'Cafe', link: 'https://m.place.naver.com/place/999/home', mapx: '1290000000', mapy: '350000000' };
  const right = { title: '<b>Cafe</b>', link: naverPage, mapx: '1270512300', mapy: '375445600', category: 'Cafe', roadAddress: 'Seoul' };
  const context = { cachedPlace, titleHint: 'Cafe', webRetrySeconds: 7200 };
  const requests = [];
  const result = await resolveMapPlace(short, keys, async (url, options) => {
    requests.push(url.origin);
    assert.equal(url.searchParams.get('query'), 'Cafe');
    assert.equal(options.headers['X-Naver-Client-Id'], 'test-id');
    return Response.json({ items: [wrong, right] });
  }, context);
  assert.deepEqual(requests, ['https://openapi.naver.com']);
  assert.equal(result.place.name, 'Cafe');
  assert.equal(result.place.latitude, 37.54456);
  assert.equal(result.place.longitude, 127.05123);
  const rejected = await resolveMapPlace(short, keys, async () => Response.json({ items: [wrong] }), context);
  assert.equal(rejected.place.latitude, null);
  assert.equal(rejected.reason, 'provider_rate_limited');
  const kakaoOnly = await resolveMapPlace(short, { kakao: 'test-key' }, async () => assert.fail('Cannot resolve Naver ID through Kakao'), context);
  assert.equal(kakaoOnly.place.latitude, null);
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

test('saved Kakao title and exact ID allow official Local API lookup without web scraping', async () => {
  const result = await resolveMapPlace(kakao, { kakao: 'test-key' }, async url => {
    assert.equal(url.origin, 'https://dapi.kakao.com');
    return Response.json({ documents: [{ id: '654321', place_url: kakao, place_name: 'Cafe', x: '127.028', y: '37.498' }] });
  }, { titleHint: 'Cafe' });
  assert.equal(result.place.latitude, 37.498);
  assert.equal(result.place.longitude, 127.028);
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
