import type { MapPlace } from '../../../src/data/mapLinks.ts';

type Memory = { kind: string; sender_id: string; tags: string[]; place: MapPlace };
export type TasteSeed = { keyword: string; weight: number };
export type TastePlace = { id: string; name: string; category: string; region: string; address: string; url: string; distance: number; reason: string };

const norm = (value: string) => value.normalize('NFKC').toLowerCase().replace(/\s+/g, '').trim();
const clean = (value: unknown) => typeof value === 'string' ? value.trim().slice(0, 240) : '';
const identity = (name: string, address: string) => `${norm(name)}:${norm(address)}`;

export function tasteSeeds(rows: Memory[], account: string): TasteSeed[] {
  const seen = new Set<string>();
  const weights = new Map<string, number>();
  for (const row of rows) {
    if (row.kind !== 'saved' && row.sender_id !== account) continue;
    const place = row.place;
    const key = `${place.provider}:${place.provider_place_id}`;
    if (seen.has(key) || !place.category) continue;
    seen.add(key);
    // Only leisure/food recommendations; don't infer sensitive preferences.
    if (!/카페|커피|음식점|맛집|디저트|제과|베이커리|한식|양식|일식|중식|관광|여행|문화|전시|공원|해수욕장|박물관/.test(place.category)) continue;
    const keyword = place.category.split(/[>,]/).map(s => s.trim()).filter(Boolean).at(-1);
    if (!keyword || keyword.length > 40) continue;
    weights.set(keyword, (weights.get(keyword) ?? 0) + (row.kind === 'saved' ? 2 : 1) + (row.tags?.includes('가고 싶어') ? 1 : 0));
  }
  return [...weights].map(([keyword, weight]) => ({ keyword, weight })).sort((a,b) => b.weight - a.weight || a.keyword.localeCompare(b.keyword)).slice(0, 2);
}

export function selectTastePlaces(rows: Memory[], groups: { seed: TasteSeed; documents: unknown[] }[], radius: number): TastePlace[] {
  const knownIds = new Set(rows.flatMap(row => row.place.provider === 'kakao' ? [row.place.provider_place_id] : []));
  const knownNames = new Set(rows.flatMap(row => row.place.name && row.place.address ? [identity(row.place.name, row.place.address)] : []));
  const result = new Map<string, TastePlace & { weight: number }>();
  for (const { seed, documents } of groups) for (const raw of documents) {
    if (!raw || typeof raw !== 'object') continue;
    const d = raw as Record<string, unknown>;
    const id = clean(d.id), name = clean(d.place_name), category = clean(d.category_name);
    const address = clean(d.road_address_name) || clean(d.address_name);
    const distance = typeof d.distance === 'string' && d.distance.trim() ? Number(d.distance) : NaN;
    if (!/^\d{1,20}$/.test(id) || !name || !address || knownIds.has(id) || knownNames.has(identity(name,address)) ||
      !Number.isFinite(distance) || distance < 0 || distance > radius || !norm(category).includes(norm(seed.keyword))) continue;
    const current = result.get(id);
    if (current && current.weight >= seed.weight) continue;
    result.set(id, { id, name, category: category.split('>').at(-1)?.trim() || category,
      region: (clean(d.address_name) || address).split(/\s+/).slice(1, 3).join(' '), address,
      url: `https://place.map.kakao.com/${id}`, distance, reason: `저장하거나 공유한 ${seed.keyword} 장소와 비슷한 분류예요.`, weight: seed.weight });
  }
  return [...result.values()].sort((a,b) => b.weight - a.weight || a.distance - b.distance || a.id.localeCompare(b.id))
    .slice(0, 2).map(({weight: _weight, ...place}) => place);
}
