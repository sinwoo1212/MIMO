import { Parser } from 'htmlparser2';
import { parseMapLink, type MapPlace, type MapProvider } from '../../../src/data/mapLinks.ts';

type RecordValue = Record<string, unknown>;
type Fetch = typeof fetch;
type ProviderKeys = { kakao?: string; naverId?: string; naverSecret?: string };
const object = (value: unknown): RecordValue | undefined => value && typeof value === 'object' && !Array.isArray(value) ? value as RecordValue : undefined;
const clean = (value: unknown, max = 160) => typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) || null : null;
const decimal = (value: unknown) => typeof value === 'number' || (typeof value === 'string' && /^-?\d+(?:\.\d+)?$/.test(value.trim())) ? Number(value) : NaN;
function coordinates(latitude: unknown, longitude: unknown) {
  const y = decimal(latitude), x = decimal(longitude);
  // These providers' place pages here describe Korean venues. Reject projected coordinates and zero/default centres.
  return y >= 32 && y <= 40 && x >= 123 && x <= 133
    ? { latitude: y, longitude: x } : { latitude: null, longitude: null };
}

// The Place page embeds Apollo's JSON alongside other JavaScript statements.
// Read just the balanced JSON object; never run remote JavaScript.
function apolloAssignment(script: string): RecordValue | undefined {
  const assignment = /(?:^|[;\n\r])\s*(?:window\.)?__APOLLO_STATE__\s*=\s*(?=\{)/.exec(script);
  if (!assignment) return undefined;
  const start = assignment.index + assignment[0].length;
  let depth = 0, quoted = false, escaped = false;
  for (let i = start; i < script.length; i++) {
    const char = script[i];
    if (quoted) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') quoted = false;
      continue;
    }
    if (char === '"') quoted = true;
    else if (char === '{') depth++;
    else if (char === '}' && --depth === 0) {
      try { return object(JSON.parse(script.slice(start, i + 1))); } catch { return undefined; }
    }
  }
  return undefined;
}

async function readText(response: Response, limit: number) {
  const reader = response.body?.getReader();
  if (!reader) return '';
  const decoder = new TextDecoder();
  let size = 0, text = '';
  try {
    while (size < limit) {
      const { done, value } = await reader.read();
      if (done) break;
      const bytes = value.subarray(0, limit - size);
      size += bytes.length;
      text += decoder.decode(bytes, { stream: true });
    }
    return text + decoder.decode();
  } finally { void reader.cancel().catch(() => undefined); }
}

function pageData(html: string) {
  const meta = new Map<string, string>();
  const json: unknown[] = [], apollo: RecordValue[] = [];
  let script: { type: string; id?: string; text: string } | undefined;
  const parser = new Parser({
    onopentag(name, attrs) {
      if (name === 'meta') {
        const key = (attrs.property || attrs.name || attrs['http-equiv'])?.toLowerCase();
        if (key && attrs.content && !meta.has(key)) meta.set(key, attrs.content);
      }
      if (name === 'link' && attrs.rel?.toLowerCase() === 'canonical' && attrs.href) meta.set('canonical', attrs.href);
      if (name === 'script' && !attrs.src) script = { type: attrs.type?.toLowerCase() ?? '', id: attrs.id, text: '' };
    },
    ontext(text) { if (script) script.text += text; },
    onclosetag(name) {
      if (name !== 'script' || !script) return;
      const { type, id, text } = script;
      script = undefined;
      try {
        if (type === 'application/ld+json') json.push(JSON.parse(text));
        if (id === '__NEXT_DATA__') {
          const props = object(object(JSON.parse(text))?.props);
          const page = object(props?.pageProps);
          const state = object(page?.initialApolloState ?? page?.apolloState);
          if (state) apollo.push(state);
        }
        const state = apolloAssignment(text);
        if (state) apollo.push(state);
      } catch { /* A malformed or truncated script is optional. */ }
    },
  }, { decodeEntities: true });
  parser.end(html);
  return { meta, json, apollo };
}

function placeType(record: RecordValue) {
  const types = Array.isArray(record['@type']) ? record['@type'] : [record['@type']];
  return types.some(type => typeof type === 'string' && /(?:^|\/)(?:Place|LocalBusiness|Restaurant|CafeOrCoffeeShop|Store|Hotel|TouristAttraction|Park|Museum|FoodEstablishment|LodgingBusiness|MedicalBusiness|Pharmacy)$/i.test(type));
}

function exactIdentity(value: unknown, provider: MapProvider, id: string) {
  if (typeof value !== 'string') return false;
  const parsed = parseMapLink(value);
  return parsed?.provider === provider && parsed.place?.provider_place_id === id;
}

