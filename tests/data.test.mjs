import test from 'node:test';
import assert from 'node:assert/strict';
import { createLink, emptyData, normalizeUrl, parseData, refreshSavedLinkPreview, refreshSavedNaverPreview, searchLinks } from '../src/data/model.ts';
import { readLinkMetadata } from '../src/data/linkMetadata.ts';
import { memoryFromShare, searchMemories } from '../src/data/memorySearch.ts';
import { createRepository } from '../src/data/repository.ts';
import { loadLinkPreview } from '../src/data/linkPreview.ts';
import { createShareInbox } from '../src/data/pendingShare.ts';
import { shareTags } from '../src/data/linkTags.ts';
import { suggestLinkTag } from '../src/data/shareSuggestions.ts';
import { isCopiedLinkPath, isSharingPath, parseSharedLink } from '../src/data/sharedLink.ts';

const now = '2026-11-23T00:00:00.000Z';
test('link tag recommendations prioritize the shared page over incidental words', async () => {
  assert.equal(suggestLinkTag('https://youtu.be/aqz-KE-bpKQ', { title: '카페에서 찍은 신제품 구매 후기' }), shareTags[2]);
  assert.equal(suggestLinkTag('https://www.coupang.com/vp/products/1234', { title: '카페 동영상' }), shareTags[0]);
  assert.equal(suggestLinkTag('https://map.naver.com/p/entry/place/1', { title: '한정 제품 판매' }), shareTags[1]);
  assert.equal(suggestLinkTag('https://example.com/venue', { description: '제주 베이커리' }), shareTags[1]);
  assert.equal(suggestLinkTag('https://example.com/venue', { title: '제주 베이커리', description: '온라인 구매' }), shareTags[1]);
  assert.equal(suggestLinkTag('https://example.com/mixed', { title: '카페 상품' }), undefined);
  assert.equal(suggestLinkTag('https://example.com/unknown'), undefined);
  const short = 'https://naver.me/GVV6IQtW';
  const product = 'https://smartstore.naver.com/jrosa/products/2442954911';
  let pageInfo;
  const metadata = await loadLinkPreview(short, async page => page === short
    ? new Response(null, { status: 302, headers: { Location: product } })
    : new Response('<head><meta property="og:type" content="article"><meta property="og:title" content="제이로사 반지"></head>',
      { headers: { 'Content-Type': 'text/html' } }), info => { pageInfo = info; });
  assert.equal(suggestLinkTag(short, { ...metadata, ...pageInfo }), shareTags[0]);
});
test('new user has no seeded content or profile', () => {
  const data = parseData(null);
  assert.deepEqual(data.links, []);
  assert.equal(data.profile.displayName, '');
});
test('only valid public HTTP URLs are accepted', () => {
  assert.equal(normalizeUrl(' https://example.com '), 'https://example.com/');
  for (const url of ['', 'example.com', 'javascript:alert(1)', 'file:///tmp/a', 'https://', 'https://u:p@example.com', 'https://localhost']) {
    assert.throws(() => normalizeUrl(url));
  }
});
test('incoming shares prefer a URL attachment and can extract a link from shared text', () => {
  assert.deepEqual(parseSharedLink([
    { shareType: 'text', value: '카페를 공유했어요. https://map.naver.com/p/entry/place/1' },
    { shareType: 'url', value: 'https://youtu.be/aqz-KE-bpKQ' },
  ]), { url: 'https://youtu.be/aqz-KE-bpKQ' });
  assert.deepEqual(parseSharedLink([
    { shareType: 'text', value: '네이버지도\n맛집 링크 (https://naver.me/example).' },
  ]), { url: 'https://naver.me/example', title: '맛집 링크' });
});

