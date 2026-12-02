export const placeLimits = { name: 120, type: 60, region: 120, address: 240 };
export type PlaceFields = Record<keyof typeof placeLimits, string>;
export const emptyPlace: PlaceFields = { name: '', type: '', region: '', address: '' };
export type ConfirmedPlace = PlaceFields & { verification: 'user_confirmed' };
export type PlaceCandidate = PlaceFields & { evidence: string; confidence: 'clear' | 'uncertain' };

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

export function confirmPlace(fields: PlaceFields): ConfirmedPlace | undefined {
  const place = { name: fields.name.trim(), type: fields.type.trim(), region: fields.region.trim(), address: fields.address.trim() };
  if (!place.name && !place.region && !place.address) return undefined;
  return { ...place, verification: 'user_confirmed' };
}

export function validConfirmedPlace(value: unknown): value is ConfirmedPlace {
  return record(value) && value.verification === 'user_confirmed' &&
    Object.entries(placeLimits).every(([key, limit]) => typeof value[key] === 'string' && value[key].length <= limit) &&
    !!(String(value.name).trim() || String(value.region).trim() || String(value.address).trim());
}

// Require a single visible passage tying the fields to one candidate.
export function readCandidates(value: unknown, ocr: string): PlaceCandidate[] {
  if (!Array.isArray(value)) return [];
  const normalize = (s: string) => s.normalize('NFKC').replace(/\s+/gu, ' ').trim().toLowerCase();
  const transcript = normalize(ocr);
  const candidates: PlaceCandidate[] = [];
  for (const raw of value) {
    if (!record(raw) || typeof raw.evidence !== 'string' || raw.evidence.length > 500 ||
        (raw.confidence !== 'clear' && raw.confidence !== 'uncertain')) continue;
    const quote = normalize(raw.evidence);
    if (!quote || !transcript.includes(quote)) continue;
    const fields = { ...emptyPlace };
    for (const key of Object.keys(fields) as (keyof PlaceFields)[]) {
      const field = raw[key];
      if (typeof field !== 'string' || field.length > placeLimits[key]) continue;
      if (key === 'type' || quote.includes(normalize(field))) fields[key] = field.trim();
    }
    if (!confirmPlace(fields) || candidates.some(p => p.name === fields.name && p.region === fields.region && p.address === fields.address)) continue;
    candidates.push({ ...fields, evidence: raw.evidence.trim(), confidence: raw.confidence });
    if (candidates.length === 5) break;
  }
  return candidates;
}
