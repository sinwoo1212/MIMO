import { dayInZone } from './calendarDay.ts';

export const searchSources = ['schedule', 'message', 'memory'] as const;
export const searchPeriods = ['any', 'reference', 'today', 'yesterday', 'last_week', 'this_week', 'next_week', 'custom'] as const;
export const scheduleStatuses = ['any', 'confirmed', 'pending', 'cancelled'] as const;
export const searchIntents = ['any', 'saved', 'shared', 'shared_place', 'want_place'] as const;

export type SearchPlan = {
  sources: (typeof searchSources)[number][];
  period: (typeof searchPeriods)[number]; start: string; end: string;
  person: string; room: string; place: string; near: boolean; radius: number;
  topic: string; terms: string[]; scheduleStatus: (typeof scheduleStatuses)[number];
  intent: (typeof searchIntents)[number];
};
export type CalendarRange = { from: string | null; until: string | null; today: string; zone: string };
export type SearchContext = { from: string; until: string; source: 'selected' | 'previous' };
export type SearchEvidence = {
  kind: 'schedule' | 'message' | 'shared' | 'saved'; id: string; room_id: string | null; room_name: string | null;
  sender_name: string | null; source_url: string | null; title: string; snippet: string;
  created_at: string; visit_date: string | null; start_minute: number | null;
  status: 'confirmed' | 'pending' | 'cancelled' | null; place_name: string | null;
  place_address: string | null; distance_meters: number | null;
  event?: 'share' | 'wish' | 'share_wish' | null;
};
export type SearchChoice = { id: string; label: string; context?: string };
export type SearchSelection = Partial<Record<'person' | 'room' | 'place', string>>;
export type NaturalSearchResponse =
  | { kind: 'clarify'; field: keyof SearchSelection; term: string; options: SearchChoice[] }
  | { kind: 'unmatched'; field: 'person' | 'room'; term: string }
  | { kind: 'results'; plan: SearchPlan; range: CalendarRange; evidence: SearchEvidence[]; local: boolean;
      location: 'none' | 'text' | 'radius'; hasMore?: boolean };

const word = (input: unknown, max = 100) => typeof input === 'string' && input.trim().length <= max ? input.trim() : undefined;
const isDay = (day: string) => /^\d{4}-\d{2}-\d{2}$/.test(day) && Number.isFinite(Date.parse(day)) && new Date(day).toISOString().slice(0, 10) === day;
const member = <T extends string>(values: readonly T[], value: unknown): value is T => values.some(item => item === value);

export function validateSearchPlan(input: unknown): SearchPlan | undefined {
  if (!input || typeof input !== 'object') return undefined;
  const plan = input as Record<keyof SearchPlan, unknown>;
  if (!Array.isArray(plan.sources) || plan.sources.length < 1 || plan.sources.length > 3 || !plan.sources.every(source => member(searchSources, source)) ||
      !member(searchPeriods, plan.period) || !member(scheduleStatuses, plan.scheduleStatus) || !member(searchIntents, plan.intent) ||
      word(plan.topic, 100) === undefined || typeof plan.near !== 'boolean' ||
      typeof plan.radius !== 'number' || !Number.isInteger(plan.radius) || plan.radius < 100 || plan.radius > 20000 ||
      !Array.isArray(plan.terms) || plan.terms.length > 8 || !plan.terms.every(term => word(term, 70))) return undefined;
  const start = word(plan.start), end = word(plan.end), person = word(plan.person), room = word(plan.room), place = word(plan.place);
  if (start === undefined || end === undefined || person === undefined || room === undefined || place === undefined ||
      (plan.period === 'custom' && (!isDay(start) || !isDay(end) || end < start || Date.parse(end) - Date.parse(start) > 366 * 86400000))) return undefined;
  return { sources: [...new Set(plan.sources)] as SearchPlan['sources'], period: plan.period, start, end, person, room, place,
    near: plan.near && !!place, radius: plan.radius, topic: word(plan.topic, 100) ?? '', terms: [...new Set(plan.terms.map(t => t.trim()))], scheduleStatus: plan.scheduleStatus,
    intent: plan.intent };
}

export function validateSearchContext(value: unknown): SearchContext | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const { from, until, source } = value as Partial<SearchContext>;
  if (typeof from !== 'string' || typeof until !== 'string' || !isDay(from) || !isDay(until) || until <= from ||
      Date.parse(until) - Date.parse(from) > 367 * 86400000 || (source !== 'selected' && source !== 'previous')) return undefined;
  return { from, until, source };
}

export function searchTimeZone(input: unknown) {
  try {
    if (typeof input === 'string' && input.length <= 80 && /^[A-Za-z0-9_+\/-]+$/.test(input)) {
      new Intl.DateTimeFormat('ko-KR', { timeZone: input });
      return input;
    }
  } catch { /* Devices without IANA timezone data use the app default. */ }
  return 'Asia/Seoul';
}

function offsetDay(day: string, offset: number) {
  const date = new Date(day + 'T12:00:00Z');
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

export function naturalDateRange(plan: SearchPlan, zone: string, now = new Date(), context?: SearchContext): CalendarRange {
  const today = dayInZone(zone, now);
  const monday = offsetDay(today, -((new Date(today + 'T12:00:00Z').getUTCDay() + 6) % 7));
  const base = { today, zone };
  if (context && (plan.period === 'reference' || (plan.period === 'any' && context.source === 'selected'))) {
    return { ...base, from: context.from, until: context.until };
  }
  switch (plan.period) {
    case 'today': return { ...base, from: today, until: offsetDay(today, 1) };
    case 'yesterday': return { ...base, from: offsetDay(today, -1), until: today };
    case 'last_week': return { ...base, from: offsetDay(monday, -7), until: monday };
    case 'this_week': return { ...base, from: monday, until: offsetDay(monday, 7) };
    case 'next_week': return { ...base, from: offsetDay(monday, 7), until: offsetDay(monday, 14) };
    case 'custom': return { ...base, from: plan.start, until: offsetDay(plan.end, 1) };
    case 'any': case 'reference': return { ...base, from: null, until: null };
  }
}

export function evidenceDayContext(date: string, source: SearchContext['source']): SearchContext {
  return { from: date, until: offsetDay(date, 1), source };
}

export const normalizeSearchText = (value: string) => value.normalize('NFKC').toLocaleLowerCase().replace(/\s+/g, '');

export function matchSearchChoices(term: string, options: readonly (SearchChoice & { aliases?: readonly string[] })[]) {
  const query = normalizeSearchText(term.replace(/^@/, ''));
  if (!query) return [];
  const named = options.map(option => ({ option, values: [option.label, ...(option.aliases ?? [])].map(normalizeSearchText) }));
  const exact = named.filter(row => row.values.includes(query));
  return (exact.length ? exact : named.filter(row => row.values.some(value => value.includes(query)))).map(row => row.option);
}