test('Naver copy keeps the place name and separates the road address from the short URL', async () => {
  const url = 'https://naver.me/5l2JYJFU';
  const title = '리네아 손뜨개 한옥공방';
  for (const value of [`${title} 국채보상로 492-30\uFEFF ${url}`, `[네이버 지도]\n${title}\n대구 중구 국채보상로 492-30\n${url}`]) {
    const link = parseSharedLink([{ shareType: 'text', value }, { shareType: 'url', value: url }]);
    assert.deepEqual(link, { url, title });
    assert.equal(createLink(link.url, '', [], 'a', now, { title: link.title }).title, title);
    assert.equal(createLink(link.url, '직접 적은 제목', [], 'a', now, { title: link.title }).title, '직접 적은 제목');
  }
  assert.deepEqual(parseSharedLink([{ shareType: 'url', value: url }, { shareType: 'text', value: '다른 장소 https://naver.me/other' }]), { url });
  assert.deepEqual(parseSharedLink([{ shareType: 'text', value: `카페 492-30 ${url}` }]), { url, title: '카페 492-30' });

  let stored = JSON.stringify([{ id: 'existing', url }]);
  const storage = { read: async () => stored, write: async value => { stored = value; } };
  const inbox = createShareInbox(storage);
  await inbox.add({ id: 'with-title', url, title });
  assert.deepEqual(await inbox.peek(), { id: 'existing', url });
  await inbox.acknowledge('existing');
  assert.deepEqual(await createShareInbox(storage).peek(), { id: 'with-title', url, title });
});

test('incoming shares ignore filesystem payloads, invalid URLs and unrelated deep links', () => {
  assert.equal(parseSharedLink([
    { shareType: 'image', value: 'https://example.com/fake.jpg' },
    { shareType: 'text', value: 'https://user:secret@example.com https://localhost file:///tmp/a' },
  ]), undefined);
  assert.equal(isSharingPath('mimo://expo-sharing'), true);
  assert.equal(isSharingPath('mimo://auth/callback'), false);
  assert.equal(isSharingPath('https://expo-sharing'), false);
});

