import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const bin=process.env.MIMO_TEST_PG_BIN || (process.platform==='win32'?'C:/Program Files/PostgreSQL/18/bin':'/usr/lib/postgresql/18/bin');
const executable=name=>join(bin,name+(process.platform==='win32'?'.exe':''));
const tempRoot=resolve(tmpdir());
const cluster=mkdtempSync(join(tempRoot,'mimo-chat-offline-'));
try {
  execFileSync(executable('initdb'),['-D',cluster,'-U','postgres','-A','trust','--no-locale','-E','UTF8','--no-sync'],{encoding:'utf8',timeout:60000});
  const files=['supabase/tests/bootstrap.sql','supabase/migrations/202611240001_friend_search.sql','supabase/migrations/202611240002_friend_acceptance.sql'];
  let sql=files.map(file=>readFileSync(join(root,file),'utf8')).join('\n');
  sql+="\ninsert into public.mimo_friendships(user_low,user_high) values('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002');\n";
  const migration=readFileSync(join(root,'supabase/migrations/202611240003_direct_chat.sql'),'utf8');
  sql+=migration+'\n'+migration+'\n'+readFileSync(join(root,'supabase/tests/chat_flow.sql'),'utf8');
  const groupFiles=['supabase/migrations/202611280001_link_share.sql','supabase/migrations/202611290001_memory_schedule.sql',
    'supabase/migrations/202611290002_shared_memories.sql','supabase/migrations/202611290003_home_recent_memories.sql',
    'supabase/tests/photo_storage_fixture.sql','supabase/migrations/202611300001_photo_share.sql','supabase/tests/photo_share.sql',
    'supabase/migrations/202611300002_schedule_confirmation.sql','supabase/migrations/202611300003_schedule_memory_messages.sql',
    'supabase/migrations/202612010001_group_chat.sql','supabase/tests/group_chat.sql',
    'supabase/migrations/202612010002_group_schedule.sql','supabase/tests/schedule_confirmation.sql',
    'supabase/tests/schedule_memory_messages.sql','supabase/tests/group_schedule.sql',
    'supabase/migrations/202612070001_map_places.sql','supabase/tests/map_places.sql',
    'supabase/migrations/202612070002_natural_memory_search.sql','supabase/tests/natural_search.sql',
    'supabase/migrations/202612070003_natural_memory_events.sql',
    'supabase/migrations/202612070002_natural_memory_search.sql','supabase/migrations/202612070003_natural_memory_events.sql',
    'supabase/tests/natural_memory_events.sql', 'supabase/migrations/202612170001_nearby_wishes.sql', 'supabase/tests/nearby_wishes.sql'];
  sql+='\n'+groupFiles.map(file=>readFileSync(join(root,file),'utf8')).join('\n');
  sql=sql.split(/\r?\n/).filter(line=>!/^\s*(--|\\)/.test(line)).join(' ');
  const result=spawnSync(executable('postgres'),['--single','-D',cluster,'-j','-c','log_min_error_statement=panic','postgres'],{
    input:"set mimo.offline_test='on'; set mimo.test_skip_rls='on'; "+sql+" select 'CHAT_PASS_COMPLETE';\n\n",encoding:'utf8',timeout:60000,maxBuffer:8*1024*1024,
  });
  const output=`${result.stdout??''}\n${result.stderr??''}`;
  if(result.error||result.status!==0||/\b(ERROR|FATAL|PANIC):/.test(output)||!output.includes('CHAT_PASS_COMPLETE'))throw Error(output,{cause:result.error});
  console.log('PASS: chat migration/rerun, existing friend backfill, accepted friend room, atomic rollback, deduplication, unread/read cursors, pagination, reconnect ordering, RPC authorization and ACL configuration.');
  console.log('PASS: existing direct room reuse, group creation and retry, invitee lists, group message exchange, per-member unread counts, leaving, and outsider RPC denial.');
  console.log('PASS: direct schedule compatibility, three/four-person schedules, proposal versions, late joiners and departures.');
  console.log('PASS: photo metadata, idempotent sharing and member/outsider photo-access predicate.');
  console.log('PASS: map resolution claims, place deduplication, personal/room access checks and text/radius filters.');
  console.log('PASS: natural memory evidence, time boundaries, appointment status, distances, chat context and membership checks.');
  console.log('PASS: undated and repeated place shares, wish conversations, date scoping and pagination.');
  console.log('PASS: nearby wish filtering, place deduplication, distances, radius and pagination, confirmed photo matching, group departure and outsider denial.');
  console.log('LIMIT: standalone PostgreSQL bypasses runtime RLS/ACL enforcement; direct table denial, concurrent transactions and Realtime delivery need the multi-user suite and device verification.');
} finally {
  const target=resolve(cluster);
  if(dirname(target).toLowerCase()!==tempRoot.toLowerCase()||!target.startsWith(tempRoot+sep)||!target.split(sep).at(-1).startsWith('mimo-chat-offline-'))throw Error('Unsafe cleanup path');
  rmSync(target,{recursive:true,force:true});
}