function structuredPlace(values: unknown[], place: MapPlace) {
  const entries = values.flatMap(value => Array.isArray(value) ? value : [value]).flatMap(value => {
    const record = object(value);
    return [record, object(record?.mainEntity), ...(Array.isArray(record?.['@graph']) ? record['@graph'].map(object) : [])];
  }).filter((entry): entry is RecordValue => !!entry && placeType(entry));
  const identified = entries.filter(entry => [entry.url, entry['@id']].some(value => exactIdentity(value, place.provider, place.provider_place_id)));
  if (identified.length === 1) return identified[0];
  const only = entries.length === 1 ? entries[0] : undefined;
  return only && !only.url && (typeof only['@id'] !== 'string' || only['@id'].startsWith('#')) ? only : undefined;
}

function regionFromAddress(address: string | null) {
  const match = address?.match(/^(?:대한민국\s+)?([^\d\s]+(?:특별시|광역시|특별자치시|특별자치도|도|시)|서울|부산|대구|인천|광주|대전|울산|세종|경기|강원|충북|충남|전북|전남|경북|경남|제주)((?:\s+[^\d\s]+(?:동[0-9]+가|[시군구읍면동리])){0,4})(?=\s|$)/u);
  return match ? `${match[1]}${match[2]}` : null;
}

function withPageData(place: MapPlace, data: ReturnType<typeof pageData>) {
  for (const identity of [data.meta.get('canonical'), data.meta.get('og:url')]) {
    const linked = identity && parseMapLink(new URL(identity, place.canonical_url).href);
    if (linked && (linked.provider !== place.provider || (linked.place && linked.place.provider_place_id !== place.provider_place_id))) return place;
  }
  const structured = structuredPlace(data.json, place);
  const postal = object(structured?.address);
  const geo = object(structured?.geo);
  const base = place.provider === 'naver' ? data.apollo.flatMap(state =>
    ['PlaceDetailBase', 'PlaceDetail'].map(type => object(state[`${type}:${place.provider_place_id}`])),
  ).find(record => record && (record.id == null || String(record.id) === place.provider_place_id)) : undefined;
  // Current Naver pages nest x/y under the exact PlaceDetailBase record.
  const coordinate = object(base?.coordinate);
  const nestedCoords = coordinates(coordinate?.y, coordinate?.x);
  const baseCoords = nestedCoords.latitude !== null ? nestedCoords : coordinates(base?.y, base?.x);
  const street = clean(postal?.streetAddress, 230);
  const region = clean([postal?.addressRegion, postal?.addressLocality].filter(value => typeof value === 'string').join(' '));
  const address = clean(base?.roadAddress, 300) ?? clean(base?.address, 300) ?? clean(structured?.address, 300)
    ?? (street ? clean([region && !street.startsWith(region) ? region : null, street].filter(Boolean).join(' '), 300) : null);
  const pageName = clean(data.meta.get('og:title')?.replace(/[\u001c-\u001f]/g, ' ').trim().replace(/^(?:카카오맵|네이버 지도)\s*[-:|]\s*/u, '').replace(/\s*[-:|]\s*(?:네이버(?: 지도| 플레이스)?|카카오맵)$/u, ''));
  return {
    ...place,
    name: clean(base?.name) ?? clean(structured?.name) ?? (pageName && !/^(?:네이버(?: 지도| 플레이스)?|카카오맵|Kakao Map|NAVER Map)$/i.test(pageName) ? pageName : null),
    category: clean(base?.category) ?? clean(structured?.category),
    address, region: regionFromAddress(clean(base?.address, 300)) ?? regionFromAddress(address) ?? clean(base?.commonAddress) ?? region,
    ...(baseCoords.latitude !== null ? baseCoords : coordinates(geo?.latitude, geo?.longitude)),
  };
}

