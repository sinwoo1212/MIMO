import test from 'node:test';
import assert from 'node:assert/strict';
import { calendarMonth, calendarWeeks, commonHours, dateLabel, dayInZone, groupScheduleStatus, hourLabel, hours, localDay, overlapRanges, proposalLabel, proposalStarts, schedulePhase, toggleHour } from '../src/memory/scheduleModel.ts';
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

test('recommendation chooses the first half hour, merges adjacent slots and excludes touching boundaries', () => {
  assert.deepEqual(overlapRanges([16, 14, 15], [17, 16, 15]), [{ start: 900, end: 1020 }]);
  assert.deepEqual(overlapRanges([14], [15]), []);
  assert.deepEqual(overlapRanges([0, 2, 23], [0, 2, 23]), [{ start: 0, end: 60 }, { start: 120, end: 180 }, { start: 1380, end: 1440 }]);
  assert.deepEqual(proposalStarts([14, 15], [15, 16]), [900, 930]);
  assert.equal(proposalLabel(900), '15:00–15:30');
  assert.equal(proposalLabel(1410), '23:30–24:00');
});

test('both participants see the appropriate state, including legacy schedules', () => {
  const shared = { created_by: 'host', organizer_hours: [14, 15], guest_hours: null };
  assert.equal(schedulePhase(shared, 'host'), 'waiting');
  assert.equal(schedulePhase(shared, 'guest'), 'respond');
  const both = { ...shared, guest_hours: [15, 16] };
  assert.equal(schedulePhase(both, 'guest'), 'recommend');
  assert.equal(schedulePhase(both, 'host'), 'recommend');
  assert.equal(schedulePhase({ ...both, guest_hours: [16] }, 'host'), 'noOverlap');
  const proposed = { ...both, proposed_start: 900, proposed_by: 'guest' };
  assert.equal(schedulePhase(proposed, 'guest'), 'proposed');
  assert.equal(schedulePhase(proposed, 'host'), 'accept');
  for (const user of ['host', 'guest']) {
    assert.equal(schedulePhase({ ...proposed, confirmed_at: '2026-12-01T03:00:00Z' }, user), 'confirmed');
  }
});

test('group progress, common hours and versioned individual acceptances use every active participant', () => {
  const schedule = { created_by: 'host', proposal_version: 2, group_name: '주말 모임', group_participants: {
    host: { name: 'A', hours: [14, 15] },
    first: { name: 'B', hours: [14, 15], acceptedVersion: 1 },
    second: { name: 'C', hours: [14] },
    third: { name: 'D', hours: null },
  } };
  assert.equal(groupScheduleStatus(schedule, 'host').progress, '가능 시간 입력 3/4명');
  assert.equal(groupScheduleStatus(schedule, 'third').phase, 'respond');
  schedule.group_participants.third.hours = [15];
  assert.equal(groupScheduleStatus(schedule, 'host').phase, 'noOverlap');
  schedule.group_participants.third.hours = [14, 16];
  assert.deepEqual(groupScheduleStatus(schedule, 'host').starts, [840, 870]);
  const proposed = { ...schedule, proposed_start: 840 };
  assert.equal(groupScheduleStatus(proposed, 'first').phase, 'accept');
  assert.equal(groupScheduleStatus(proposed, 'host').progress, '수락 0/3명');
  proposed.group_participants.first.acceptedVersion = 2;
  assert.equal(groupScheduleStatus(proposed, 'first').phase, 'proposed');
  assert.equal(groupScheduleStatus(proposed, 'second').progress, '수락 1/3명');
  assert.equal(groupScheduleStatus({ ...proposed, cancelled_at: 'now' }, 'host').phase, 'cancelled');
  assert.equal(groupScheduleStatus({ ...proposed, confirmed_at: 'now' }, 'second').phase, 'confirmed');
  assert.equal(dayInZone('Asia/Seoul', new Date('2026-12-01T16:00:00Z')), '2026-12-02');
});