test('copy alerts use a dedicated signal with no URL parameters', () => {
  assert.equal(isCopiedLinkPath('mimo://copied-link'), true);
  assert.equal(isSharingPath('mimo://copied-link'), false);
  assert.equal(isCopiedLinkPath('mimo://copied-link?url=https://naver.me/example'), false);
});
test('repeated delivery of a copy notification keeps one draft and its save entry point', async () => {
  const item = { id: 'notification-id', intent: 'save', url: 'https://naver.me/5l2JYJFU', title: '리네아 손뜨개 한옥공방' };
  let stored = null;
  const storage = { read: async () => stored, write: async value => { stored = value; } };
  const inbox = createShareInbox(storage);
  await Promise.all([inbox.add(item), inbox.add(item)]);
  const restarted = createShareInbox(storage);
  assert.deepEqual(await restarted.peek(), item);
  await restarted.acknowledge(item.id);
  assert.equal(await restarted.peek(), undefined);
});
test('save normalizes URL, trims title, and rejects duplicate', () => {
  const item = createLink('https://example.com', '  나의 취향  ', [], 'a', now);
  assert.equal(item.title, '나의 취향');
  assert.equal(item.url, 'https://example.com/');
  assert.throws(() => createLink('https://example.com/', '', [item], 'b', now));
  assert.equal(createLink('https://example.org', '', [], 'c', now).title, 'example.org');
});
test('existing links gain a source without changing their title, URL or save time', () => {
  const old = { id: 'a', url: 'https://youtu.be/demo', title: '여행 영상', createdAt: now };
  assert.deepEqual(parseData(JSON.stringify({ ...emptyData(), links: [old] })).links, [{ ...old, source: '유튜브' }]);
});
test('an optional link note is trimmed and restored with the saved link', () => {
  const item = createLink('https://example.com', '링크', [], 'a', now, undefined, '  다음 주에 보기  ');
  assert.equal(item.note, '다음 주에 보기');
  assert.deepEqual(parseData(JSON.stringify({ ...emptyData(), links: [item] })).links, [item]);
});
test('public preview metadata survives storage and a manually entered title takes precedence', async () => {
  const url = 'https://www.youtube.com/watch?v=demo';
  const metadata = await loadLinkPreview(url, async (requested, options) => {
    assert.equal(requested, url);
    assert.equal(options.credentials, 'omit');
    assert.equal(options.redirect, 'manual');
    return new Response(`<head>
      <title>일반 제목</title>
      <meta content="카페 &amp; 여행" property="og:title">
      <meta property="og:image" content="//i.ytimg.com/vi/demo/hqdefault.jpg">
    </head><body><meta property="og:title" content="본문 제목"></body>`, {
      headers: { 'content-type': 'text/html; charset=utf-8' },
    });
  });
  assert.deepEqual(metadata, { title: '카페 & 여행', thumbnailUrl: 'https://i.ytimg.com/vi/demo/hqdefault.jpg' });
  assert.equal(createLink(url, '', [], 'a', now, metadata).title, '카페 & 여행');
  const item = createLink(url, '수정한 제목', [], 'a', now, metadata);
  assert.equal(item.title, '수정한 제목');
  assert.equal(item.createdAt, now);
  assert.deepEqual(parseData(JSON.stringify({ ...emptyData(), links: [item] })).links, [item]);
  assert.deepEqual(searchLinks([item], '유튜브'), [item]);
});
test('preview follows supported redirects and falls back on unsupported redirects and images', async () => {
  const urls = [];
  const metadata = await loadLinkPreview('https://youtu.be/demo', async url => {
    urls.push(url);
    if (url.includes('youtu.be')) return new Response(null, { status: 302, headers: { location: 'https://www.youtube.com/watch?v=demo' } });
    return new Response('<head><title>영상 제목</title><meta property="og:image" content="https://i.ytimg.com.example.org/a.jpg"></head>', {
      headers: { 'content-type': 'text/html' },
    });
  });
  assert.deepEqual(urls, ['https://youtu.be/demo', 'https://www.youtube.com/watch?v=demo']);
  assert.deepEqual(metadata, { title: '영상 제목', thumbnailUrl: undefined });
  let requests = 0;
  const unavailable = await loadLinkPreview('https://naver.me/demo', async () => {
    requests++;
    return new Response(null, { status: 302, headers: { location: 'https://192.168.0.1/' } });
  });
  assert.equal(requests, 1);
  assert.equal(unavailable, undefined);
  assert.equal(createLink('https://naver.me/demo', '', [], 'a', now, unavailable).source, '네이버');
});
test('a saved Naver fallback is refreshed with the place title and image without changing its identity', () => {
  const url = 'https://naver.me/xfb72rbG';
  const old = {
    ...createLink(url, '', [], 'saved', now, { thumbnailUrl: 'https://search.pstatic.net/map-icon.png' }, '메모'),
    tags: ['가고 싶어'],
  };
  const thumbnailUrl = 'https://ldb-phinf.pstatic.net/venue.jpg';
  const metadata = readLinkMetadata(
    '<head><meta property="og:title" content="유진옥 : 네이버&#28;"><meta property="og:image" content="' + thumbnailUrl + '"></head>',
    'https://m.place.naver.com/restaurant/2070631791/home',
  );
  assert.deepEqual(metadata, { title: '유진옥', thumbnailUrl });
  assert.deepEqual(refreshSavedNaverPreview(old, '', metadata), { ...old, title: '유진옥', thumbnailUrl });
  assert.deepEqual(refreshSavedNaverPreview({ ...old, title: 'naver.me' }, '유진옥', { thumbnailUrl }), { ...old, title: '유진옥', thumbnailUrl });
  const named = { ...old, title: '직접 붙인 이름' };
  assert.deepEqual(refreshSavedNaverPreview(named, '', metadata), { ...named, thumbnailUrl });
  assert.equal(refreshSavedNaverPreview(old, '네이버지도'), old);
  assert.deepEqual(readLinkMetadata('<head><title>네이버</title><meta property="og:image" content="' + thumbnailUrl + '"></head>', url), { thumbnailUrl });
});
test('Naver Place shares resolve from a summary to the place home and skip its branding image', async () => {
  const shortUrl = 'https://naver.me/5l2JYJFU';
  const shareUrl = 'https://m.place.naver.com/share?id=791723321&appMode=summary';
  const placeUrl = 'https://m.place.naver.com/place/791723321/home';
  const thumbnailUrl = 'https://ldb-phinf.pstatic.net/place.jpg?type=f640_380';
  const pages = [];
  const metadata = await loadLinkPreview(shortUrl, async url => {
    pages.push(url);
    if (url === shortUrl) return new Response(null, { status: 307, headers: { location: shareUrl } });
    assert.equal(url, placeUrl);
    return new Response(`<head><title>네이버 지도</title>
      <meta property="og:image:secure_url" content="https://ssl.pstatic.net/static/naver_logo.png">
      <meta property="og:image" content="${thumbnailUrl}"></head>`, { headers: { 'content-type': 'text/html' } });
  });
  assert.deepEqual(pages, [shortUrl, placeUrl]);
  assert.deepEqual(metadata, { thumbnailUrl });
  const saved = createLink(shortUrl, '직접 적은 이름', [], 'place', now, metadata);
  assert.deepEqual(parseData(JSON.stringify({ ...emptyData(), links: [saved] })).links, [saved]);
  assert.deepEqual(readLinkMetadata('<head><title>장소</title><meta property="og:image" content="https://ssl.pstatic.net/static/logo.png"></head>', placeUrl), { title: '장소' });
});
test('YouTube short links fetch public video metadata without forwarding unrelated URL parameters', async () => {
  const metadata = await loadLinkPreview('https://youtu.be/aqz-KE-bpKQ?si=tracking', async requested => {
    const endpoint = new URL(requested);
    assert.equal(`${endpoint.origin}${endpoint.pathname}`, 'https://www.youtube.com/oembed');
    assert.equal(endpoint.searchParams.get('url'), 'https://www.youtube.com/watch?v=aqz-KE-bpKQ');
    return Response.json({ title: '예고편', thumbnail_url: 'https://i.ytimg.com/vi/aqz-KE-bpKQ/hqdefault.jpg' });
  });
  assert.deepEqual(metadata, { title: '예고편', thumbnailUrl: 'https://i.ytimg.com/vi/aqz-KE-bpKQ/hqdefault.jpg' });
});