async function enrich(place: MapPlace, keys: ProviderKeys, request: Fetch, signal: AbortSignal, titleHint?: string) {
  const searchName = place.name ?? clean(titleHint, 120);
  if (!searchName || /^(?:네이버(?: 지도| 플레이스)?|카카오맵|NAVER Map|Kakao Map)$/i.test(searchName)
    || (place.address && place.category && place.latitude !== null)) return place;
  const kakao = place.provider === 'kakao';
  if (kakao ? !keys.kakao : !(keys.naverId && keys.naverSecret)) return place;
  const endpoint = new URL(kakao ? 'https://dapi.kakao.com/v2/local/search/keyword.json' : 'https://openapi.naver.com/v1/search/local.json');
  // A saved title is only a search term, never proof of identity.
  endpoint.searchParams.set('query', [searchName, place.address].filter(Boolean).join(' ').slice(0, 300));
  endpoint.searchParams.set(kakao ? 'size' : 'display', kakao ? '15' : '5');
  const headers: Record<string, string> = kakao ? { Authorization: `KakaoAK ${keys.kakao}` } : {
    'X-Naver-Client-Id': keys.naverId!, 'X-Naver-Client-Secret': keys.naverSecret!,
  };
  try {
    const response = await request(endpoint, { headers, redirect: 'manual', signal });
    if (!response.ok) { void response.body?.cancel(); return place; }
    const result = object(JSON.parse(await readText(response, 64 * 1024)));
    const records = kakao ? result?.documents : result?.items;
    const match = Array.isArray(records) ? records.map(object).find(row => row && (kakao
      ? String(row.id) === place.provider_place_id && exactIdentity(row.place_url, 'kakao', place.provider_place_id)
      : exactIdentity(row.link, 'naver', place.provider_place_id))) : undefined;
    if (!match) return place;
    const address = clean(kakao ? match.road_address_name : match.roadAddress, 300) ?? clean(kakao ? match.address_name : match.address, 300) ?? place.address;
    const geo = kakao ? coordinates(match.y, match.x) : coordinates(decimal(match.mapy) / 1e7, decimal(match.mapx) / 1e7);
    return { ...place, name: clean(kakao ? match.place_name : typeof match.title === 'string' ? match.title.replace(/<\/?b>/gi, '') : null) ?? place.name, category: clean(kakao ? match.category_name : match.category) ?? place.category,
      address, region: regionFromAddress(clean(kakao ? match.address_name : match.address, 300)) ?? regionFromAddress(address) ?? place.region,
      ...(geo.latitude !== null ? geo : {}) };
  } catch { return place; }
}

