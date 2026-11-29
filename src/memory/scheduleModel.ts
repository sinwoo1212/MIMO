export function localDay(date = new Date()): string {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((value, index) => String(value).padStart(index === 0 ? 4 : 2, '0')).join('-');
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
