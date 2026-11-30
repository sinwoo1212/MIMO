import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

// Single-user mode verifies SQL and transactions without a TCP listener.
// It does not substitute for the concurrent server tests in run-chat-postgres.
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const bin = process.env.MIMO_TEST_PG_BIN || (process.platform === 'win32' ? 'C:/Program Files/PostgreSQL/18/bin' : '/usr/lib/postgresql/18/bin');
const executable = name => join(bin, name + (process.platform === 'win32' ? '.exe' : ''));
const tempRoot = resolve(tmpdir());
const cluster = mkdtempSync(join(tempRoot, 'mimo-link-share-'));
function sql(input) {
  // Stand-alone -j uses a blank line as its delimiter, even inside dollar quotes.
  const statement = input.split(/\r?\n/).filter(line => line.trim()).join('\n');
  const result = spawnSync(executable('postgres'), ['--single', '-j', '-D', cluster, 'postgres'], {
    encoding: 'utf8', input: statement + '\n\n', timeout: 30000, maxBuffer: 8 * 1024 * 1024, windowsHide: true,
  });
  const output = result.stdout + result.stderr;
  if (result.error || result.status !== 0 || /\b(?:ERROR|FATAL|PANIC):/.test(output)) throw new Error(result.error?.message || output);
}
try {
  execFileSync(executable('initdb'), ['-D', cluster, '-U', 'postgres', '-A', 'trust', '--no-locale', '-E', 'UTF8', '--no-sync'], { encoding: 'utf8', timeout: 60000, windowsHide: true });
  for (const file of ['supabase/tests/bootstrap.sql', 'supabase/migrations/202611240001_friend_search.sql', 'supabase/migrations/202611240002_friend_acceptance.sql', 'supabase/migrations/202611240003_direct_chat.sql']) {
    sql(readFileSync(join(root, file), 'utf8'));
  }
  sql("insert into public.mimo_friendships(user_low,user_high) values('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002');");
  for (let i = 0; i < 2; i++) sql(readFileSync(join(root, 'supabase/migrations/202611280001_link_share.sql'), 'utf8'));
  sql("set mimo.test_skip_rls='on';\n" + readFileSync(join(root, 'supabase/tests/link_share.sql'), 'utf8'));
  console.log('PASS: link-share migration/rerun, atomic metadata+message, retry identity, mandatory tags, matching memo+URL, history metadata and RPC membership rejection.');
  for (let i = 0; i < 2; i++) sql(readFileSync(join(root, 'supabase/migrations/202611290001_memory_schedule.sql'), 'utf8'));
  sql(readFileSync(join(root, 'supabase/tests/memory_schedule.sql'), 'utf8'));
  console.log('PASS: schedule sharing migration/rerun, chat attachment, retry, independent participant hours and RPC access controls.');
  sql(readFileSync(join(root, 'supabase/tests/shared_memories_legacy.sql'), 'utf8'));
  for (let i = 0; i < 2; i++) sql(readFileSync(join(root, 'supabase/migrations/202611290002_shared_memories.sql'), 'utf8'));
  sql(readFileSync(join(root, 'supabase/tests/shared_memories.sql'), 'utf8'));
  console.log('PASS: shared-memory backfill/rerun, stable reference on retry and re-share, recipient search before chat, rollback and outsider RPC rejection.');
  for (let i = 0; i < 2; i++) sql(readFileSync(join(root, 'supabase/migrations/202611290003_home_recent_memories.sql'), 'utf8'));
  sql(readFileSync(join(root, 'supabase/tests/home_recent_memories.sql'), 'utf8'));
  console.log('PASS: recent home cards across rooms, sender and recipient views, newest repeat, persisted shares and private rooms.');
  sql(readFileSync(join(root, 'supabase/tests/photo_storage_fixture.sql'), 'utf8'));
  for (let i = 0; i < 2; i++) sql(readFileSync(join(root, 'supabase/migrations/202611300001_photo_share.sql'), 'utf8'));
  sql("set mimo.test_skip_rls='on';\n" + readFileSync(join(root, 'supabase/tests/photo_share.sql'), 'utf8'));
  console.log('PASS: photo migration/rerun, immutable upload path, retry identity, required tag, recipient history and Storage authorization helper.');
  for (let i = 0; i < 2; i++) sql(readFileSync(join(root, 'supabase/migrations/202611300002_schedule_confirmation.sql'), 'utf8'));
  sql(readFileSync(join(root, 'supabase/tests/schedule_confirmation.sql'), 'utf8'));
  console.log('PASS: schedule proposal, invalidation, acceptance, retry and chat authorization.');
  for (let i = 0; i < 2; i++) sql(readFileSync(join(root, 'supabase/migrations/202611300003_schedule_memory_messages.sql'), 'utf8'));
  sql(readFileSync(join(root, 'supabase/tests/schedule_memory_messages.sql'), 'utf8'));
  console.log('PASS: proposal messages, latest chat preview, room-scoped memory linkage, confirmation and rescheduling.');
  console.log('LIMIT: stand-alone PostgreSQL bypasses RLS; RLS, concurrent transactions, remote Supabase and Realtime/device lifecycle are not exercised.');
} finally {
  const target = resolve(cluster);
  if (dirname(target).toLowerCase() !== tempRoot.toLowerCase() || !target.startsWith(tempRoot + sep) || !target.split(sep).at(-1).startsWith('mimo-link-share-')) throw new Error('Unsafe cleanup path');
  rmSync(target, { recursive: true, force: true });
}
