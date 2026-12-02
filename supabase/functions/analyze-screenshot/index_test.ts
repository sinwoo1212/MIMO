import { handleScreenshot } from './handler.ts';

function assert(value: unknown, message: string) { if (!value) throw new Error(message); }

Deno.test('authenticated image analysis, privacy and retryable failures without live services', async () => {
  const originalFetch = globalThis.fetch;
  const variables = { SUPABASE_URL: 'https://fixture.supabase.co', SUPABASE_ANON_KEY: 'fixture-anon', OPENAI_API_KEY: 'fixture-secret', SCREENSHOT_VISION_MODEL: 'fixture-vision' };
  const previous = Object.fromEntries(Object.keys(variables).map(key => [key, Deno.env.get(key)]));
  const path = '00000000-0000-0000-0000-000000000001/11111111-1111-4111-8111-111111111111.png';
  let mode = 'success';
  let aiCalls = 0;
  const analysis = { title: '운동화', description: '흰색 운동화', keywords: ['신발'], text: '79000원' };
  const request = (body: unknown = { path }, token = true) => new Request('https://function.invalid', { method: 'POST', headers: token ? { Authorization: 'Bearer fixture-token', 'Content-Type': 'application/json' } : {}, body: JSON.stringify(body) });
  try {
    for (const [key, value] of Object.entries(variables)) Deno.env.set(key, value);
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input);
      if (url.startsWith('https://fixture.supabase.co/auth/v1/user')) return mode === 'unauthorized'
        ? Response.json({ message: 'invalid' }, { status: 401 })
        : Response.json({ id: '00000000-0000-0000-0000-000000000001', aud: 'authenticated', email: 'fixture@example.invalid' });
      if (url.startsWith('https://fixture.supabase.co/storage/v1/object/')) return mode === 'forbidden'
        ? Response.json({ message: 'denied' }, { status: 403 })
        : new Response(new Uint8Array([137,80,78,71]), { headers: { 'Content-Type': 'image/png' } });
      if (url === 'https://api.openai.com/v1/chat/completions') {
        aiCalls++;
        const body = JSON.parse(String(init?.body));
        assert(body.messages[1].content[1].image_url.url.startsWith('data:image/png;base64,'), 'Send authorized image bytes, never arbitrary URLs');
        if (mode === 'failure') return Response.json({ error: 'upstream' }, { status: 503 });
        const content = mode === 'malformed' ? '{}' : mode === 'invalid-json' ? '{' : mode === 'place'
          ? JSON.stringify({ ...analysis, text: '솔다방 부산', place_candidates: [
            { name: '솔다방', region: '부산', address: '추측 주소', type: '카페', evidence: '솔다방 부산', confidence: 'clear' },
          ] }) : JSON.stringify({ ...analysis, coordinates: [1,2] });
        return Response.json({ choices: [{ message: { content } }] });
      }
      throw new Error(`Unexpected request ${url}`);
    }) as typeof fetch;
    assert((await handleScreenshot(request({}, false))).status === 401, 'Reject missing authentication');
    mode = 'unauthorized';
    assert((await handleScreenshot(request())).status === 401, 'Reject invalid authentication');
    mode = 'success';
    assert((await handleScreenshot(request({ path: 'https://internal.invalid/secret' }))).status === 400, 'Reject remote URLs');
    mode = 'forbidden';
    assert((await handleScreenshot(request())).status === 403, 'Respect storage access policy');
    assert(aiCalls === 0, 'Unauthorized content never reaches AI');
    mode = 'failure';
    assert((await handleScreenshot(request())).status === 502, 'Expose retryable upstream failure');
    mode = 'malformed';
    assert((await handleScreenshot(request())).status === 502, 'Never fabricate successful analysis');
    mode = 'invalid-json';
    assert((await handleScreenshot(request())).status === 502, 'Reject malformed JSON');
    mode = 'place';
    const before = Number(aiCalls);
    const place = await (await handleScreenshot(request())).json();
    assert(aiCalls === before + 1 && place.title === analysis.title && place.place_candidates[0]?.address === '' &&
      place.place_candidates[0]?.region === '부산', 'Single image request returns base analysis and grounded place');
    mode = 'success';
    const result = await handleScreenshot(request());
    assert(result.status === 200, 'Retry succeeds');
    assert(JSON.stringify(await result.json()) === JSON.stringify({ ...analysis, place_candidates: [] }), 'Only supported analysis fields leave the server');
  } finally {
    globalThis.fetch = originalFetch;
    for (const [key, value] of Object.entries(previous)) value === undefined ? Deno.env.delete(key) : Deno.env.set(key, value);
  }
});