export type Resolution = { place: MapPlace | null; retrySeconds: number; reason?: string; httpStatus?: number; webRetrySeconds?: number };
export type ResolutionContext = { titleHint?: string; cachedPlace?: MapPlace; webRetrySeconds?: number };
function rateLimitDelay(response: Response) {
  const retry = response.headers.get('retry-after');
  const seconds = retry && /^\d+$/.test(retry) ? Number(retry) : retry ? Math.ceil((Date.parse(retry) - Date.now()) / 1000) : 0;
  return Math.min(2592000, Math.max(3600, Number.isFinite(seconds) ? seconds : 0));
}
export async function resolveMapPlace(input: string, keys: ProviderKeys = {}, request: Fetch = fetch, context: ResolutionContext = {}): Promise<Resolution> {
  const initial = parseMapLink(input);
  const unsupported = { place: null, retrySeconds: 7 * 86400, reason: 'unsupported_link' };
  const unavailable = { place: null, retrySeconds: 3600, reason: 'place_identity_missing' };
  if (!initial) return unsupported;
  const signal = AbortSignal.timeout(15000);
  const headers = { Accept: 'text/html', 'Accept-Language': 'ko-KR,ko;q=0.9' };
  let next = initial;
  let followingDetailRedirect = false;
  const cached = context.cachedPlace;
  let place: MapPlace | null = cached?.provider === initial.provider && /^\d{1,20}$/.test(cached.provider_place_id)
    && (!initial.place || initial.place.provider_place_id === cached.provider_place_id) ? cached : null;
  if (!place && initial.place) place = { provider: initial.provider, ...initial.place, name: null, category: null, region: null, address: null, latitude: null, longitude: null };
  let reason = 'place_identity_missing';
  let httpStatus: number | undefined;
  let webRetrySeconds = context.webRetrySeconds ?? 0;
  const visited = new Set<string>();
  try {
    // Prefer the official search API for an already identified but unlocated place.
    // A title hint is never sufficient without an exact returned provider ID.
    const earlySearch = !!place && place.latitude === null && !!(place.name || context.titleHint)
      && (place.provider === 'kakao' ? !!keys.kakao : !!(keys.naverId && keys.naverSecret));
    const previousName = place?.name;
    if (place && earlySearch) {
      place = await enrich(place, keys, request, signal, context.titleHint);
      if (place.latitude !== null) return { place, retrySeconds: 30 * 86400, reason: 'resolved' };
    }
    for (let hop = 0; hop < 5 && !webRetrySeconds; hop++) {
      const identity = next.place;
      if (identity && place?.provider_place_id !== identity.provider_place_id) place = { provider: next.provider, ...identity, name: null, category: null, region: null, address: null, latitude: null, longitude: null };
      const current = followingDetailRedirect ? next.url.href : identity?.canonical_url ?? next.url.href;
      if (visited.has(current)) break;
      visited.add(current);
      const response = await request(current, { redirect: 'manual', signal, headers });
      httpStatus = response.status;
      if (response.status === 429) {
        webRetrySeconds = rateLimitDelay(response);
        void response.body?.cancel();
        reason = 'provider_rate_limited';
        break;
      }
      let destination: string | undefined;
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        destination = response.headers.get('location') ?? undefined;
        void response.body?.cancel();
      } else if (response.ok && response.headers.get('content-type')?.toLowerCase().startsWith('text/html')) {
        const page = pageData(await readText(response, 2 * 1024 * 1024));
        if (place) { place = withPageData(place, page); break; }
        const refresh = page.meta.get('refresh')?.match(/^\s*\d+(?:\.\d+)?\s*;\s*url\s*=\s*(.+)$/i)?.[1];
        // A short-link page can contain a self-referencing canonical URL.
        // Prefer an actual same-provider detail target, not the self reference.
        const targets = [refresh?.trim().replace(/^['"]|['"]$/g, ''), page.meta.get('canonical'), page.meta.get('og:url')]
          .flatMap(value => {
            if (!value) return [];
            try {
              const target = parseMapLink(new URL(value, current).href);
              return target?.provider === initial.provider && !visited.has(target.url.href) ? [target] : [];
            } catch { return []; }
          });
        destination = (targets.find(target => !!target.place) ?? targets[0])?.url.href;
      } else {
        void response.body?.cancel();
        reason = response.ok ? 'page_not_html' : 'provider_http_error';
        break;
      }
      if (!destination) { reason = 'redirect_missing'; break; }
      const target = parseMapLink(new URL(destination, current).href);
      if (!target || target.provider !== initial.provider) return place ? { place, retrySeconds: 86400 } : unsupported;
      if (identity && target.place?.provider_place_id !== identity.provider_place_id) break;
      followingDetailRedirect = !!identity;
      next = target;
    }
    if (!place) return { ...unavailable, reason: webRetrySeconds ? 'provider_rate_limited' : reason, httpStatus,
      retrySeconds: webRetrySeconds || unavailable.retrySeconds, ...(webRetrySeconds ? { webRetrySeconds } : {}) };
    // The desktop Place document is another first-party representation of the
    // very same verified ID. Try it when mobile HTML contains no coordinates.
    if (place.provider === 'naver' && place.latitude === null && !signal.aborted && !webRetrySeconds) {
      let desktop = `https://pcmap.place.naver.com/place/${place.provider_place_id}/home`;
      try {
        for (let hop = 0; hop < 3; hop++) {
          const response = await request(desktop, { redirect: 'manual', signal, headers });
          httpStatus = response.status;
          if (response.status === 429) {
            webRetrySeconds = rateLimitDelay(response);
            void response.body?.cancel();
            reason = 'provider_rate_limited';
            break;
          }
          if ([301, 302, 303, 307, 308].includes(response.status)) {
            const destination = response.headers.get('location');
            void response.body?.cancel();
            if (!destination) break;
            const target = parseMapLink(new URL(destination, desktop).href);
            if (target?.provider !== 'naver' || target.place?.provider_place_id !== place.provider_place_id || target.url.href === desktop) break;
            desktop = target.url.href;
            continue;
          }
          if (response.ok && response.headers.get('content-type')?.toLowerCase().startsWith('text/html')) {
            const alternate = withPageData(place, pageData(await readText(response, 2 * 1024 * 1024)));
            place = { ...place, name: alternate.name ?? place.name, address: alternate.address ?? place.address,
              category: alternate.category ?? place.category, region: alternate.region ?? place.region,
              ...(alternate.latitude !== null ? { latitude: alternate.latitude, longitude: alternate.longitude } : {}) };
          } else { void response.body?.cancel(); reason = response.ok ? 'page_not_html' : 'provider_http_error'; }
          break;
        }
      } catch { reason = 'desktop_request_failed'; }
    }
    if (!earlySearch || (!previousName && place.name)) place = await enrich(place, keys, request, signal, context.titleHint);
    return { place, retrySeconds: place.latitude !== null && place.address && place.category ? 30 * 86400 : webRetrySeconds || 3600,
      reason: place.latitude !== null ? 'resolved' : webRetrySeconds ? 'provider_rate_limited' : reason === 'provider_http_error' || reason === 'desktop_request_failed' ? reason : 'coordinates_missing', httpStatus,
      ...(webRetrySeconds ? { webRetrySeconds } : {}) };
  } catch { return { place, retrySeconds: 3600, reason: signal.aborted ? 'timeout' : 'request_failed', httpStatus }; }
}
