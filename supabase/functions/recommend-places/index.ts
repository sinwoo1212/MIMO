import { createClient } from 'npm:@supabase/supabase-js@2.119.2';
import { selectTastePlaces, tasteSeeds } from './model.ts';

const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Content-Type': 'application/json' };
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers });
const radius = 5000;
Deno.serve(async request => {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  if (request.method !== 'POST') return reply(405, { error: 'Method not allowed' });
  const authorization = request.headers.get('Authorization');
  if (!authorization?.startsWith('Bearer ')) return reply(401, { error: 'Unauthorized' });
  const url = Deno.env.get('SUPABASE_URL'), publicKey = Deno.env.get('SUPABASE_ANON_KEY'), kakao = Deno.env.get('KAKAO_REST_API_KEY');
  if (!url || !publicKey || !kakao) return reply(503, { error: 'Recommendations unavailable' });
  const client = createClient(url, publicKey, { auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: authorization } } });
  const { data: { user }, error: authError } = await client.auth.getUser(authorization.slice(7));
  if (authError || !user) return reply(401, { error: 'Unauthorized' });
  let lat: number, lng: number;
  try {
    if (Number(request.headers.get('content-length')) > 1024) return reply(413, { error: 'Request too large' });
    const raw = await request.text(); if (raw.length > 1024) throw Error();
    const body = JSON.parse(raw); lat = body.latitude; lng = body.longitude;
    if (typeof lat !== 'number' || typeof lng !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) throw Error();
  } catch { return reply(400, { error: 'Invalid coordinates' }); }
  const { data, error } = await client.rpc('search_mimo_map_memories', { page_size: 100 });
  if (error || !Array.isArray(data)) return reply(503, { error: 'Recommendations unavailable' });
  const seeds = tasteSeeds(data, user.id);
  if (!seeds.length) return reply(200, { kind: 'insufficient', rows: [] });
  const budget = await client.rpc('claim_mimo_taste_request');
  if (budget.error) return reply(503, { error: 'Recommendations unavailable' });
  if (!budget.data) return reply(429, { error: 'Recommendation limit reached' });
  try {
    const groups = await Promise.all(seeds.map(async seed => {
      const endpoint = new URL('https://dapi.kakao.com/v2/local/search/keyword.json');
      endpoint.search = new URLSearchParams({ query: seed.keyword, x: String(lng), y: String(lat), radius: String(radius), size: '15', sort: 'distance' }).toString();
      const response = await fetch(endpoint, { headers: { Authorization: `KakaoAK ${kakao}` }, signal: AbortSignal.timeout(6500), redirect: 'error' });
      if (!response.ok) throw Error('Provider unavailable');
      const result = await response.json();
      if (!Array.isArray(result.documents)) throw Error('Invalid provider result');
      return { seed, documents: result.documents };
    }));
    return reply(200, { kind: 'results', rows: selectTastePlaces(data, groups, radius) });
  } catch { return reply(503, { error: 'Recommendations unavailable' }); }
});
