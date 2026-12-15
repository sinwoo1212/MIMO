import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

// Uses a disposable, offline cluster. Never connects to a user's database.
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const bin = process.env.MIMO_TEST_PG_BIN || (process.platform === 'win32' ? 'C:/Program Files/PostgreSQL/18/bin' : '/usr/lib/postgresql/18/bin');
const executable = name => join(bin, name + (process.platform === 'win32' ? '.exe' : ''));
const tempRoot = resolve(tmpdir());
const cluster = mkdtempSync(join(tempRoot, 'mimo-social-test-'));
try {
  execFileSync(executable('initdb'), ['-D', cluster, '-U', 'postgres', '-A', 'trust', '--no-locale', '-E', 'UTF8', '--no-sync'], { encoding: 'utf8', timeout: 300000 });
  const files = [
    'supabase/tests/bootstrap.sql',
    'supabase/migrations/202611240001_friend_search.sql',
    'supabase/tests/legacy_request.sql',
    'supabase/migrations/202611240002_friend_acceptance.sql',
    // A second application verifies rerun compatibility without losing requests.
    'supabase/migrations/202611240002_friend_acceptance.sql',
    'supabase/tests/friend_flow.sql',
  ];
  const sql = files.map(file => readFileSync(join(root, file), 'utf8').split(/\r?\n/)
    .filter(line => !/^\s*(--|\\)/.test(line)).join(' ')).join(' ');
  const result = spawnSync(executable('postgres'), ['--single', '-D', cluster, '-j', '-c', 'log_min_error_statement=panic', 'postgres'], {
    input: "set mimo.offline_test = 'on'; " + sql + " select 'PASS_COMPLETE';\n\n", encoding: 'utf8', timeout: 90000, maxBuffer: 8 * 1024 * 1024,
  });
  const output = `${result.stdout ?? ''}\n${result.stderr ?? ''}`;
  if (result.error || result.status !== 0 || /\b(ERROR|FATAL|PANIC):/.test(output) || !output.includes('PASS_COMPLETE')) {
    throw new Error(`PostgreSQL social tests failed:\n${output}`, { cause: result.error });
  }
  console.log('PASS: PostgreSQL migration rerun, legacy requests, notices, atomic acceptance, both friend lists, duplicate operations, RPC authorization, ACL configuration and private fields.');
  console.log('LIMIT: standalone PostgreSQL bypasses runtime RLS; concurrent sessions and Realtime delivery are not exercised by this offline suite.');
} finally {
  const target = resolve(cluster);
  if (dirname(target).toLowerCase() !== tempRoot.toLowerCase() || !target.startsWith(tempRoot + sep) || !target.split(sep).at(-1).startsWith('mimo-social-test-')) {
    throw new Error('Refusing cleanup outside the generated test directory');
  }
  rmSync(target, { recursive: true, force: true });
}
