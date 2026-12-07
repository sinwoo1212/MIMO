import { matchSearchChoices, naturalDateRange, normalizeSearchText, type NaturalSearchResponse, type SearchChoice, type SearchEvidence,
  type SearchPlan, type SearchSelection, type SearchContext } from '../../../src/data/naturalSearch.ts';
import { dayInZone } from '../../../src/data/calendarDay.ts';
import { GeminiSearchError, interpretSearch, rankSearchEvidence } from './gemini.ts';
import { chatTitle } from '../../../src/chat/model.ts';
import type { Chat } from '../../../src/chat/types.ts';
import type { MapPlace } from '../../../src/data/mapLinks.ts';

type Center = SearchChoice & { latitude: number; longitude: number };
type SearchArgs = {
  sources: SearchPlan['sources']; time_zone_name: string; start_day: string | null; end_day: string | null; current_day: string;
  person_id: string | null; chat_id: string | null; place_text: string; center_latitude: number | null;
  center_longitude: number | null; radius_meters: number | null; terms: string[]; topic_terms: string[]; schedule_status: SearchPlan['scheduleStatus'];
};

type SearchDependencies = {
  chats(): Promise<Chat[]>;
  centers(name: string): Promise<{ place: MapPlace }[]>;
  records(args: SearchArgs): Promise<SearchEvidence[]>;
  events?(args: Omit<SearchArgs, 'sources' | 'current_day' | 'schedule_status'> & { event_intent: string; page_offset: number }): Promise<SearchEvidence[]>;
};

export class SearchInterpretationError extends Error {
  readonly code: GeminiSearchError['code'] | 'interpretation';
  constructor(code: SearchInterpretationError['code']) { super(code); this.code = code; }
}

export async function runMemorySearch(question: string, zone: string, now: Date, friend: string | null,
  selection: SearchSelection, context: SearchContext | undefined, pageOffset: number,
  credentials: { key: string; model: string }, deps: SearchDependencies, request: typeof fetch = fetch) {
  const modelError = (error: unknown): never => {
    throw new SearchInterpretationError(error instanceof GeminiSearchError ? error.code : 'interpretation');
  };
  const plan = await interpretSearch(question, dayInZone(zone, now), zone, credentials, request, context).catch(modelError);
  const result = await findSearchEvidence(plan, zone, now, friend, selection, deps, context, pageOffset);
  if (result.kind !== 'results') return result;
  const evidence = await rankSearchEvidence(question, plan, result.evidence, credentials, request).catch(modelError);
  return { ...result, evidence };
}

function mergeCandidates(...lists: SearchEvidence[][]) {
  const merged = new Map<string, SearchEvidence>();
  for (let index = 0; index < Math.max(...lists.map(list => list.length)); index++) {
    for (const list of lists) {
      const row = list[index];
      if (row) {
        const key = JSON.stringify([row.kind, row.id, row.source_url]);
        if (!merged.has(key)) merged.set(key, row);
      }
    }
  }
  return [...merged.values()];
}

function placeCenters(matches: { place: MapPlace }[], name: string) {
  const unique: Center[] = [];
  for (const { place } of matches) {
    const { latitude, longitude } = place;
    if (!place.name || normalizeSearchText(place.name) !== normalizeSearchText(name) || latitude === null || longitude === null ||
        unique.some(center => Math.abs(center.latitude - latitude) < 0.001 && Math.abs(center.longitude - longitude) < 0.001)) continue;
    unique.push({ id: `${place.provider}:${place.provider_place_id}`, label: place.name, context: place.address ?? place.region ?? undefined, latitude, longitude });
  }
  return unique;
}

