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
  sql=sql.split(/\r?\n/).filter(line=>!/^\s*(--|\\)/.test(line)).join(' ');
  const result=spawnSync(executable('postgres'),['--single','-D',cluster,'-j','-c','log_min_error_statement=panic','postgres'],{
    input:"set mimo.offline_test='on'; "+sql+" select 'CHAT_PASS_COMPLETE';\n\n",encoding:'utf8',timeout:60000,maxBuffer:8*1024*1024,
  });
  const output=`${result.stdout??''}\n${result.stderr??''}`;
  if(result.error||result.status!==0||/\b(ERROR|FATAL|PANIC):/.test(output)||!output.includes('CHAT_PASS_COMPLETE'))throw Error(output,{cause:result.error});
  console.log('PASS: chat migration/rerun, existing friend backfill, accepted friend room, atomic rollback, deduplication, unread/read cursors, pagination, reconnect ordering, RPC authorization and ACL configuration.');
  console.log('LIMIT: standalone PostgreSQL bypasses runtime RLS/ACL enforcement; direct table denial, concurrent transactions and Realtime delivery need the multi-user suite and device verification.');
} finally {
  const target=resolve(cluster);
  if(dirname(target).toLowerCase()!==tempRoot.toLowerCase()||!target.startsWith(tempRoot+sep)||!target.split(sep).at(-1).startsWith('mimo-chat-offline-'))throw Error('Unsafe cleanup path');
  rmSync(target,{recursive:true,force:true});
}
