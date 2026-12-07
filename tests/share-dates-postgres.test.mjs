import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

test('share date migration: RLS, independent repeated events, edit/clear, stale version, membership and rerun', async () => {
  const db = new PGlite();
  const run = async name => db.exec(await readFile(new URL('../supabase/' + name, import.meta.url), 'utf8'));
  const A = '00000000-0000-0000-0000-000000000001';
  const B = '00000000-0000-0000-0000-000000000002';
  const C = '00000000-0000-0000-0000-000000000003';
  const D = '00000000-0000-0000-0000-000000000004';
  const login = async id => db.exec(`set role authenticated; set request.jwt.claim.sub='${id}'`);
  try {
    for (const name of ['tests/bootstrap.sql', 'migrations/202611240001_friend_search.sql', 'migrations/202611240002_friend_acceptance.sql',
      'migrations/202611240003_direct_chat.sql', 'migrations/202611280001_link_share.sql', 'migrations/202611290001_memory_schedule.sql',
      'migrations/202611290002_shared_memories.sql', 'tests/photo_storage_fixture.sql', 'migrations/202611300001_photo_share.sql',
      'migrations/202612010001_group_chat.sql', 'migrations/202612070003_share_dates.sql']) await run(name);
    await db.query('insert into public.mimo_friendships(user_low,user_high) values ($1,$2),($1,$3)', [A, B, C]);
    const rooms = (await db.query('select id,user_high from public.mimo_chat_rooms order by user_high')).rows;
    await login(A);
    const send = async (room, client) => (await db.query(`select (public.send_mimo_link($1,'https://example.com/cafe',$2,
      '{"url":"https://example.com/cafe","title":"카페","note":"","tags":["가고 싶어"]}')).seq as seq`, [room, client])).rows[0].seq;
    const one = await send(rooms[0].id, 'share-date-first');
    const two = await send(rooms[1].id, 'share-date-second');
    const repeat = await send(rooms[0].id, 'share-date-repeat');
    const save = async (seq, day, version) => (await db.query('select public.set_mimo_share_date($1,$2,$3) as result', [seq, day, version])).rows[0].result;
    assert.equal((await save(one, '2026-12-15', 0)).revision, 1);
    await save(two, '2026-12-10', 0);
    await save(repeat, '2026-12-20', 0);
    await save(one, '2026-12-18', 1);
    await assert.rejects(save(one, '2026-12-21', 1), { code: 'M0001' });
    await save(one, null, 2);
    const dates = (await db.query('select message_seq,visit_date::text,revision from public.mimo_share_dates order by message_seq')).rows;
    assert.deepEqual(dates.map(date => date.visit_date), [null, '2026-12-10', '2026-12-20']);
    assert.equal(dates[0].revision, 3);
    await assert.rejects(db.query('update public.mimo_share_dates set visit_date=null'), { code: '42501' });
    await assert.rejects(db.query('delete from public.mimo_share_dates'), { code: '42501' });
    const plain = (await db.query("select (public.send_mimo_message($1,'안녕','share-date-text-only')).seq as seq", [rooms[0].id])).rows[0].seq;
    await assert.rejects(save(plain, '2026-12-22', 0), { code: '42501' });
    await login(B);
    assert.equal((await db.query('select * from public.mimo_share_dates')).rows.length, 0);
    await assert.rejects(save(one, '2026-12-22', 3), { code: '42501' });
    await login(D);
    assert.equal((await db.query('select * from public.mimo_share_dates')).rows.length, 0);
    await assert.rejects(save(one, null, 3), { code: '42501' });
    await login(A);
    await assert.rejects(save(99999, null, 0), { code: '42501' });
    // Dates survive migration reruns and subsequent sessions.
    await db.exec('reset role'); await run('migrations/202612070003_share_dates.sql');
    await login(A);
    assert.equal((await db.query('select * from public.mimo_share_dates')).rows.length, 3);
    const group = (await db.query('select public.start_mimo_chat($1,$2) as id', [[B, C], '00000000-0000-0000-0000-000000000099'])).rows[0].id;
    const groupEvent = await send(group, 'share-date-group');
    await save(groupEvent, '2026-12-25', 0);
    await db.exec('reset role');
    await db.query('delete from public.mimo_chat_members where user_id=$1 and room_id=$2', [A, group]);
    await login(A);
    assert.equal((await db.query('select * from public.mimo_share_dates where message_seq=$1', [groupEvent])).rows.length, 0);
    await assert.rejects(save(groupEvent, null, 1), { code: '42501' });
    await db.exec('set role anon');
    await assert.rejects(save(one, null, 3), { code: '42501' });
  } finally { await db.close(); }
});
