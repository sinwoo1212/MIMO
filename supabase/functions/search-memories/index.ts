import { createClient } from 'npm:@supabase/supabase-js@2.119.2';
import { searchTimeZone, validateSearchContext, type SearchSelection } from '../../../src/data/naturalSearch.ts';
import { runMemorySearch, SearchInterpretationError } from './search.ts';

const headers = {
  'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Content-Type': 'application/json',
};
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers });
const uuid = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);

Deno.serve(async request => {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  if (request.method !== 'POST') return reply(405, { code: 'method' });
  const authorization = request.headers.get('Authorization');
  if (!authorization?.startsWith('Bearer ')) return reply(401, { code: 'auth' });
  if (Number(request.headers.get('content-length')) > 4000) return reply(413, { code: 'input' });
  const url = Deno.env.get('SUPABASE_URL');
  const publicKey = Deno.env.get('SUPABASE_ANON_KEY');
  if (!url || !publicKey) return reply(503, { code: 'config' });
  const client = createClient(url, publicKey, { global: { headers: { Authorization: authorization } }, auth: { persistSession: false, autoRefreshToken: false } });
  const { data: { user }, error: authError } = await client.auth.getUser(authorization.slice(7));
  if (authError || !user) return reply(401, { code: 'auth' });

  let body: { question?: unknown; zone?: unknown; friendId?: unknown; selection?: SearchSelection; dateContext?: unknown; pageOffset?: unknown };
  try {
    const raw = await request.text();
    if (raw.length > 4000) return reply(413, { code: 'input' });
    body = JSON.parse(raw);
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error();
  } catch { return reply(400, { code: 'input' }); }
  const question = typeof body.question === 'string' ? body.question.trim() : '';
  if (!question.length || question.length > 500 || (body.friendId != null && !uuid(body.friendId))) return reply(400, { code: 'input' });
  const selection = body.selection ?? {};
  if (typeof selection !== 'object' || (selection.person != null && !uuid(selection.person)) || (selection.room != null && !uuid(selection.room)) ||
    (selection.place != null && (typeof selection.place !== 'string' || !/^(?:naver|kakao):\d{1,20}$/.test(selection.place)))) return reply(400, { code: 'input' });

  const context = validateSearchContext(body.dateContext);
  const pageOffset = body.pageOffset ?? 0;
  if ((body.dateContext != null && !context) || typeof pageOffset !== 'number' || !Number.isInteger(pageOffset) || pageOffset < 0 || pageOffset > 10000) return reply(400, { code: 'input' });
  const key = Deno.env.get('GEMINI_API_KEY')?.trim();
  const model = Deno.env.get('GEMINI_SEARCH_MODEL')?.trim();
  if (!key || !model) {
    const code = !key ? 'gemini_missing_key' : 'gemini_missing_model';
    console.warn('[mimo:search]', code);
    return reply(503, { code });
  }

  async function rpc(name: string, args?: Record<string, unknown>) {
    const { data, error } = await client.rpc(name, args);
    if (error) throw error;
    return data ?? [];
  }
  try {
    const results = await runMemorySearch(question, searchTimeZone(body.zone), new Date(), uuid(body.friendId) ? body.friendId : null, selection, context, pageOffset, { key, model }, {
      chats: () => rpc('get_mimo_chat_list'),
      centers: name => rpc('search_mimo_map_memories', { place_name: name, page_size: 100 }),
      records: args => rpc('search_mimo_natural_memories', args),
      events: args => rpc('search_mimo_memory_events', args),
    });
    return reply(200, results);
  } catch (error) {
    if (error instanceof SearchInterpretationError) {
      console.warn('[mimo:search]', error.code);
      return reply(error.code === 'gemini_quota' ? 429 : 502, { code: error.code });
    }
    return reply(503, { code: 'records' });
  }
});
