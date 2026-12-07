import assert from 'node:assert/strict';
import test from 'node:test';
import { naturalDateRange, searchTimeZone, validateSearchPlan } from '../src/data/naturalSearch.ts';
import { localNaturalMatches } from '../src/data/localNaturalSearch.ts';
import { interpretSearch } from '../supabase/functions/search-memories/gemini.ts';
import { findSearchEvidence, runMemorySearch } from '../supabase/functions/search-memories/search.ts';

const base = { sources: ['schedule'], period: 'any', start: '', end: '', person: '', room: '', place: '', near: false,
  radius: 1000, topic: '', terms: [], scheduleStatus: 'any', intent: 'any' };
const now = new Date('2026-12-06T15:00:00Z');
const zone = 'Asia/Seoul';
const mina = { id: 'minsu-1', name: '민수', username: 'minsu1' };
const minb = { id: 'minsu-2', name: '민수', username: 'minsu2' };
const center = { provider: 'kakao', provider_place_id: '12', name: '강남역', address: '서울 강남구', latitude: 37.498, longitude: 127.028 };
const cases = [
  ['누구랑 어딜 가기로 했지?', {}, { sources: ['schedule'], start_day: null, end_day: null, schedule_status: 'any' }],
  ['어제 누구랑 어떤 걸 이야기 했지?', { sources: ['message'], period: 'yesterday' }, { sources: ['message'], start_day: '2026-12-06', end_day: '2026-12-07' }],
  ['저번 주에 뭘 먹고 싶었는데 뭐였지?', { sources: ['message', 'memory'], period: 'last_week', topic: '음식' },
    { sources: ['message', 'memory'], start_day: '2026-11-30', end_day: '2026-12-07' }],
  ['강남역 근처에 민수랑 가기로 했던 곳이 어디지?', { sources: ['schedule', 'memory'], person: '민수', place: '강남역', near: true },
    { sources: ['schedule', 'memory'], person_id: mina.id, place_text: '강남역', center_latitude: 37.498, radius_meters: 1000 }],
];

const dependencies = changes => ({ chats: async () => [{ id: 'direct', peer: mina }], centers: async () => [{ place: center }],
  records: async () => [], ...changes });
const gemini = plan => Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(plan) }] } }] });

for (const [question, proposed, lookup] of [
  ['성수 카페', { sources: ['memory'], place: '성수', terms: ['카페'] }, 'records'],
  ['12월 1일에 어떤 걸 저장했지?', { sources: ['memory'], intent: 'saved', period: 'custom', start: '2026-12-01', end: '2026-12-01' }, 'records'],
  ['이때 어디를 가고 싶어 했지?', { sources: ['memory','message'], intent: 'want_place', period: 'reference' }, 'events'],
  ['언제 어디를 공유했었지?', { sources: ['memory','message'], intent: 'shared_place' }, 'events'],
  ['민수랑 어디 가고 싶다고 했지?', { sources: ['memory','message'], intent: 'want_place', person: '민수' }, 'events'],
]) test(`the live search workflow calls Gemini before looking up ${question}`, async () => {
  const steps = [];
  const records = async args => {
    steps.push('records');
    if (proposed.intent === 'saved') {
      assert.equal(args.start_day, '2026-12-01');
      assert.equal(args.end_day, '2026-12-02');
      return [{ kind: 'saved', id: 'a' }, { kind: 'shared', id: 'b' }];
    }
    return [];
  };
  const events = async args => {
    steps.push('events');
    assert.ok([proposed.intent, 'shared'].includes(args.event_intent));
    assert.equal(args.start_day, null);
    assert.equal(args.end_day, null);
    if (proposed.person) assert.equal(args.person_id, mina.id);
    return [];
  };
  const result = await runMemorySearch(question, zone, now, null, {}, undefined, 0, { key: 'test', model: 'gemini-test' },
    dependencies({ records, events }), async (_url, options) => {
      const input = JSON.parse(JSON.parse(options.body).contents[0].parts[0].text);
      assert.equal(input.question, question);
      if (input.evidence) {
        steps.push('relevance');
        return gemini({ matches: input.evidence.map(row => row.number) });
      }
      steps.push('gemini');
      return gemini({ ...base, ...proposed });
    });
  assert.equal(steps[0], 'gemini');
  assert.equal(steps[1], lookup);
  assert.equal(steps.filter(step => step === 'gemini').length, 1);
  if (proposed.intent === 'saved') {
    assert.deepEqual(steps, ['gemini', 'records', 'relevance']);
    assert.deepEqual(result.evidence, [{ kind: 'saved', id: 'a' }]);
  }
  if (proposed.intent === 'shared_place') assert.equal(result.local, false);
});

