import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeMessages } from '../src/chat/model.ts';
import { createChatService } from '../src/chat/service.ts';
import { createChatStore } from '../src/chat/store.ts';
import { syncMessages } from '../src/chat/sync.ts';

test('Realtime echo and retry responses merge once in stable descending sequence order', () => {
  const one = { seq: 1, client_id: 'retry-key' }, two = { seq: 2, client_id: 'another-key' };
  assert.deepEqual(mergeMessages([one], [two, one, two]), [two, one]);
});
test('send derives sender server-side and reuses a client identity on retry', async () => {
  const calls = [];
  const service = createChatService({ rpc(name,args) { calls.push({name,args}); return Promise.resolve({data:{seq:1},error:null}); } });
  await service.send('room',' hello ','stable-client-key');
  await service.send('room',' hello ','stable-client-key');
  assert.deepEqual(calls[0], calls[1]);
  assert.deepEqual(calls[0], {name:'send_mimo_message',args:{chat_id:'room',message_body:'hello',dedupe_id:'stable-client-key'}});
  await assert.rejects(service.send('room','  ','empty'));
  await assert.rejects(service.send('room','a'.repeat(4001),'large'));
  assert.equal(calls.length,2);
});
test('pagination and reconnect use exclusive sequence cursors with cancellation', async () => {
  const abort = new AbortController(); const calls=[];
  const service = createChatService({rpc(name,args) {calls.push(args);return {abortSignal(signal) {assert.equal(signal,abort.signal);return Promise.resolve({data:[],error:null});}};}});
  await service.messages('room',{before:90},abort.signal);
  await service.messages('room',{after:120},abort.signal);
  assert.deepEqual(calls,[{chat_id:'room',before_seq:90,after_seq:null},{chat_id:'room',before_seq:null,after_seq:120}]);
});
test('missing migrations, denied access, and offline reads are errors rather than empty rooms', async () => {
  for (const code of ['PGRST202','42501','network']) {
    const service = createChatService({rpc() {return Promise.resolve({error:{code},data:null});}});
    await assert.rejects(service.list()); await assert.rejects(service.messages('other-room'));
  }
});
test('chat creation submits the selected friend IDs and list fallback preserves older servers', async () => {
  const calls = [];
  const service = createChatService({ rpc(name, args) {
    calls.push([name, args]);
    if (name === 'get_mimo_chat_list') return Promise.resolve({ error: { code: 'PGRST202' }, data: null });
    return Promise.resolve({ error: null, data: name === 'start_mimo_chat' ? 'new-room' : [{ id: 'direct-room' }] });
  } });
  assert.deepEqual(await service.list(), [{ id: 'direct-room' }]);
  assert.equal(await service.start(['friend-1', 'friend-2'], 'request-id'), 'new-room');
  assert.deepEqual(calls, [
    ['get_mimo_chat_list', undefined],
    ['get_mimo_chats', undefined],
    ['start_mimo_chat', { friend_ids: ['friend-1', 'friend-2'], request_id: 'request-id' }],
  ]);
});
test('shared memories use the authenticated inbox cursor and fetch details by the shared ID', async () => {
  const request = new AbortController();
  const inbox = [{ id: 'shared-memory', first_message_seq: 3 }, { id: 'other-memory', first_message_seq: 7 }];
  const calls = [];
  const service = createChatService({ rpc(name, args) {
    calls.push([name, args]);
    return { abortSignal(signal) {
      assert.equal(signal, request.signal);
      const data = name === 'get_mimo_received_memories' ? inbox.filter(row => row.first_message_seq > args.after_seq).slice(0, 1)
        : inbox.filter(row => row.id === args.memory_id);
      return Promise.resolve({ data, error: null });
    } };
  } });

  assert.deepEqual(await service.receivedMemories(request.signal), inbox);
  assert.deepEqual(await service.sharedMemory(inbox[0].id, request.signal), inbox[0]);
  assert.equal(await service.sharedMemory('inaccessible', request.signal), null);
  assert.deepEqual(calls.slice(0, 3), [0, 3, 7].map(after_seq => ['get_mimo_received_memories', { after_seq }]));
  assert.deepEqual(calls[3], ['get_mimo_shared_memory', { memory_id: inbox[0].id }]);
});
test('the search card feed reads only recent shared attachments and keeps friend room scope', async () => {
  const signal = new AbortController().signal;
  const calls = [];
  const rows = [{ seq: 8, photo_share: { path: 'owner/photo' } }, { seq: 7, link_share: { url: 'https://example.com' } }];
  const query = { abortSignal(received) { assert.equal(received, signal); return Promise.resolve({ data: rows, error: null }); } };
  for (const name of ['select', 'is', 'or', 'order', 'limit', 'in']) {
    query[name] = (...args) => { calls.push([name, ...args]); return query; };
  }
  const service = createChatService({ from(table) { calls.push(['from', table]); return query; } });
  assert.deepEqual(await service.recentSearchMemories(signal, []), []);
  assert.deepEqual(calls, []);
  assert.deepEqual(await service.recentSearchMemories(signal, ['direct-room', 'group-room']), rows);
  assert.deepEqual(calls, [
    ['from', 'mimo_chat_messages'], ['select', 'seq, room_id, sender_id, created_at, photo_share, link_share, shared_memory_id'],
    ['is', 'schedule_id', null], ['or', 'photo_share.not.is.null,link_share.not.is.null'],
    ['order', 'created_at', { ascending: false }], ['order', 'seq', { ascending: false }], ['limit', 48],
    ['in', 'room_id', ['direct-room', 'group-room']],
  ]);
});
test('Realtime subscription reconnect refreshes and cleanup removes the channel', () => {
  let callback, removed, refreshes=0; const filters=[];
  const channel={on(event,filter,changed){filters.push(filter);return this;},subscribe(fn){callback=fn;return this;}};
  const service=createChatService({channel(){return channel;},async removeChannel(value){removed=value;}});
  const stop=service.watch('user',()=>refreshes++,'room');
  callback('SUBSCRIBED'); callback('CLOSED'); callback('SUBSCRIBED');
  assert.equal(refreshes,2); assert.equal(filters[2].filter,'room_id=eq.room');
  stop();assert.equal(removed,channel);
});
test('account switch and logout discard late list responses and release subscriptions', async () => {
  const loads=[]; let stops=0;
  const service={list(signal){return new Promise(resolve=>loads.push({signal,resolve}));},watch(){return ()=>stops++;}};
  const a=createChatStore('A',service);a.setActive(true);
  const old=a.refresh();a.dispose();
  loads.forEach(load=>load.resolve([{id:'private-A'}]));await old;
  assert.deepEqual(a.getSnapshot().chats,[]); assert.equal(stops,1); assert(loads.every(load=>load.signal.aborted));
  const b=createChatStore('B',service);assert.deepEqual(b.getSnapshot().chats,[]);b.dispose();
});
test('background pauses refresh; foreground resumes and stale snapshots cannot win', async () => {
  const loads=[];
  const service={list(){return new Promise(resolve=>loads.push(resolve));},watch(){return ()=>{};}};
  const store=createChatStore('A',service);store.setActive(true);
  const newer=store.refresh();loads[1]([{id:'new'}]);await newer;
  loads[0]([{id:'old'}]);await Promise.resolve();assert.equal(store.getSnapshot().chats[0].id,'new');
  store.setActive(false);await store.refresh();assert.equal(loads.length,2);
  store.setActive(true);assert.equal(loads.length,3);loads[2]([]);store.dispose();
});

