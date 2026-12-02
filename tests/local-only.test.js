import test from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import {freshState,addExtra,backup} from '../core.js';
import {flatten,newVault,enqueue} from '../sync/model.js';
import {updateVault,readVault,updateLocal} from '../sync/local.js';
import {initializeState,readState,changeState,restoreState,recoveryBackup,previousSources,readPreviousSource} from '../local-data.js';
import {LocalEngine,setupLocalUI} from '../local-ui.js';
import {readFile} from 'node:fs/promises';
const day='2026-12-02';
const cells=s=>Object.fromEntries(Object.entries(flatten(s)).map(([k,value])=>[k,{value,removed:false,rev:0,opId:'base'}]));
test('local cutover preserves UID separation, pending changes and source vault bytes',async()=>{
 const a=freshState();addExtra(a,{name:'A only',subjectId:'math',date:day});const v=newVault('A','g',cells(a));enqueue(v,s=>{s.extras[0].name='A pending';s.settings.dark=true;});await updateVault('A','g',()=>v);await updateVault('B','g',()=>newVault('B','g',cells(freshState())));await updateLocal('preferences','A',()=>({generation:'g'}));const before=JSON.stringify(await readVault('A','g'));const sources=await previousSources();const A=sources.find(s=>s.uid==='A'),B=sources.find(s=>s.uid==='B');assert.equal(A.pending,1);assert.equal(A.state.extras[0].name,'A pending');assert.equal(B.state.extras.length,0);assert.match(A.label,/最後に使用/);assert.equal(await readState(),null);
 await initializeState(A.state,{id:A.id});assert.equal((await readState()).extras[0].name,'A pending');assert.equal(JSON.stringify(await readVault('A','g')),before);assert.equal((await readVault('B','g')).outbox.length,0);
});
test('reinitialization in a second tab cannot replace existing local data',async()=>{const before=await readState();await assert.rejects(initializeState(freshState(),'second-tab'),/すでに/);assert.deepEqual(await readState(),before);});
test('IDB atomic mutations retain simultaneous independent edits without Web Locks',async()=>{await Promise.all(Array.from({length:30},(_,i)=>changeState(s=>addExtra(s,{name:'edit'+i,subjectId:'math',date:day}))));assert.equal((await readState()).extras.length,31);});
test('restore archives original state and source vault remains untouched',async()=>{const before=await readState(),original=JSON.stringify(await readVault('A','g'));await restoreState(freshState());assert.equal((await readState()).extras.length,0);const recovery=await recoveryBackup();assert.deepEqual(recovery.checkpoints.find(x=>x.reason==='before-restore').state.data,backup(before).data);assert.equal(JSON.stringify(await readVault('A','g')),original);assert.equal(recovery.checkpoints.length,2);});
test('invalid restore aborts without changing saved state or checkpoints',async()=>{const before=await recoveryBackup();await assert.rejects(restoreState({invalid:true}));const after=await recoveryBackup();const contents=r=>r.checkpoints.map(c=>({...c,state:c.state.data}));assert.deepEqual(contents(after),contents(before));assert.deepEqual(after.state.data,before.state.data);});
test('local engine starts without Auth, Firestore, fetch, timers or network',async()=>{const old=globalThis.fetch;globalThis.fetch=()=>{throw new Error('network must not run');};try{const e=new LocalEngine();await e.start();assert.equal(e.scope.mode,'local');assert.match(e.status(),/この端末/);const token=e.token();assert.equal(e.current(token),true);await e.start();assert.equal(e.current(token),false);}finally{globalThis.fetch=old;}});
test('choosing an old generation does not silently merge a different UID',async()=>{const source=await readPreviousSource('vault:'+JSON.stringify(['B','g']));assert.equal(source.state.extras.length,0);await assert.rejects(readPreviousSource('missing'),/読み取れなかった/);});
test('production build allowlist excludes Firebase configuration, Auth and sync transport',async()=>{const build=await readFile(new URL('../scripts/build.mjs',import.meta.url),'utf8'),app=await readFile(new URL('../app.js',import.meta.url),'utf8');assert.doesNotMatch(build,/firebase-entry|vendor\/firebase|firebase-config|sync\/engine|sync\/ui/);assert.doesNotMatch(app,/firebase-config|sync\/engine|sync\/ui|sync\.stage|sync\.start\(verified/);});

test('file import button selects JSON source before opening the picker without initializing data',async()=>{
 const original=globalThis.document;const elements=new Map();let opened=false;
 for(const selector of ['#local-source','#local-file','#local-confirm','#local-summary','[data-act="local-backup"]','[data-act="local-start"]'])elements.set(selector,{value:'',checked:true,disabled:false,textContent:''});
 elements.get('#local-file').click=()=>{opened=true;};
 const doc=new EventTarget();doc.querySelector=s=>elements.get(s);globalThis.document=doc;
 try{const before=await readState();setupLocalUI(new LocalEngine(),{});const b={dataset:{act:'local-file-pick'},disabled:false};const event=new Event('click');Object.defineProperty(event,'target',{value:{closest:()=>b}});doc.dispatchEvent(event);assert.equal(opened,true);assert.equal(elements.get('#local-source').value,'file');assert.equal(elements.get('#local-confirm').checked,false);assert.equal(elements.get('[data-act="local-start"]').disabled,true);assert.deepEqual(await readState(),before);}finally{globalThis.document=original;}
});
test('unreadable legacy state does not hide valid account caches or force an empty reset',async()=>{
 const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('weekly-todo-v1',1);r.onupgradeneeded=()=>r.result.createObjectStore('state');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
 await new Promise((resolve,reject)=>{const t=db.transaction('state','readwrite');t.objectStore('state').put({broken:true},'main');t.oncomplete=resolve;t.onerror=()=>reject(t.error);});db.close();const sources=await previousSources();assert.equal(sources.find(s=>s.id==='legacy').unavailable,true);assert.ok(sources.some(s=>s.uid==='A'&&!s.unavailable));assert.equal((await readPreviousSource('vault:'+JSON.stringify(['B','g']))).state.extras.length,0);
});