test('references use a prior range, manual selections constrain undated searches, and share history paginates', async () => {
  const prior = { from: '2026-12-01', until: '2026-12-02', source: 'previous' };
  const plan = { ...base, sources: ['memory','message'], period: 'reference', intent: 'want_place' };
  const deps = dependencies({ events: async args => {
    assert.equal(args.start_day, prior.from);
    assert.equal(args.end_day, prior.until);
    return [];
  } });
  const ref = await findSearchEvidence(plan, zone, now, null, {}, deps, prior);
  assert.equal(ref.range.from, prior.from);
  assert.equal(naturalDateRange({ ...plan, period: 'any' }, zone, now, prior).from, null);
  assert.equal(naturalDateRange({ ...plan, period: 'any' }, zone, now, { ...prior, source: 'selected' }).from, prior.from);
  const shares = await findSearchEvidence({ ...plan, intent: 'shared_place' }, zone, now, null, {}, dependencies({ events: async args => {
    assert.equal(args.page_offset, 24);
    return Array.from({ length: 25 }, (_, index) => ({ id: index + 24, source_url: 'https://place.map.kakao.com/12' }));
  } }), undefined, 24);
  assert.equal(shares.hasMore, true);
  assert.equal(shares.evidence.length, 24);
});

test('Gemini failure stops both cloud and local lookup with a distinguishable error', async () => {
  const unexpected = async () => { assert.fail('Data retrieval must follow successful interpretation'); };
  await assert.rejects(runMemorySearch('12월 1일에 어떤 걸 저장했지?', zone, now, null, {}, undefined, 0, { key: 'test', model: 'gemini-test' },
    dependencies({ records: unexpected, events: unexpected }), async () => new Response(null, { status: 429 })), { code: 'gemini_quota' });
});

test('Gemini configuration failures report model, API key, and access errors separately', async () => {
  const config = { key: 'test', model: 'gemini-test' };
  const request = (status, reason) => async () => Response.json({ error: { details: [{ reason }] } }, { status });
  const interpret = (fetcher, credentials = config) => interpretSearch('저장한 기억', '2026-12-07', zone, credentials, fetcher);
  await assert.rejects(interpret(request(400), { ...config, model: 'models/gemini-test' }), { code: 'gemini_invalid_model' });
  await assert.rejects(interpret(request(404)), { code: 'gemini_model_unavailable' });
  await assert.rejects(interpret(request(400, 'API_KEY_INVALID')), { code: 'gemini_key_rejected' });
  await assert.rejects(interpret(request(403, 'API_KEY_SERVICE_BLOCKED')), { code: 'gemini_access_denied' });
});

test('a free-form intent can recover a paraphrased record and only return real evidence', async () => {
  const relevant = { kind: 'message', id: 'private-123', title: '', snippet: '다음 월급 들어오면 저 브랜드 지갑 부모님 드리는 거 어때? https://example.com/private' };
  const irrelevant = { kind: 'message', id: 'private-456', title: '', snippet: '이건 내 다음 달 월급 계산기야' };
  const lookups = [];
  const responses = [];
  const question = '월급 들어오면 부모님한테 뭘 사드리자고 했더라?';
  const result = await runMemorySearch(question, zone, now, null, {}, undefined, 0, { key: 'test', model: 'gemini-test' }, dependencies({
    records: async args => { lookups.push(args); return args.terms.length ? [irrelevant] : [irrelevant, relevant]; },
  }), async (_url, options) => {
    const input = JSON.parse(JSON.parse(options.body).contents[0].parts[0].text);
    responses.push(input);
    if (!input.evidence) return gemini({ ...base, sources: ['message'], topic: '부모님 선물로 고려한 물건', terms: ['용돈', '선물'] });
    assert.equal(input.evidence.length, 2);
    assert.equal(JSON.stringify(input.evidence).includes('private'), false);
    const match = input.evidence.find(row => row.text.includes('지갑'));
    return gemini({ matches: [match.number, 999, match.number] });
  });
  assert.deepEqual(lookups.map(call => call.terms), [['용돈', '선물'], []]);
  assert.equal(responses.length, 2);
  assert.deepEqual(result.evidence, [relevant]);
});

