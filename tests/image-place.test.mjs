import assert from 'node:assert/strict';
import test from 'node:test';
import { confirmPlace, emptyPlace } from '../src/data/imagePlace.ts';
import { parseImageAnalysis, screenshotMemory } from '../src/data/screenshot.ts';
import { emptyData, parseData, visibleToAccount } from '../src/data/model.ts';
import { memoryFromShare, searchMemories } from '../src/data/memorySearch.ts';

const base = { title: '여행 기록', description: '여행 중 저장', keywords: ['주말'], text: '' };
const path = '00000000-0000-0000-0000-000000000001/11111111-1111-4111-8111-111111111111.png';
const createdAt = '2026-12-01T00:00:00Z';
test('local screenshots follow the saving account across account changes; legacy images use the path owner', () => {
  const owner = path.split('/')[0];
  const legacy = screenshotMemory({ ...base, path }, path, createdAt);
  const copy = { ...legacy, id: 'peer:' + path, savedBy: 'peer' };
  const { links } = parseData(JSON.stringify({ ...emptyData(), links: [legacy, copy] }));
  assert.deepEqual(links.filter(link => visibleToAccount(link, owner)), [legacy]);
  assert.deepEqual(links.filter(link => visibleToAccount(link, 'peer')), [copy]);
  assert.deepEqual(links.filter(link => visibleToAccount(link)), []);
});
const candidate = (evidence, fields) => ({ ...emptyPlace, evidence, confidence: 'clear', ...fields });
const full = candidate('모래집 부산 해운대로 10', { name: '모래집', type: '카페', region: '부산', address: '부산 해운대로 10' });
const named = candidate('솔다방', { name: '솔다방' });
const region = candidate('해운대', { region: '해운대', confidence: 'uncertain' });
for (const [label, places] of [['address', [full]], ['name only', [named]], ['region only', [region]], ['multiple', [full, named, region]]]) {
  test('OCR-grounded model output: ' + label, () => {
    const response = { ...base, text: places.map(p => p.evidence).join('\n'), place_candidates: places };
    assert.deepEqual(parseImageAnalysis(response), response);
  });
}
test('unrelated, unreadable, missing and malformed place output retain base analysis', () => {
  for (const place_candidates of [[], undefined, 'invalid', [null], [full], [{ ...named, evidence: '   ' }]]) {
    assert.deepEqual(parseImageAnalysis({ ...base, place_candidates }), { ...base, place_candidates: [] });
  }
  assert.equal(parseImageAnalysis({ ...base, keywords: null }), undefined);
});
test('discard unsupported branch/address, coordinates, duplicates and excess candidates', () => {
  const entries = Array.from({ length: 6 }, (_, i) => candidate('장소' + i, { name: '장소' + i }));
  const rich = { ...named, region: '부산', address: '해운대로 10', latitude: 35 };
  const result = parseImageAnalysis({ ...base, text: ['솔다방', ...entries.map(p => p.name)].join(' '), place_candidates: [rich, rich, ...entries] });
  assert.deepEqual(result.place_candidates, [named, ...entries.slice(0, 4)]);
});
test('only confirmed or edited fields survive saving, reopening and sharing; old and unselected images remain searchable', () => {
  for (const fields of [undefined, emptyPlace, full, { ...full, name: '사용자 수정' }]) {
    const place = fields && confirmPlace(fields);
    const shot = { ...base, path, ...(place && { place }) };
    const memory = screenshotMemory(shot, 'memory', createdAt);
    const [loaded] = parseData(JSON.stringify({ ...emptyData(), links: [memory] })).links;
    const shared = memoryFromShare({ id: 'share', room_id: 'room', sender_id: 'me', created_at: createdAt,
      link_data: { url: memory.url, title: base.title, tags: [], note: '', screenshot: shot } }, 'peer');
    for (const detail of [loaded, shared]) {
      assert.deepEqual(detail.screenshot, shot);
      for (const q of ['여행', '주말']) assert.deepEqual(searchMemories([detail], q), [detail]);
      if (fields?.name) {
        assert.deepEqual(place, { name: fields.name, type: '카페', region: '부산', address: '부산 해운대로 10', verification: 'user_confirmed' });
        for (const q of [fields.name, '부산 카페', '해운대']) assert.deepEqual(searchMemories([detail], q), [detail]);
      } else assert.equal(detail.screenshot.place, undefined);
    }
  }
});
