import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createContext, runInContext } from 'node:vm';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { parseOverlayReceipts } from '../src/data/overlayReceipts.ts';

const html = readFileSync(new URL('../android/app/src/main/assets/overlay/share.html', import.meta.url), 'utf8');
// Exercise the shipped sheet's event handlers without a browser or real network.
// This tests behavior and accessibility state; it does not verify layout pixels.
function sheet() {
  class Element {
    children=[]; attributes={}; dataset={}; hidden=false; disabled=false; value=''; ownText=''; scrollTop=0;
    classList={toggle() {}};
    set textContent(text) {this.ownText=text;this.children=[];}
    get textContent() {return this.ownText+this.children.map(child=>child.textContent).join('');}
    setAttribute(key,value) {this.attributes[key]=value;}
    append(...elements) {this.children.push(...elements);}
    replaceChildren(...elements) {this.ownText='';this.children=[...elements];}
    blur() {}
  }
  const ids=new Map();
  for(const match of html.matchAll(/<[^>]+\bid="([^"]+)"[^>]*>/g)){
    const element=new Element();element.hidden=/\shidden(?:\s|>)/.test(match[0]);element.disabled=/\sdisabled(?:\s|>)/.test(match[0]);ids.set(match[1],element);
  }
  const tags=[...html.matchAll(/<button class="tag"[^>]*>([^<]+)<\/button>/g)].map(match=>{const el=new Element();el.textContent=match[1];return el;});
  const messages=[];
  const window={MimoOverlay:{postMessage(raw){messages.push(JSON.parse(raw));}}};
  const document={getElementById:id=>ids.get(id),createElement:()=>new Element(),querySelectorAll:selector=>selector==='.tag'?tags:[],activeElement:new Element()};
  const context=createContext({window,document,URL});
  runInContext(html.match(/<script>([\s\S]*?)<\/script>/)[1],context);
  const receive=(type,data={})=>window.mimo.receive(type,data);
  return {el:id=>ids.get(id),tags,messages,receive,back:()=>window.mimo.back()};
}
const friends=[{id:'minsu',name:'민수',username:'minsu'},{id:'jiyeon',name:'지연',username:'jiyeon'}];
function ready(){const s=sheet();s.receive('init',{url:'https://example.com/'});s.receive('friends',{friends});return s;}
test('native sheet changes the real recipient label and requires a tag before sending',()=>{
  const s=ready();assert.equal(s.el('send').disabled,true);
  s.el('friends').children[1].onclick();assert.equal(s.el('send').textContent,'지연에게 보내기');
  s.el('send').onclick();assert.equal(s.el('recipient').hidden,false);assert.equal(s.el('send').disabled,true);
  s.tags[1].onclick();assert.equal(s.tags[1].attributes['aria-checked'],'true');assert.equal(s.el('send').disabled,false);
  s.tags[2].onclick();assert.equal(s.tags[1].attributes['aria-checked'],'false');assert.equal(s.tags[2].attributes['aria-checked'],'true');
});
test('friend/tag/memo survive returning to friend selection, failure and retry; rapid taps send once',()=>{
  const s=ready();s.el('friends').children[0].onclick();s.el('send').onclick();s.tags[1].onclick();
  s.el('memo').value='같이 가자!';s.el('memo').oninput({target:s.el('memo')});assert.equal(s.el('counter').textContent,'6 / 100');
  s.el('recipient').onclick();assert.equal(s.el('recipient').hidden,true);s.el('send').onclick();
  assert.equal(s.el('memo').value,'같이 가자!');assert.equal(s.tags[1].attributes['aria-checked'],'true');
  s.el('send').onclick();s.el('send').onclick();
  assert.equal(s.messages.filter(item=>item.type==='send').length,1);
  assert.equal(s.el('close').disabled,true);s.back();assert.equal(s.messages.filter(item=>item.type==='close').length,0);
  s.receive('error',{message:'연결을 확인해 주세요.'});assert.equal(s.el('memo').value,'같이 가자!');
  s.el('send').onclick();const sends=s.messages.filter(item=>item.type==='send');assert.deepEqual(sends[0],sends[1]);
  assert.deepEqual(sends[0],{type:'send',friendId:'minsu',url:'https://example.com/',tag:'가고 싶어',note:'같이 가자!',title:''});
});
test('native link sharing lists a group and sends its room ID', () => {
  const s = ready();
  s.receive('friends', { friends: [...friends, { id: 'group:room', roomId: 'room', name: '주말 모임', memberCount: 3 }] });
  const group = s.el('friends').children[2];
  assert.equal(group.children[1].textContent, '주말 모임그룹 채팅 · 3명');
  group.onclick();
  assert.equal(s.el('send').textContent, '주말 모임에게 보내기');
  s.el('send').onclick();
  s.tags[1].onclick();
  s.el('send').onclick();
  assert.deepEqual(s.messages.find(item => item.type === 'send'), {
    type: 'send', roomId: 'room', url: 'https://example.com/', tag: '가고 싶어', note: '', title: '',
  });
});
test('copied Naver title is editable and survives a failed send',()=>{
  const s=ready();
  s.receive('link',{url:'https://naver.me/5l2JYJFU',title:'리네아 손뜨개 한옥공방'});
  s.el('friends').children[0].onclick();s.el('send').onclick();s.tags[1].onclick();
  assert.equal(s.el('titleSection').hidden,false);
  assert.equal(s.el('linkTitle').value,'리네아 손뜨개 한옥공방');
  s.el('linkTitle').value='주말 손뜨개 공방';s.el('send').onclick();
  s.receive('error',{message:'연결을 확인해 주세요.'});s.el('send').onclick();
  const titles=s.messages.filter(item=>item.type==='send').map(item=>item.title);
  assert.deepEqual(titles,['주말 손뜨개 공방','주말 손뜨개 공방']);
});
test('manual recovery rejects invalid links and lets the user correct the URL',()=>{
  const s=sheet();s.receive('init',{url:''});s.receive('friends',{friends});s.el('friends').children[0].onclick();
  s.el('url').value='javascript:alert(1)';s.el('url').oninput({target:s.el('url')});s.el('send').onclick();
  assert.equal(s.el('error').hidden,false);assert.equal(s.el('urlField').hidden,false);assert.equal(s.el('recipient').hidden,true);
  s.el('url').value='https://example.org';s.el('url').oninput({target:s.el('url')});s.el('send').onclick();
  assert.equal(s.el('recipient').hidden,false);s.tags[0].onclick();s.el('send').onclick();
  assert.equal(s.messages.find(item=>item.type==='send').url,'https://example.org/');
});
test('untrusted friend names are text; WebView has no network, form or external script permission',()=>{
  const s=sheet();s.receive('init',{url:'https://example.com/'});s.receive('friends',{friends:[{id:'x',name:'<img src=x onerror=alert(1)>',username:'x'}]});
  assert.equal(s.el('friends').children[0].children[1].children[0].textContent,'<img src=x onerror=alert(1)>');
  assert(html.includes("connect-src 'none'"));assert(html.includes("form-action 'none'"));
});
test('overlay receipts validate before local persistence; incomplete/corrupt receipts are not consumed',()=>{
  const receipt={id:'client-id',friendId:'friend',url:'https://example.com',title:'장소',note:'같이 가자',tag:'가고 싶어'};
  assert.equal(parseOverlayReceipts(JSON.stringify([receipt]))[0].url,'https://example.com/');
  const { friendId, ...content } = receipt;
  assert.equal(parseOverlayReceipts(JSON.stringify([{ ...content, roomId: 'group-room' }]))[0].roomId, 'group-room');
  assert.throws(() => parseOverlayReceipts(JSON.stringify([{ ...receipt, roomId: 'group-room' }])));
  const thumbnailUrl = 'https://search.pstatic.net/venue.jpg';
  assert.deepEqual(parseOverlayReceipts(JSON.stringify([{ ...receipt, thumbnailUrl }]))[0].metadata, { thumbnailUrl });
  assert.equal(parseOverlayReceipts(JSON.stringify([{ ...receipt, thumbnailUrl: 'https://pstatic.net.example.org/a.jpg' }]))[0].metadata, undefined);
  for(const changes of [{tag:'bad'},{url:'file:///tmp/a'},{note:'가'.repeat(101)},{id:''}])assert.throws(()=>parseOverlayReceipts(JSON.stringify([{...receipt,...changes}])));
});
test('Expo regeneration keeps one share filter per action and preserves native overlay assets',async()=>{
  const require=createRequire(import.meta.url),plugin=require('../plugins/withAndroidOverlayShare.cjs');
  const config=plugin({name:'mimo',slug:'mimo',mods:{}});
  const request={platform:'android',projectRoot:process.cwd(),platformProjectRoot:process.cwd()+'/android',introspect:true};
  let manifest={manifest:{'uses-permission':[],application:[{activity:[{$:{'android:name':'.MainActivity'},'intent-filter':[
    {action:[{$:{'android:name':'android.intent.action.SEND'}}]}, {action:[{$:{'android:name':'android.intent.action.MAIN'}}]}
  ]}]}]}};
  for(let i=0;i<2;i++)manifest=(await config.mods.android.manifest({...config,modRequest:{...request,modName:'manifest'},modResults:manifest})).modResults;
  const activities=manifest.manifest.application[0].activity;
  assert.equal(activities.filter(item=>item.$['android:name']==='.OverlayShareActivity').length,1);
  const main = activities.find(item => item.$['android:name'] === '.MainActivity');
  assert.deepEqual(main['intent-filter'].map(filter => filter.action[0].$['android:name']), [
    'android.intent.action.MAIN', 'android.intent.action.SEND', 'android.intent.action.SEND_MULTIPLE',
  ]);
  const overlay = activities.find(item => item.$['android:name'] === '.OverlayShareActivity');
  assert.equal(overlay.$['android:exported'], 'false');
  let gradle={language:'groovy',contents:'android {\n}\n'};
  for(let i=0;i<2;i++)gradle=(await config.mods.android.appBuildGradle({...config,modRequest:{...request,modName:'appBuildGradle'},modResults:gradle})).modResults;
  assert.equal(gradle.contents.split('tasks.register("syncOverlayAssets"').length-1,1);
  assert(gradle.contents.includes('${projectRoot}/assets/fonts'));
});
test('the full Expo plugin chain exposes a single text and image share target',()=>{
  const output=execFileSync(process.execPath,['node_modules/expo/bin/cli','config','--type','introspect','--json'],{
    cwd:process.cwd(),encoding:'utf8',env:{...process.env,EXPO_NO_DOTENV:'1'},windowsHide:true,timeout:30000,maxBuffer:4*1024*1024,
  });
  const manifest=JSON.parse(output)._internal.modResults.android.manifest.manifest;
  const receivers=manifest.application[0].activity.filter(activity=>(activity['intent-filter']||[]).some(filter=>
    (filter.action||[]).some(action=>action.$['android:name']==='android.intent.action.SEND')));
  assert.deepEqual(receivers.map(activity => activity.$['android:name']), ['.MainActivity']);
  const filters = receivers[0]['intent-filter'].filter(filter => filter.action[0].$['android:name'].startsWith('android.intent.action.SEND'));
  assert.deepEqual(filters.map(filter => filter.data.map(item => item.$['android:mimeType'])), [
    ['text/plain', 'image/*'], ['image/*'],
  ]);
});