for (const [question, changes, expected] of cases) test(question, async () => {
  let called;
  const plan = await interpretSearch(question, '2026-12-07', zone, { key: 'test', model: 'gemini-test' }, async (_url, options) => {
    const body = JSON.parse(options.body);
    assert.equal(body.generationConfig.responseMimeType, 'application/json');
    assert.ok(body.generationConfig.responseJsonSchema.properties.sources);
    assert.deepEqual(JSON.parse(body.contents[0].parts[0].text), { question, today: '2026-12-07', zone });
    return gemini({ ...base, ...changes });
  });
  const row = { id: 'evidence', snippet: '실제 기록' };
  const result = await findSearchEvidence(plan, zone, now, null, {}, dependencies({ records: async args => { called = args; return [row]; } }));
  assert.deepEqual(result.evidence, [row]);
  for (const [key, value] of Object.entries(expected)) assert.deepEqual(called[key], value);
  assert.deepEqual(called.topic_terms, []);
});

test('uses local calendar boundaries, validates filters, and refuses invented entities', async () => {
  assert.equal(naturalDateRange({ ...base, period: 'today' }, zone, new Date('2026-12-06T14:59:59Z')).today, '2026-12-06');
  assert.equal(naturalDateRange({ ...base, period: 'next_week' }, zone, now).from, '2026-12-14');
  assert.equal(naturalDateRange({ ...base, period: 'custom', start: '2026-12-07', end: '2026-12-07' }, zone, now).until, '2026-12-08');
  assert.equal(searchTimeZone('bad/zone'), zone);
  assert.equal(validateSearchPlan({ ...base, period: 'custom', start: '2026-02-31', end: '2026-03-02' }), undefined);
  assert.equal(validateSearchPlan({ ...base, radius: 999999 }), undefined);
  await assert.rejects(interpretSearch('누구랑 가기로 했지?', '2026-12-07', zone, { key: 'test', model: 'gemini-test' },
    async () => gemini({ ...base, person: '민수' })), /Unknown search entity/);
});

test('asks which person and which physical place, and preserves the existing friend scope', async () => {
  const dep = dependencies({ chats: async () => [{ id: 'group', kind: 'group', participants: [mina, minb] }],
    centers: async () => [{ place: center }, { place: { ...center, provider_place_id: '13', latitude: 38 } }] });
  const query = { ...base, person: '민수', place: '강남역', near: true };
  const ambiguous = await findSearchEvidence(query, zone, now, null, {}, dep);
  assert.deepEqual(ambiguous.options.map(option => option.id), [mina.id, minb.id]);
  const place = await findSearchEvidence(query, zone, now, null, { person: mina.id }, dep);
  assert.equal(place.field, 'place');
  assert.equal(place.options[0].latitude, undefined);
  assert.equal((await findSearchEvidence(query, zone, now, minb.id, { person: mina.id }, dep)).kind, 'unmatched');
  assert.equal((await findSearchEvidence(query, zone, now, mina.id, { person: mina.id, place: 'kakao:13' }, dep)).local, false);
});

test('without verified center keeps text scope and searches local items without sending them to Gemini', async () => {
  const plan = { ...base, sources: ['memory'], period: 'last_week', place: '강남역', near: true, topic: '식사', terms: ['초밥', '라멘'] };
  const locations = [];
  const response = await findSearchEvidence(plan, zone, now, null, {}, dependencies({ centers: async () => [], records: async args => {
    assert.equal(args.radius_meters, null);
    locations.push(args.place_text);
    return [];
  } }));
  assert.equal(response.location, 'text');
  assert.deepEqual(locations, ['강남역', '']);
  const files = [
    { id: 'meal', title: '강남역 초밥', createdAt: '2026-12-05T09:00:00Z' },
    { id: 'other', title: '강남역 책방', createdAt: '2026-12-05T12:00:00Z' },
    { id: 'today', title: '강남역 초밥', createdAt: '2026-12-06T15:00:00Z' },
  ];
  assert.deepEqual(localNaturalMatches(files, plan, response.range, response.local).map(item => item.id), ['meal']);
  assert.deepEqual(localNaturalMatches(files, plan, response.range, false), []);
});