export async function findSearchEvidence(plan: SearchPlan, zone: string, now: Date, filterFriend: string | null,
  selection: SearchSelection, deps: SearchDependencies, context?: SearchContext, pageOffset = 0,
): Promise<NaturalSearchResponse> {
  const chats = plan.person || plan.room ? await deps.chats() : [];
  const people = new Map(chats.flatMap(chat => (chat.kind === 'group' ? chat.participants : [chat.peer]).map(profile => [profile.id, {
    id: profile.id, label: profile.name, context: '@' + profile.username, aliases: [profile.username],
  }] as const)));
  const scopes = [
    { field: 'person', term: plan.person, options: [...people.values()] },
    { field: 'room', term: plan.room, options: chats.map(chat => ({ id: chat.id, label: chatTitle(chat) })) },
  ] as const;
  const resolved: SearchSelection = {};
  for (const { field, term, options } of scopes) {
    if (!term) continue;
    const matches = matchSearchChoices(term, options);
    const preferred = selection[field] ?? (field === 'person' ? filterFriend : null);
    const chosen = matches.find(choice => choice.id === preferred) ?? (matches.length === 1 ? matches[0] : undefined);
    if (!chosen) return matches.length
      ? { kind: 'clarify', field, term, options: matches.map(({ id, label, context }) => ({ id, label, context })) }
      : { kind: 'unmatched', field, term };
    resolved[field] = chosen.id;
  }
  if (filterFriend && resolved.person && filterFriend !== resolved.person) return { kind: 'unmatched', field: 'person', term: plan.person };

  const centers = plan.near ? placeCenters(await deps.centers(plan.place), plan.place) : [];
  const center = centers.find(candidate => candidate.id === selection.place) ?? (centers.length === 1 ? centers[0] : undefined);
  if (!center && centers.length > 1) return { kind: 'clarify', field: 'place', term: plan.place,
    options: centers.map(({ id, label, context }) => ({ id, label, context })) };
  const range = naturalDateRange(plan, zone, now, context);
  const person = resolved.person ?? filterFriend;
  const { sources, current_day, schedule_status, ...filters }: SearchArgs = { sources: plan.sources, time_zone_name: zone, start_day: range.from, end_day: range.until,
    current_day: range.today, person_id: person, chat_id: resolved.room ?? null, place_text: plan.place,
    center_latitude: center?.latitude ?? null, center_longitude: center?.longitude ?? null, radius_meters: center ? plan.radius : null,
    terms: plan.terms, topic_terms: [], schedule_status: plan.scheduleStatus };
  const local = !person && !resolved.room && plan.intent !== 'shared' && plan.intent !== 'shared_place';
  const location = center ? 'radius' : plan.place ? 'text' : 'none';
  // Date, membership, explicit schedule status and verified radius remain hard constraints.
  const broad = { ...filters, terms: [], place_text: center ? filters.place_text : '' };
  const hasTextHints = filters.terms.length > 0 || broad.place_text !== filters.place_text;
  const recordSearch = (scope: SearchPlan['sources'], options = filters) => deps.records({ ...options, sources: scope, current_day, schedule_status });
  if (plan.intent === 'any' || plan.intent === 'saved') {
    const scope = plan.intent === 'saved' ? ['memory'] as const : sources;
    const [hinted, recent] = await Promise.all([recordSearch([...scope]), hasTextHints ? recordSearch([...scope], broad) : []]);
    const rows = mergeCandidates(hinted, recent);
    return { kind: 'results', plan, range, evidence: plan.intent === 'saved' ? rows.filter(row => row.kind === 'saved') : rows, local, location };
  }
  if (!deps.events) throw new Error('Missing event search');
  const [events, moreShares, related] = await Promise.all([
    deps.events({ ...filters, event_intent: plan.intent, page_offset: pageOffset }),
    plan.intent === 'shared_place' || (plan.intent === 'shared' && hasTextHints)
      ? deps.events({ ...broad, event_intent: 'shared', page_offset: pageOffset }) : [],
    plan.intent === 'want_place' && pageOffset === 0 ? recordSearch(sources, broad) : [],
  ]);
  return { kind: 'results', plan, range, evidence: mergeCandidates(events.slice(0, 24), moreShares.slice(0, 24), related),
    local, location, hasMore: events.length > 24 || moreShares.length > 24 };
}
