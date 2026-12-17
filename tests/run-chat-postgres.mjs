import { execFileSync, execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtempSync, rmSync, openSync, closeSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

// Fully disposable multi-user server: real RLS + concurrent transactions.
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const bin = process.env.MIMO_TEST_PG_BIN || (process.platform === 'win32' ? 'C:/Program Files/PostgreSQL/18/bin' : '/usr/lib/postgresql/18/bin');
const executable = name => join(bin, name + (process.platform === 'win32' ? '.exe' : ''));
const tempRoot = resolve(tmpdir());
const cluster = mkdtempSync(join(tempRoot, 'mimo-chat-test-'));
const port = String(54000 + Math.floor(Math.random() * 10000));
const options = { encoding: 'utf8', timeout: 30000, maxBuffer: 8 * 1024 * 1024, stdio: ['ignore','pipe','pipe'] };
const args = ['-X', '-h', '127.0.0.1', '-p', port, '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1'];
const run = sql => execFileSync(executable('psql'), [...args, '-Atq', '-c', sql], options).trim();
let started = false;
let server;
try {
  execFileSync(executable('initdb'), ['-D', cluster, '-U', 'postgres', '-A', 'trust', '--no-locale', '-E', 'UTF8', '--no-sync'], { ...options, timeout: 60000 });
  console.log('Initialized disposable PostgreSQL cluster.');
  const log = openSync(join(cluster, 'server.log'), 'a');
  server = spawn(executable('postgres'), ['-D', cluster, '-h', '127.0.0.1', '-p', port, '-c', 'fsync=off', '-c', 'wal_level=logical'], { stdio: ['ignore', log, log], windowsHide: true });
  closeSync(log);
  let lastConnectionError;
  for (let attempt=0; attempt<30; attempt++) {
    try { run('select 1'); started = true; break; }
    catch (error) { lastConnectionError=error; if (server.exitCode !== null) break; await new Promise(resolve=>setTimeout(resolve,200)); }
  }
  if (!started) throw new Error('Cannot connect to disposable PostgreSQL: '+String(lastConnectionError?.stderr??'')+'\nServer log: '+readFileSync(join(cluster,'server.log'),'utf8'));
  for (const file of ['supabase/tests/bootstrap.sql', 'supabase/migrations/202611240001_friend_search.sql', 'supabase/migrations/202611240002_friend_acceptance.sql']) {
    execFileSync(executable('psql'), [...args, '-q', '-f', join(root, file)], options);
  }
  run("insert into public.mimo_friendships(user_low,user_high) values('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002')");
  if (process.argv.includes('--nearby-only')) {
    for (const file of [
      'supabase/migrations/202611240003_direct_chat.sql', 'supabase/migrations/202611280001_link_share.sql',
      'supabase/migrations/202611290001_memory_schedule.sql', 'supabase/migrations/202611290002_shared_memories.sql',
      'supabase/migrations/202611290003_home_recent_memories.sql', 'supabase/tests/photo_storage_fixture.sql',
      'supabase/migrations/202611300001_photo_share.sql', 'supabase/migrations/202611300002_schedule_confirmation.sql',
      'supabase/migrations/202611300003_schedule_memory_messages.sql', 'supabase/migrations/202612010001_group_chat.sql',
      'supabase/migrations/202612010002_group_schedule.sql', 'supabase/migrations/202612070001_map_places.sql',
      'supabase/migrations/202612170001_nearby_wishes.sql', 'supabase/tests/nearby_wishes.sql',
      'supabase/migrations/202612170002_taste_recommendation_budget.sql', 'supabase/tests/taste_recommendation_budget.sql',
    ]) execFileSync(executable('psql'), [...args, '-q', '-f', join(root, file)], options);
    console.log('PASS: nearby wishes and taste recommendation request budget on disposable multi-user PostgreSQL with RLS and ACL enabled.');
  } else {
  for (let i=0; i<2; i++) execFileSync(executable('psql'), [...args, '-q', '-f', join(root, 'supabase/migrations/202611240003_direct_chat.sql')], options);
  for (let i=0; i<2; i++) execFileSync(executable('psql'), [...args, '-q', '-f', join(root, 'supabase/migrations/202611280001_link_share.sql')], options);
  execFileSync(executable('psql'), [...args, '-q', '-f', join(root, 'supabase/tests/chat_flow.sql')], options);
  execFileSync(executable('psql'), [...args, '-q', '-f', join(root, 'supabase/tests/link_share.sql')], options);
  for (const file of ['supabase/migrations/202611290001_memory_schedule.sql', 'supabase/tests/shared_memories_legacy.sql',
    'supabase/migrations/202611290002_shared_memories.sql', 'supabase/tests/shared_memories.sql',
    'supabase/migrations/202611290003_home_recent_memories.sql', 'supabase/tests/home_recent_memories.sql']) {
    execFileSync(executable('psql'), [...args, '-q', '-f', join(root, file)], options);
  }
  for (const file of ['supabase/tests/photo_storage_fixture.sql', 'supabase/migrations/202611300001_photo_share.sql', 'supabase/tests/photo_share.sql']) {
    execFileSync(executable('psql'), [...args, '-q', '-f', join(root, file)], options);
  }
  const room = run("select id from public.mimo_chat_rooms where user_high='00000000-0000-0000-0000-000000000002'");
  const prefix = "set role authenticated; set request.jwt.claim.sub='00000000-0000-0000-0000-000000000002'; ";
  const concurrent = promisify(execFile);
  const results = await Promise.all(Array.from({ length: 8 }, () => concurrent(executable('psql'), [...args, '-Atq', '-c', prefix + `select (public.send_mimo_message('${room}','concurrent','concurrent-key-0001')).seq;`], options)));
  assert.equal(new Set(results.map(result => result.stdout.trim())).size, 1, 'concurrent retries return the same sequence');
  assert.equal(run("select count(*) from public.mimo_chat_messages where client_id='concurrent-key-0001'"), '1');
  const accepted = "set role authenticated; set request.jwt.claim.sub='00000000-0000-0000-0000-000000000004'; select public.accept_mimo_friend_request((select id from public.mimo_friend_requests where recipient_id=auth.uid()));";
  await Promise.all(Array.from({ length: 6 }, () => concurrent(executable('psql'), [...args, '-Atq', '-c', accepted], options)));
  assert.equal(run("select count(*) from public.mimo_chat_rooms where user_high='00000000-0000-0000-0000-000000000004'"), '1');
  assert.equal(run("select count(*) from public.mimo_chat_members where room_id=(select id from public.mimo_chat_rooms where user_high='00000000-0000-0000-0000-000000000004')"), '2');
  for (const file of ['supabase/migrations/202611300002_schedule_confirmation.sql',
    'supabase/migrations/202611300003_schedule_memory_messages.sql','supabase/migrations/202612010001_group_chat.sql',
    'supabase/tests/group_chat.sql']) {
    execFileSync(executable('psql'), [...args, '-q', '-f', join(root, file)], options);
  }
  const group = '10000000-0000-0000-0000-000000000012';
  const createGroup = "set role authenticated; set request.jwt.claim.sub='00000000-0000-0000-0000-000000000001'; " +
    `select public.start_mimo_chat(array['00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000003']::uuid[], '${group}');`;
  const createdGroups = await Promise.all(Array.from({ length: 6 }, () => concurrent(executable('psql'), [...args, '-Atq', '-c', createGroup], options)));
  assert.deepEqual([...new Set(createdGroups.map(result => result.stdout.trim()))], [group]);
  assert.equal(run(`select count(*) from public.mimo_chat_members where room_id='${group}'`), '3');
  for (const file of ['supabase/migrations/202612010002_group_schedule.sql', 'supabase/tests/schedule_confirmation.sql',
    'supabase/tests/schedule_memory_messages.sql', 'supabase/tests/group_schedule.sql',
    'supabase/migrations/202612070001_map_places.sql', 'supabase/tests/map_places.sql',
    'supabase/migrations/202612070002_natural_memory_search.sql', 'supabase/tests/natural_search.sql',
    'supabase/migrations/202612070003_natural_memory_events.sql', 'supabase/tests/natural_memory_events.sql',
    'supabase/migrations/202612170001_nearby_wishes.sql', 'supabase/tests/nearby_wishes.sql']) {
    execFileSync(executable('psql'), [...args, '-q', '-f', join(root, file)], options);
  }
  const asUser = number =>
    `set role authenticated; set request.jwt.claim.sub='00000000-0000-0000-0000-00000000000${number}'; `;
  run(asUser(1) + `select public.share_mimo_schedule('group-concurrent-schedule','${group}',
    '{"url":"https://example.com/meet","title":"Meet","source":"example.com"}', (now() at time zone 'Asia/Seoul')::date + 2,
    'Asia/Seoul', array[14]);`);
  for (const user of [2, 3]) run(asUser(user) + "select public.set_mimo_schedule_hours('group-concurrent-schedule',array[14]);");
  run(asUser(1) + "select public.propose_mimo_schedule_time('group-concurrent-schedule',840,0);");
  await Promise.all([2, 3, 2, 3].map(user => concurrent(executable('psql'), [...args, '-Atq', '-c', asUser(user) +
    "select (public.accept_mimo_schedule_time('group-concurrent-schedule',1)).confirmed_at;"], options)));
  assert.equal(run("select (confirmed_at is not null)::int from public.mimo_schedules where id='group-concurrent-schedule'"), '1');
  assert.equal(run("select count(*) from public.mimo_chat_messages where schedule_id='group-concurrent-schedule' and client_id like 'group-schedule-confirmed-%'"), '1');
  console.log('PASS: PostgreSQL backfill/rerun, empty rooms for both peers, atomic acceptance/rollback, unread/read monotonicity, paging/reconnect, real RLS/ACL, spoof prevention, photo Storage RLS, 8 concurrent send retries and 6 concurrent acceptances.');
  console.log('PASS: group authorization, message exchange, participant cursors, and 6 concurrent group creation retries.');
  console.log('PASS: direct/group schedule tests and concurrent acceptances produce a single confirmation.');
  console.log('PASS: nearby wish filtering, distance/radius ordering, place deduplication, pagination and account access.');
  console.log('LIMIT: Supabase Realtime network delivery and device lifecycle are not exercised.');
  }
} finally {
  if (server) {
    try { execFileSync(executable('pg_ctl'), ['-D', cluster, '-m', 'immediate', '-w', 'stop'], { ...options, stdio:'ignore' }); }
    catch { server.kill(); }
    if (server.exitCode===null) await Promise.race([new Promise(resolve=>server.once('exit',resolve)),new Promise(resolve=>setTimeout(resolve,2000))]);
  }
  const target = resolve(cluster);
  if (dirname(target).toLowerCase() !== tempRoot.toLowerCase() || !target.startsWith(tempRoot + sep) || !target.split(sep).at(-1).startsWith('mimo-chat-test-')) throw new Error('Unsafe cleanup path');
  try { rmSync(target, { recursive: true, force: true }); }
  catch (error) { console.warn(`Temporary cluster cleanup failed: ${error.code}`); }
}