const shopHtml = body => new Response(body, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
const musinsaProduct = 'https://www.musinsa.com/products/996177';
const musinsaImage = 'https://image.msscdn.net/images/goods_img/20190327/996177/996177_17845258066104_500.jpg';
const naverProduct = 'https://smartstore.naver.com/ovwmnutrition/products/13689599029';
const naverImage = 'https://shop-phinf.pstatic.net/20260902_281/1788321371105St8QP_JPEG/44736600207278167_2035049260.jpg?type=o1000';
const coupangProduct = 'https://www.coupang.com/vp/products/6896055252?itemId=1&vendorItemId=2';
const coupangImage = 'https://thumbnail9.coupangcdn.com/thumbnails/remote/q89/image/vendor_inventory/product.jpg';
const og = (title, image) => `<meta property="og:title" content="${title}"><meta property="og:image" content="${image}">`;

test('shop previews carry verified metadata into both saved and received memory cards', async () => {
  for (const [url, thumbnailUrl, title, source] of [
    [musinsaProduct, musinsaImage, '릴렉스 핏 크루 넥 티셔츠', '무신사'],
    [naverProduct, naverImage, '스마트스토어 상품 이름', '네이버 쇼핑'],
    ['https://search.shopping.naver.com/catalog/45604444705', 'https://shopping-phinf.pstatic.net/main_4560444/product.jpg', '카탈로그 상품 이름', '네이버 쇼핑'],
    [coupangProduct, coupangImage, '쿠팡 상품 이름', '쿠팡'],
  ]) {
    const metadata = await loadLinkPreview(url, async requested => {
      assert.equal(requested, url);
      return shopHtml(`<head>${og(title, thumbnailUrl)}</head>`);
    });
    assert.deepEqual(metadata, { title, thumbnailUrl });
    const saved = createLink(url, '', [], 'saved', now, metadata);
    assert.equal(saved.source, source);
    const restored = parseData(JSON.stringify({ ...emptyData(), links: [saved] })).links;
    assert.deepEqual(restored, [saved]);
    const remote = memoryFromShare({ id: 'share', room_id: 'room', sender_id: 'sender', created_at: now,
      link_data: { url, ...metadata } }, 'recipient');
    assert.equal(remote.thumbnailUrl, thumbnailUrl);
    assert.deepEqual(searchMemories([saved, remote], title), [saved, remote]);
  }
});

test('live Musinsa and Smart Store metadata samples produce the public product previews', () => {
  const musinsaTitle = '무신사 스탠다드(MUSINSA STANDARD) 릴렉스 핏 크루 넥 티셔츠 [화이트]';
  const naverTitle = '압도 뉴트리션 에너지 드링크 355ml, 24개 : 압도 뉴트리션';
  assert.deepEqual(readLinkMetadata(`<head><link rel="canonical" href="${musinsaProduct}">
    ${og(`${musinsaTitle} - 사이즈 &amp; 후기 | 무신사`, musinsaImage)}</head>`, musinsaProduct),
  { title: musinsaTitle, thumbnailUrl: musinsaImage });
  assert.deepEqual(readLinkMetadata(`<head>${og(naverTitle, naverImage)}</head>`, naverProduct),
    { title: naverTitle, thumbnailUrl: naverImage });
});

test('Naver shared product uses complete metadata from the first bytes of a large or interrupted page', async () => {
  const short = 'https://naver.me/GVV6IQtW';
  const product = 'https://smartstore.naver.com/jrosa/products/2442954911?nl-query=%EB%B0%98%EC%A7%80';
  const title = '14k 할로우 컷팅 반지 가드링 실반지 : 제이로사';
  const thumbnailUrl = 'https://shop-phinf.pstatic.net/20240925_155/1727236470913m4PQ3_JPEG/1798405050282408_1730230803.jpg?type=o1000';
  const html = '<head>' + ' '.repeat(500) + og(title, thumbnailUrl);
  let cancelled = false;
  const fetchPage = async url => {
    if (url === short) return new Response(null, { status: 302, headers: { Location: product } });
    assert.equal(url, product);
    const body = new ReadableStream({
      start(controller) { controller.enqueue(new TextEncoder().encode(html)); },
      cancel() { cancelled = true; },
    });
    return shopHtml(body);
  };
  assert.deepEqual(await loadLinkPreview(short, fetchPage), { title, thumbnailUrl });
  assert.ok(cancelled);

  let reads = 0;
  const partial = new ReadableStream({ pull(controller) {
    if (reads++ === 0) controller.enqueue(new TextEncoder().encode(`<head><meta property="og:title" content="${title}">`));
    else controller.error(new Error('response interrupted'));
  } });
  assert.deepEqual(await loadLinkPreview(product, async () => shopHtml(partial)), { title });
});

test('Expo Android follows the redirect response for an individual Naver Brand Store product', async () => {
  const short = 'https://naver.me/IFEy7qAM';
  const product = 'https://brand.naver.com/hyereslor/products/10838216235?nl-query=%EB%B0%98%EC%A7%80';
  const title = '[N배송][이에르로르 BEST] 수브니 실버(C) 트위스트 슬림 반지 HL6R49648C9 : 이에르로르';
  const thumbnailUrl = 'https://shop-phinf.pstatic.net/20251121_62/17637171956014i2nA_JPEG/26181346678907137_1005478998.jpg?type=o1000';
  const requests = [];
  const metadata = await loadLinkPreview(short, async url => {
    requests.push(url);
    if (url === short) {
      const response = new Response(null, { status: 302, headers: { Location: product } });
      // Expo Android reports the 302 status itself as `redirected` in manual mode.
      Object.defineProperty(response, 'redirected', { value: true });
      return response;
    }
    assert.equal(url, product);
    return shopHtml(`<head>${og(title, thumbnailUrl)}</head>`);
  });
  assert.deepEqual(requests, [short, product]);
  assert.deepEqual(metadata, { title, thumbnailUrl });
  assert.equal(createLink(short, '', [], 'saved', now, metadata).url, short);
});

test('the necklace in the Android share screenshot keeps its Naver Shopping title and product photo', async () => {
  const short = 'https://naver.me/5re0j06g';
  const product = 'https://smartstore.naver.com/lovelyplay/products/8158675743';
  const title = '은목걸이 줄 눈꽃 이태리 체인 김고은목걸이 팡파르 : 미녀놀이터';
  const thumbnailUrl = 'https://shop-phinf.pstatic.net/20260601_28/1780301513338MKlUU_PNG/8337652144711948_492859931.png?type=o1000';
  const metadata = await loadLinkPreview(short, async url => {
    if (url === short) return new Response(null, { status: 302, headers: { Location: product } });
    assert.equal(url, product);
    return shopHtml(`<head>${og(title, thumbnailUrl)}</head>`);
  });
  assert.deepEqual(metadata, { title, thumbnailUrl });
  const saved = createLink(short, '', [], 'saved', now, metadata);
  assert.deepEqual([saved.url, saved.title, saved.thumbnailUrl], [short, title, thumbnailUrl]);
});

test('product JSON-LD fills missing fields from the current product and ignores unrelated candidates', async () => {
  const recommended = { '@type': 'Product', url: '/products/44', name: '추천 상품', image: musinsaImage };
  const current = { '@type': ['Thing', 'Product'], url: musinsaProduct, name: '현재 상품',
    image: [{ url: 'https://image.msscdn.net/mfile_s01/_brand/logo.png' }, { contentUrl: musinsaImage }] };
  const ld = value => `<script type="application/ld+json">${JSON.stringify(value)}</script>`;
  const metadata = await loadLinkPreview(musinsaProduct, async () => shopHtml(`<head>${og('무신사', 'https://image.msscdn.net/logo.png')}
    <script type="application/ld+json">invalid JSON</script></head><body>${ld([{ '@graph': [recommended, current] }])}</body>`));
  assert.deepEqual(metadata, { title: '현재 상품', thumbnailUrl: musinsaImage });
  assert.deepEqual(readLinkMetadata(`<head>${ld(recommended)}</head>`, musinsaProduct), {});
  assert.deepEqual(readLinkMetadata(`<head>${ld([{ ...current, url: undefined }, { ...recommended, url: undefined }])}</head>`, musinsaProduct), {});
  assert.deepEqual(readLinkMetadata(`<head>${og('공개 상품명', 'https://image.msscdn.net/logo.png')}${ld(current)}</head>`, musinsaProduct),
    { title: '공개 상품명', thumbnailUrl: musinsaImage });
  assert.deepEqual(readLinkMetadata(`<head>${ld({ '@type': 'Product', url: coupangProduct.replace('itemId=1', 'itemId=99'),
    name: '다른 옵션', image: coupangImage })}</head>`, coupangProduct), {});
});

test('shop short links require a supported destination and keep the original URL on save', async () => {
  for (const [short, product, thumbnailUrl, title] of [
    ['https://naver.me/Gy3RwvLG', naverProduct, naverImage, '스마트스토어 상품'],
    ['https://link.coupang.com/a/gs6sekkGrs', coupangProduct, coupangImage, '쿠팡 상품'],
    ['https://link.coupang.com/re/AFFSDP?pageKey=6896055252', coupangProduct, coupangImage, '쿠팡 상품'],
  ]) {
    const seen = [];
    const metadata = await loadLinkPreview(short, async url => {
      seen.push(url);
      if (url === short) return short.includes('naver.me')
        ? shopHtml(`<head>${og('리다이렉트 페이지', naverImage)}<meta property="og:url" content="${product}"></head>`)
        : new Response(null, { status: 302, headers: { Location: product } });
      return shopHtml(`<head>${og(title, thumbnailUrl)}</head>`);
    });
    assert.deepEqual(seen, [short, product]);
    assert.deepEqual(metadata, { title, thumbnailUrl });
    assert.equal(createLink(short, '', [], 'saved', now, metadata).url, short);
  }
  for (const badTarget of ['https://www.coupang.com/', 'https://smartstore.naver.com/',
    'https://map.naver.com/p/entry/place/1', naverProduct, 'https://www.coupang.com.evil.test/vp/products/1']) {
    let requests = 0;
    assert.equal(await loadLinkPreview('https://link.coupang.com/a/abc', async () => {
      requests++;
      return new Response(null, { status: 302, headers: { Location: badTarget } });
    }), undefined);
    assert.equal(requests, 1);
  }
  assert.equal(await loadLinkPreview('https://naver.me/Gy3RwvLG', async () => shopHtml(`<head>${og('상품 공통 제목', naverImage)}
    <meta property="og:url" content="https://smartstore.naver.com/"></head>`)), undefined);
});

test('non-product pages, login or blocked responses leave the link usable', async () => {
  for (const url of ['https://www.musinsa.com/', 'https://www.musinsa.com/search/goods', 'https://smartstore.naver.com/main',
    'https://www.coupang.com/np/search?q=shirt', 'https://www.coupang.com/vp/products/123/category']) {
    let requested = false;
    assert.equal(await loadLinkPreview(url, async () => { requested = true; return shopHtml(''); }), undefined);
    assert.equal(requested, false);
  }
  assert.equal(await loadLinkPreview(coupangProduct, async () => new Response(null, { status: 403 })), undefined);
  assert.deepEqual(readLinkMetadata(`<head><title>로그인 : 네이버</title>${og('이전 상품', naverImage)}</head>`, naverProduct), {});
  assert.deepEqual(readLinkMetadata(`<head><link rel="canonical" href="/main">${og('스토어 문구', naverImage)}</head>`, naverProduct), {});
  assert.deepEqual(parseSharedLink([{ shareType: 'text', value: `쿠팡을 추천합니다!\n실제 공유 상품명\n${coupangProduct}` }]),
    { url: coupangProduct, title: '실제 공유 상품명' });
  assert.equal(createLink(coupangProduct, '', [], 'saved', now).title, '쿠팡');
});

test('re-saving a shop link fills missing pieces and preserves existing title and photo', () => {
  const link = { ...createLink(naverProduct, '', [], 'saved', now), thumbnailUrl: 'https://shop-phinf.pstatic.net/static/default_image.png' };
  const metadata = { title: '새 상품 이름', thumbnailUrl: naverImage };
  assert.deepEqual(refreshSavedLinkPreview(link, '', metadata), { ...link, ...metadata });
  assert.deepEqual(refreshSavedLinkPreview({ ...link, title: '직접 저장한 상품 이름', thumbnailUrl: naverImage }, '',
    { ...metadata, thumbnailUrl: 'https://shop-phinf.pstatic.net/other.jpg' }), { ...link, title: '직접 저장한 상품 이름', thumbnailUrl: naverImage });
  const short = createLink('https://naver.me/Gy3RwvLG', '네이버플러스 스토어', [], 'short', now);
  assert.deepEqual(refreshSavedLinkPreview(short, '', metadata), { ...short, ...metadata });
});
test('search uses real saved title and URL, ignoring case and outer spaces', () => {
  const items = [createLink('https://example.com', '우리 여행', [], 'a', now)];
  assert.equal(searchLinks(items, ' 여행 ').length, 1);
  assert.equal(searchLinks(items, 'EXAMPLE').length, 1);
  assert.equal(searchLinks(items, '카페').length, 0);
  assert.equal(searchLinks(items, '').length, 1);
});
test('saved links, user profile, and preferences survive a new repository', async () => {
  let raw = null;
  const storage = { async read() { return raw; }, async write(value) { raw = value; } };
  const first = createRepository(storage);
  await first.load();
  const result = await first.update(data => ({ ...data, links: [createLink('https://example.com', '', data.links, 'a', now)], profile: { displayName: '사용자' }, settings: { confirmExternalLinks: false } }));
  assert.deepEqual(await createRepository(storage).load(), result);
  assert.equal('discoveries' in result, false);
  assert.equal('sharedLinks' in result, false);
});
test('concurrent updates do not lose saved links', async () => {
  const repo = createRepository({ async read() { return null; }, async write() {} });
  await repo.load();
  const add = host => repo.update(data => ({ ...data, links: [...data.links, createLink(`https://${host}.com`, '', data.links, host, now)] }));
  await Promise.all([add('one'), add('two')]);
  const final = await repo.update(data => data);
  assert.equal(final.links.length, 2);
});
test('failed write is not published and the next attempt can succeed', async () => {
  let fail = true;
  const repo = createRepository({ async read() { return null; }, async write() { if (fail) throw Error('disk full'); } });
  await repo.load();
  await assert.rejects(repo.update(data => ({ ...data, profile: { displayName: '실패' } })));
  fail = false;
  const next = await repo.update(data => data);
  assert.equal(next.profile.displayName, '');
});
test('corrupt persisted data cannot be silently overwritten', async () => {
  let writes = 0;
  const repo = createRepository({ async read() { return '{broken'; }, async write() { writes++; } });
  await assert.rejects(repo.load());
  await assert.rejects(repo.update(data => data));
  assert.equal(writes, 0);
  assert.throws(() => parseData(JSON.stringify({ ...emptyData(), links: [{ id: 'a', url: 'javascript:bad', title: '', createdAt: now }] })));
});