test('reconnect drains more than two pages and does not skip gaps after a send response', async () => {
  const all=Array.from({length:121},(_,index)=>({seq:index+11,client_id:`m-${index}`}));
  let rendered=[{seq:131,client_id:'send-response'}];
  const cursors=[];
  const result=await syncMessages(async cursor=>{cursors.push(cursor.after);return all.filter(row=>row.seq>cursor.after).slice(0,50);},10,new AbortController().signal,
    rows=>{rendered=mergeMessages(rendered,rows);});
  assert.deepEqual(cursors,[10,60,110]);assert.equal(result.through,131);
  assert.equal(rendered.length,121);assert.equal(rendered.at(-1).seq,11);
});
test('initial sync loads only the latest page and leaves older pages for scrolling', async () => {
  let calls=0;
  const result=await syncMessages(async cursor=>{calls++;assert.deepEqual(cursor,{});return Array.from({length:50},(_,i)=>({seq:100-i}));},null,new AbortController().signal,()=>{});
  assert.equal(calls,1);assert.deepEqual(result,{through:100,hasOlder:true});
});
test('a response arriving after focus cleanup never publishes or advances the cursor', async () => {
  const controller=new AbortController();let applied=false;
  const result=await syncMessages(async()=>{controller.abort();return [{seq:2}];},1,controller.signal,()=>{applied=true;});
  assert.equal(applied,false);assert.equal(result.through,1);
});
