import type { Schedule } from './scheduleService.ts';

export function localDay(date = new Date()): string {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((value, index) => String(value).padStart(index === 0 ? 4 : 2, '0')).join('-');
}

export function dayInZone(zone?: string, date = new Date()): string {
  if (!zone) return localDay(date);
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date);
  return ['year', 'month', 'day'].map(type => parts.find(part => part.type === type)?.value).join('-');
}

export function calendarMonth(date: string, offset = 0): Date {
  const [year = 0, month = 1] = date.split('-').map(Number);
  return new Date(year, month - 1 + offset, 1, 12);
}

export function calendarWeeks(month: Date): (string | undefined)[][] {
  const start = month.getDay();
  const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  return Array.from({ length: Math.ceil((start + days) / 7) }, (_, week) =>
    Array.from({ length: 7 }, (_, index) => {
      const day = week * 7 + index - start + 1;
      return day < 1 || day > days ? undefined : localDay(new Date(month.getFullYear(), month.getMonth(), day, 12));
    }));
}

const dayFormat = new Intl.DateTimeFormat('ko-KR', { year: 'numeric', month: 'long', day: 'numeric', weekday: 'long', timeZone: 'UTC' });
export const dateLabel = (day: string) => dayFormat.format(new Date(day + 'T12:00:00Z'));
export const hours = Array.from({ length: 24 }, (_, hour) => hour);
const clock = (hour: number) => String(hour).padStart(2, '0') + ':00';
export const hourLabel = (hour: number) => clock(hour) + '–' + clock(hour + 1);
export const toggleHour = (current: number[], hour: number) => current.includes(hour)
  ? current.filter(value => value !== hour) : [...current, hour].sort((a, b) => a - b);
export const commonHours = (mine: number[], peer: number[]) => mine.filter(hour => peer.includes(hour));

export const proposalMinutes = 30;

export function overlapRanges(mine: number[], peer: number[]): { start: number; end: number }[] {
  const ranges: { start: number; end: number }[] = [];
  for (const hour of [...new Set(commonHours(mine, peer))].sort((a, b) => a - b)) {
    const start = hour * 60;
    const last = ranges.at(-1);
    if (last?.end === start) last.end += 60;
    else ranges.push({ start, end: start + 60 });
  }
  return ranges;
}

export function proposalStarts(mine: number[], peer: number[]): number[] {
  return overlapRanges(mine, peer).flatMap(({ start, end }) =>
    Array.from({ length: (end - start) / proposalMinutes }, (_, index) => start + index * proposalMinutes));
}

export function groupScheduleStatus(schedule: Schedule, userId: string) {
  if (!schedule.group_participants) return undefined;
  const participants = Object.entries(schedule.group_participants)
    .map(([id, participant]) => ({ ...participant, id }));
  const submitted = participants.filter(participant => !!participant.hours?.length).length;
  const common = submitted === participants.length
    ? hours.filter(hour => participants.every(participant => participant.hours?.includes(hour))) : [];
  const proposed = schedule.proposed_start;
  const version = schedule.proposal_version ?? 0;
  const accepted = participants.filter(p => p.id !== schedule.created_by && p.acceptedVersion === version).length;
  const mine = schedule.group_participants[userId];
  const organizer = userId === schedule.created_by;
  const phase: ReturnType<typeof schedulePhase> | 'cancelled' = schedule.cancelled_at ? 'cancelled' : schedule.confirmed_at ? 'confirmed'
    : proposed != null ? (!organizer && mine && mine.acceptedVersion !== version ? 'accept' : 'proposed')
      : !mine?.hours?.length ? 'respond' : submitted !== participants.length ? 'waiting'
        : common.length ? 'recommend' : 'noOverlap';
  const progress = proposed != null
    ? `수락 ${accepted}/${participants.length - 1}명`
    : `가능 시간 입력 ${submitted}/${participants.length}명`;
  return { participants, submitted, common, accepted, mine, organizer, phase, progress,
    name: schedule.group_name || '그룹 채팅', starts: common.flatMap(hour => [hour * 60, hour * 60 + 30]) };
}

export const minutesLabel = (minute: number) =>
  String(Math.floor(minute / 60)).padStart(2, '0') + ':' + String(minute % 60).padStart(2, '0');
export const proposalLabel = (start: number) => minutesLabel(start) + '–' + minutesLabel(start + proposalMinutes);

const shortFormat = new Intl.DateTimeFormat('ko-KR', { month: 'long', day: 'numeric', weekday: 'short', timeZone: 'UTC' });
export const shortDateLabel = (day: string) => shortFormat.format(new Date(day + 'T12:00:00Z'));

type SchedulePhase = 'confirmed' | 'proposed' | 'accept' | 'respond' | 'waiting' | 'recommend' | 'noOverlap';

export function schedulePhase(schedule: {
  created_by: string; organizer_hours: number[]; guest_hours: number[] | null;
  proposed_start?: number | null; proposed_by?: string | null; confirmed_at?: string | null;
}, userId: string): SchedulePhase {
  if (schedule.confirmed_at && schedule.proposed_start != null) return 'confirmed';
  if (schedule.proposed_start != null) return schedule.proposed_by === userId ? 'proposed' : 'accept';
  const organizer = schedule.created_by === userId;
  const mine = organizer ? schedule.organizer_hours : schedule.guest_hours;
  const theirs = organizer ? schedule.guest_hours : schedule.organizer_hours;
  if (!mine?.length) return 'respond';
  if (!theirs?.length) return 'waiting';
  return proposalStarts(mine, theirs).length ? 'recommend' : 'noOverlap';
}

export function koreanProposalLabel(start: number) {
  const end = start + proposalMinutes;
  const period = (time: number) => time % 1440 < 720 ? '오전' : '오후';
  const clock = (time: number) => (Math.floor(time / 60) % 12 || 12) + ':' + String(time % 60).padStart(2, '0');
  return period(start) + ' ' + clock(start) + '–' + (period(start) === period(end) ? '' : period(end) + ' ') + clock(end);
}
