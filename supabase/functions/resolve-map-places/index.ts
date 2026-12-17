import { createClient } from 'npm:@supabase/supabase-js@2.119.2';
import { parseMapLink, type MapPlace } from '../../../src/data/mapLinks.ts';
import { resolveMapPlace } from './resolver.ts';

const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Content-Type': 'application/json',
};
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers });

Deno.serve(async (request: Request) => {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  if (request.method !== 'POST') return reply(405, { error: 'Method not allowed' });
  const authorization = request.headers.get('Authorization');
  if (!authorization?.startsWith('Bearer ')) return reply(401, { error: 'Unauthorized' });
  const url = Deno.env.get('SUPABASE_URL');
  const publicKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !publicKey || !serviceKey) return reply(503, { error: 'Map resolution unavailable' });
  const options = { auth: { persistSession: false, autoRefreshToken: false } };
  const userClient = createClient(url, publicKey, options);
  const { data: { user }, error: authError } = await userClient.auth.getUser(authorization.slice(7));
  if (authError || !user) return reply(401, { error: 'Unauthorized' });
  if (Number(request.headers.get('content-length')) > 52000) return reply(413, { error: 'Request too large' });
  let params: { url?: unknown; userId?: unknown };
  try {
    const raw = await request.text();
    if (raw.length > 52000) return reply(413, { error: 'Request too large' });
    params = JSON.parse(raw);
    if (!params || typeof params !== 'object' || Array.isArray(params)) throw new Error();
  } catch { return reply(400, { error: 'Invalid request' }); }
  if (params.userId != null && params.userId !== user.id) return reply(403, { error: 'Account changed' });
  const original = params.url;
  if (original != null && (typeof original !== 'string' || !parseMapLink(original))) return reply(400, { error: 'Invalid map link' });

  // The service-side claim only returns URLs in this account's saves or current rooms.
  const service = createClient(url, serviceKey, options);
  const { data, error } = await service.rpc('claim_mimo_map_links', { viewer: user.id, requested_url: original ?? null });
  if (error) return reply(503, { error: 'Map resolution unavailable' });
  const jobs: { url: string }[] = data;
  const keys = {
    kakao: Deno.env.get('KAKAO_REST_API_KEY'), naverId: Deno.env.get('NAVER_SEARCH_CLIENT_ID'),
    naverSecret: Deno.env.get('NAVER_SEARCH_CLIENT_SECRET'),
  };
  if (!jobs.length) return reply(200, { processed: 0 });
  const jobUrls = jobs.map(job => job.url);
  const cached = new Map<string, MapPlace>();
  const titles = new Map<string, string>();
  // Only read cached places for URLs claimed for the authenticated viewer.
  const { data: resolutions } = await service.from('mimo_map_link_resolutions')
    .select('url,place:mimo_map_places(provider,provider_place_id,canonical_url,name,category,region,address,latitude,longitude)')
    .in('url', jobUrls);
  for (const row of resolutions ?? []) {
    const place = Array.isArray(row.place) ? row.place[0] : row.place;
    if (place) cached.set(row.url, place as MapPlace);
  }
  const searchUrls = jobUrls.filter(value => parseMapLink(value)?.provider === 'kakao' ? !!keys.kakao : !!(keys.naverId && keys.naverSecret));
  if (searchUrls.length) {
    const { data: saves } = await service.from('mimo_saved_map_memories').select('url,title')
      .eq('user_id', user.id).in('url', searchUrls).order('created_at', { ascending: false }).limit(100);
    for (const row of saves ?? []) if (row.title && !titles.has(row.url)) titles.set(row.url, row.title);
    const missing = searchUrls.filter(value => !titles.has(value));
    if (missing.length) {
      const { data: members } = await service.from('mimo_chat_members').select('room_id').eq('user_id', user.id);
      // Bound the query size; every queried room must belong to this viewer.
      const rooms = (members ?? []).map(row => row.room_id);
      for (let i = 0; i < rooms.length && missing.some(value => !titles.has(value)); i += 100) {
        const { data: shares } = await service.from('mimo_shared_memories').select('link_data')
          .in('room_id', rooms.slice(i, i + 100)).in('link_data->>url', missing)
          .order('created_at', { ascending: false }).limit(100);
        for (const row of shares ?? []) {
          const link = row.link_data;
          if (typeof link?.url === 'string' && typeof link?.title === 'string' && link.title && !titles.has(link.url)) titles.set(link.url, link.title);
        }
      }
    }
  }
  // Do not issue a burst of requests to a provider that has just rate-limited us.
  const providers = ['naver', 'kakao'] as const;
  const writes = (await Promise.all(providers.map(async provider => {
    const results = [];
    let webRetrySeconds = 0;
    for (const job of jobs.filter(job => parseMapLink(job.url)?.provider === provider)) {
      const resolution = await resolveMapPlace(job.url, keys, fetch, {
        cachedPlace: cached.get(job.url), titleHint: titles.get(job.url), webRetrySeconds,
      });
      const { place, retrySeconds, reason, httpStatus } = resolution;
      webRetrySeconds = Math.max(webRetrySeconds, resolution.webRetrySeconds ?? 0);
      const result = await service.rpc('finish_mimo_map_link', { original_url: job.url, place_data: place, retry_seconds: retrySeconds });
      // No raw URLs, account identifiers, credentials, names, or coordinates in logs.
      console.info('[map-resolution-v4]', JSON.stringify({ provider,
        reason, httpStatus, identified: !!place, located: place?.latitude != null && place?.longitude != null,
        officialApiConfigured: provider === 'naver' ? !!(keys.naverId && keys.naverSecret) : !!keys.kakao,
        saved: !result.error }));
      results.push(result);
    }
    return results;
  }))).flat();
  if (writes.some(write => write.error)) return reply(503, { error: 'Map resolution unavailable' });
  return reply(200, { processed: jobs.length });
});
