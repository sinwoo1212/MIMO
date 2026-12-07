import { createClient } from 'npm:@supabase/supabase-js@2.119.2';
import { parseMapLink } from '../../../src/data/mapLinks.ts';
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
  const writes = await Promise.all(jobs.map(async job => {
    const { place, retrySeconds } = await resolveMapPlace(job.url, keys);
    return service.rpc('finish_mimo_map_link', { original_url: job.url, place_data: place, retry_seconds: retrySeconds });
  }));
  if (writes.some(write => write.error)) return reply(503, { error: 'Map resolution unavailable' });
  return reply(200, { processed: jobs.length });
});
