import { dayInZone } from './calendarDay.ts';
import { normalizeSearchText, type CalendarRange, type SearchPlan } from './naturalSearch.ts';
import type { SavedLink } from './model.ts';

export function localNaturalMatches(links: readonly SavedLink[], plan: SearchPlan, range: CalendarRange, allowLocal: boolean) {
  if (!allowLocal || (!plan.sources.includes('memory') && plan.intent !== 'saved')) return [];
  return links.filter(link => {
    const day = dayInZone(range.zone, new Date(link.createdAt));
    if ((range.from && day < range.from) || (range.until && day >= range.until)) return false;
    const place = link.screenshot?.place;
    const text = normalizeSearchText([link.title, link.note, ...(link.tags ?? []), place?.type, place?.name, place?.region, place?.address,
      link.screenshot?.text, link.screenshot?.description, ...(link.screenshot?.keywords ?? [])].join(' '));
    const hasHint = plan.terms.some(term => text.includes(normalizeSearchText(term)));
    if (plan.place && !text.includes(normalizeSearchText(plan.place))) return false;
    if (plan.intent === 'want_place') return hasHint || (link.tags ?? []).includes('가고 싶어');
    return plan.terms.length ? hasHint : !plan.topic;
  }).sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)).slice(0, 12);
}
