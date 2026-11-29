import test from 'node:test';
import assert from 'node:assert/strict';
import { calendarMonth, calendarWeeks, commonHours, dateLabel, hourLabel, hours, localDay, toggleHour } from '../src/memory/scheduleModel.ts';
import { createScheduleService, scheduleMemory } from '../src/memory/scheduleService.ts';

test('calendar uses the local day, handles month boundaries and displays six-week months', () => {
  const today = localDay(new Date(2026, 10, 29, 23, 50));
  assert.equal(today, '2026-11-29');
  const november = calendarWeeks(calendarMonth(today));
  assert.equal(november.length, 5);
  assert.deepEqual(november[4], ['2026-11-29', '2026-11-30', undefined, undefined, undefined, undefined, undefined]);
  assert.equal(localDay(calendarMonth('2026-12-31', 1)), '2027-01-01');
  const may = calendarWeeks(calendarMonth('2026-05-01'));
  assert.equal(may.length, 6);
  assert.equal(may[5][0], '2026-05-31');
  assert.equal(dateLabel('2026-11-30'), '2026년 11월 30일 월요일');
});

test('hour selection toggles independently and the last slot ends at 24:00', () => {
  assert.equal(hours.length, 24);
  assert.equal(hourLabel(hours[0]), '00:00–01:00');
  assert.equal(hourLabel(hours.at(-1)), '23:00–24:00');
  const first = toggleHour(toggleHour([], 23), 0);
  assert.deepEqual(first, [0, 23]);
  assert.deepEqual(toggleHour(first, 0), [23]);
  assert.deepEqual(commonHours(first, [1, 23]), [23]);
});

test('schedule sharing uses the real memory, keeps private notes out, and maps migration errors', async () => {
  const requests = [];
  const client = { rpc(name, args) {
    requests.push({ name, args });
    return Promise.resolve(name === 'share_mimo_schedule' ? { data: { id: 'draft-id-1' } } : { error: { code: 'PGRST202' } });
  } };
  const service = createScheduleService(client);
  const memory = scheduleMemory({
    id: 'saved', url: 'https://example.com/', title: '기억', source: 'example.com',
    note: '개인 메모', thumbnailUrl: 'https://search.pstatic.net/photo.jpg',
  });
  assert.deepEqual(await service.share('draft-id-1', 'room', memory, '2026-11-30', 'Asia/Seoul', [0, 23]), { id: 'draft-id-1' });
  assert.deepEqual(requests[0], { name: 'share_mimo_schedule', args: {
    proposal_id: 'draft-id-1', chat_id: 'room', memory_data: {
      url: 'https://example.com/', title: '기억', source: 'example.com', thumbnailUrl: 'https://search.pstatic.net/photo.jpg',
    }, visit_day: '2026-11-30', zone: 'Asia/Seoul', available_hours: [0, 23],
  } });
  await assert.rejects(service.get('draft-id-1'), /서버 업데이트/);
});
