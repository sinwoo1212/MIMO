import test from 'node:test';
import assert from 'node:assert/strict';
import { createLink, emptyData, normalizeUrl, parseData, refreshSavedNaverPreview, searchLinks } from '../src/data/model.ts';
import { readLinkMetadata } from '../src/data/linkMetadata.ts';
import { createRepository } from '../src/data/repository.ts';
import { loadLinkPreview } from '../src/data/linkPreview.ts';
import { isCopiedLinkPath, isSharingPath, parseSharedLink } from '../src/data/sharedLink.ts';

const now = '2026-11-23T00:00:00.000Z';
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
  assert.equal(parseSharedLink([
    { shareType: 'text', value: '카페를 공유했어요. https://map.naver.com/p/entry/place/1' },
    { shareType: 'url', value: 'https://youtu.be/aqz-KE-bpKQ' },
  ]), 'https://youtu.be/aqz-KE-bpKQ');
  assert.equal(parseSharedLink([
    { shareType: 'text', value: '네이버지도\n맛집 링크 (https://naver.me/example).' },
  ]), 'https://naver.me/example');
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
  const thumbnailUrl = 'https://search.pstatic.net/venue.jpg';
  const metadata = readLinkMetadata(
    '<head><meta property="og:title" content="유진옥 : 네이버&#28;"><meta property="og:image" content="' + thumbnailUrl + '"></head>',
    'https://m.place.naver.com/restaurant/2070631791/home',
  );
  assert.deepEqual(metadata, { title: '유진옥', thumbnailUrl });
  assert.deepEqual(refreshSavedNaverPreview(old, '', metadata), { ...old, title: '유진옥', thumbnailUrl });
  assert.deepEqual(refreshSavedNaverPreview({ ...old, title: 'naver.me' }, '유진옥', { thumbnailUrl }), { ...old, title: '유진옥', thumbnailUrl });
  const named = { ...old, title: '직접 붙인 이름' };
  assert.equal(refreshSavedNaverPreview(named, '', metadata), named);
  assert.equal(refreshSavedNaverPreview(old, '네이버지도'), old);
  assert.deepEqual(readLinkMetadata('<head><title>네이버</title><meta property="og:image" content="' + thumbnailUrl + '"></head>', url), {});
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
