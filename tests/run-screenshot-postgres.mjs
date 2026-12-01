import assert from 'node:assert/strict';
import { screenshotPath } from '../src/data/screenshot.ts';
import { newClientId } from '../src/chat/model.ts';
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// In-memory test databases only. No network, Supabase, Secrets or server writes.
async function withDatabase(work) {
  const db = new PGlite();
  const run = async file => {
    try { await db.exec(readFileSync(fileURLToPath(new URL('../' + file, import.meta.url)), 'utf8')); }
    catch (error) { throw new Error(`${file}: ${error.message}`, { cause: error }); }
  };
  try { await work(db, run); } finally { await db.close(); }
}
const initial = ['supabase/tests/bootstrap.sql', 'supabase/migrations/202611240001_friend_search.sql', 'supabase/migrations/202611240002_friend_acceptance.sql'];
const sharing = ['supabase/migrations/202611240003_direct_chat.sql', 'supabase/migrations/202611280001_link_share.sql', 'supabase/migrations/202611290001_memory_schedule.sql', 'supabase/tests/shared_memories_legacy.sql', 'supabase/migrations/202611290002_shared_memories.sql', 'supabase/migrations/202611290003_home_recent_memories.sql'];
const screenshot = 'supabase/migrations/202612010003_screenshots.sql';
const friendship = "insert into public.mimo_friendships(user_low,user_high) values('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002');";
const folderFixture = "create function storage.foldername(text) returns text[] language sql as $$ select (string_to_array($1, '/'))[1:array_length(string_to_array($1, '/'),1)-1]; $$;";

await withDatabase(async (db, run) => {
  for (const file of initial) await run(file);
  await db.exec(friendship);
  for (const file of sharing) await run(file);
  await run('supabase/tests/photo_storage_fixture.sql');
  await db.exec(folderFixture);
  await run(screenshot); await run(screenshot);
  const owner = '00000000-0000-0000-0000-000000000001';
  await db.exec("set role authenticated; set request.jwt.claim.sub='00000000-0000-0000-0000-000000000001'");
  const insertObject = path => db.query("insert into storage.objects(bucket_id,name) values ('mimo-screenshots',$1)", [path]);
  await assert.rejects(insertObject(owner + '/' + newClientId() + '.png'), { code: '42501' });
  const generated = screenshotPath(owner, crypto.randomUUID(), 'image/jpeg');
  await insertObject(generated);
  await db.exec('reset role');
  await db.query("delete from storage.objects where bucket_id='mimo-screenshots' and name=$1", [generated]);
  for (const file of ['supabase/tests/link_share.sql', 'supabase/tests/memory_schedule.sql', 'supabase/tests/shared_memories.sql', 'supabase/tests/home_recent_memories.sql', 'supabase/tests/screenshots.sql']) await run(file);
  console.log('PASS: imported screenshot SQL/rerun, OCR, retries, re-share, outsider denial, Storage RLS and existing link/memory/home regression.');
});

await withDatabase(async (db, run) => {
  for (const file of initial) await run(file);
  await db.exec(friendship);
  for (const file of sharing.slice(0, 2)) await run(file);
  await run('supabase/tests/chat_flow.sql');
  for (const file of sharing.slice(2)) await run(file);
  await run('supabase/tests/photo_storage_fixture.sql');
  await db.exec(folderFixture);
  for (const file of ['supabase/migrations/202611300001_photo_share.sql', 'supabase/migrations/202611300002_schedule_confirmation.sql', 'supabase/migrations/202611300003_schedule_memory_messages.sql', 'supabase/migrations/202612010001_group_chat.sql', 'supabase/migrations/202612010002_group_schedule.sql', screenshot, screenshot]) await run(file);
  for (const file of ['supabase/tests/link_share.sql', 'supabase/tests/photo_share.sql', 'supabase/tests/schedule_confirmation.sql', 'supabase/tests/schedule_memory_messages.sql', 'supabase/tests/group_chat.sql', 'supabase/tests/group_schedule.sql', 'supabase/tests/screenshots.sql', 'supabase/tests/screenshots_group.sql']) await run(file);
  console.log('PASS: latest dev schema with screenshot validation preserves direct/group chat, ordinary photos, schedule proposals/confirmation and group availability.');
});
console.log('LIMIT: single-connection PostgreSQL; actual AI, Storage HTTP, Realtime, concurrent connections and device lifecycle require integration checks.');
