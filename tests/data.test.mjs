import test from 'node:test';
import assert from 'node:assert/strict';
import { createLink, emptyData, normalizeUrl, parseData, searchLinks } from '../src/data/model.ts';
import { createRepository } from '../src/data/repository.ts';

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
test('save normalizes URL, trims title, and rejects duplicate', () => {
  const item = createLink('https://example.com', '  나의 취향  ', [], 'a', now);
  assert.equal(item.title, '나의 취향');
  assert.equal(item.url, 'https://example.com/');
  assert.throws(() => createLink('https://example.com/', '', [item], 'b', now));
  assert.equal(createLink('https://example.org', '', [], 'c', now).title, 'example.org');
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
