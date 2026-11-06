// Explicit, client-SDK-only integration check. Never uses an admin credential.
// Test passwords live only in this process; no password/token is logged/saved.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdir,writeFile} from 'node:fs/promises';
import {initializeApp,deleteApp} from 'firebase/app';
import {initializeAuth,inMemoryPersistence,createUserWithEmailAndPassword,signInWithEmailAndPassword,signOut} from 'firebase/auth';
import * as f from 'firebase/firestore';
import {firebaseConfig,verifiedFirebaseConfig} from '../firebase-config.js';
import {SyncEngine} from '../sync/engine.js';
import {freshState,addExtra} from '../core.js';
import {flatten,materialize} from '../sync/model.js';

if(!process.argv.includes('--allow-live-test-data'))throw new Error('Pass --allow-live-test-data to explicitly create isolated live test accounts/data.');
if(!verifiedFirebaseConfig||firebaseConfig?.projectId!=='todo-c3935')throw new Error('Verified existing project configuration is required.');
if(process.env.FIRESTORE_EMULATOR_HOST||process.env.FIREBASE_AUTH_EMULATOR_HOST)throw new Error('This check must not be labelled live while emulator variables are set.');
const run=randomUUID(),apps=[],clients=[],passed=[],fixtures=[];
const result={kind:'real-firebase-client-sdk',projectId:firebaseConfig.projectId,run,fixtures,passed,physicalDevicesTested:false,localOfflinePersistenceTested:false};
const deadline=setTimeout(()=>{console.error('Live SDK check timed out; result is not a pass. Test data is retained.');process.exit(2);},90000);
function client(label){const app=initializeApp(firebaseConfig,`live-${label}-${run}`),auth=initializeAuth(app,{persistence:inMemoryPersistence}),db=f.initializeFirestore(app,{localCache:f.memoryLocalCache()});apps.push(app);const e=new SyncEngine();e.f=f;e.db=db;e.auth=auth;clients.push(e);return {app,auth,db,engine:e};}
function pass(name){passed.push(name);console.log('PASS '+name);}
async function denied(fn){try{await fn();}catch(e){assert.equal(e.code,'permission-denied');return;}throw new Error('Expected permission-denied.');}
async function stage(c,state){
  const uid=c.auth.currentUser.uid,generation=randomUUID(),head=f.doc(c.db,'users',uid,'generations',generation),entries=Object.entries(flatten(state));
  let batch=f.writeBatch(c.db);batch.set(head,{schema:2,status:'staging',count:entries.length});await batch.commit();
  batch=f.writeBatch(c.db);for(const [key,value] of entries)batch.set(f.doc(head,'cells',key),{value,removed:false,rev:0,opId:generation});await batch.commit();
  batch=f.writeBatch(c.db);batch.update(head,{status:'ready'});await batch.commit();
  const meta=f.doc(c.db,'users',uid,'sync','meta');await f.runTransaction(c.db,async tx=>{const existing=await tx.get(meta);assert.equal(existing.exists(),false);tx.set(meta,{schema:2,generation,rev:0,lastOp:null});});
  c.engine.scope={mode:'account',uid,generation};c.engine.accepted=true;fixtures.find(x=>x.uid===uid).generation=generation;return generation;
}
function op(key,value){return {id:randomUUID(),changes:[{key,value,removed:false,baseRev:0,baseOp:null}]};}
try{
  const a=client('a'),b=client('b'),a2=client('a2'),anon=client('unauthenticated');
  const credentials={};
  for(const [label,c] of [['A',a],['B',b]]){
    const email=`hitotsuzutsu-test-${label.toLowerCase()}-${run}@example.com`,password=randomUUID()+'Aa9!';credentials[label]={email,password};
    await createUserWithEmailAndPassword(c.auth,email,password);
    fixtures.push({label,email,uid:c.auth.currentUser.uid});
  }
  assert.notEqual(a.auth.currentUser.uid,b.auth.currentUser.uid);pass('email-password registration creates distinct A/B UIDs');
  await signInWithEmailAndPassword(a2.auth,credentials.A.email,credentials.A.password);assert.equal(a2.auth.currentUser.uid,a.auth.currentUser.uid);pass('same account signs in through a second SDK instance');
  const stateA=freshState(),stateB=freshState();stateA.settings.theme='pink';stateB.settings.theme='blue';const task=addExtra(stateA,{name:'live SDK fixture',subjectId:'math',date:'2026-11-04'});
  const gA=await stage(a,stateA),gB=await stage(b,stateB),uidA=a.auth.currentUser.uid,uidB=b.auth.currentUser.uid;
  a2.engine.scope={mode:'account',uid:uidA,generation:gA};a2.engine.accepted=true;
  const cellA=f.doc(a.db,'users',uidA,'generations',gA,'cells','p~theme~value');assert.equal((await f.getDocFromServer(cellA)).data().value,'pink');pass('owner authenticated read/write through current Rules');
  for(const c of [b,anon]){await denied(()=>f.getDocFromServer(f.doc(c.db,'users',uidA,'sync','meta')));await denied(()=>f.setDoc(f.doc(c.db,'users',uidA,'generations','forbidden'),{schema:2,status:'staging',count:0}));}pass('other UID and unauthenticated reads/writes denied');
  await denied(()=>f.setDoc(f.doc(a.db,'users',uidA,'unknown','doc'),{value:true}));pass('owner access to unspecified paths denied');
  const invalidHead=f.doc(a.db,'users',uidA,'generations',randomUUID());await f.setDoc(invalidHead,{schema:2,status:'staging',count:1});await denied(()=>f.setDoc(f.doc(invalidHead,'cells','p~dark~value'),{value:'not-a-boolean',removed:false,rev:0,opId:invalidHead.id}));pass('invalid typed cell rejected by live Rules');
  await Promise.all([a.engine.send(a.engine.token(),op(`e~${task.id}~name`,'changed remotely')),a2.engine.send(a2.engine.token(),op(`e~${task.id}~due`,'2026-11-07'))]);
  const snap=await f.getDocsFromServer(f.collection(a2.db,'users',uidA,'generations',gA,'cells')),merged=materialize(Object.fromEntries(snap.docs.map(d=>[d.id,d.data()])));assert.equal(merged.extras[0].name,'changed remotely');assert.equal(merged.extras[0].due,'2026-11-07');pass('different-field concurrent SDK edits preserved');
  await Promise.all([a.engine.send(a.engine.token(),op('p~theme~value','purple')),a2.engine.send(a2.engine.token(),op('p~theme~value','mono'))]);
  const events=await f.getDocsFromServer(f.collection(a.db,'users',uidA,'generations',gA,'operations'));assert.equal(events.size,4);const theme=await f.getDocFromServer(cellA);assert.ok(['purple','mono'].includes(theme.data().value));pass('same-field concurrent edits converge and retain immutable audit');
  assert.equal((await f.getDocFromServer(f.doc(b.db,'users',uidB,'generations',gB,'cells','p~theme~value'))).data().value,'blue');pass('B settings remain isolated from A');
  await a.engine.send(a.engine.token(),op(`e~${task.id}~deletedFrom`,'2026-11-04'));await a2.engine.send(a2.engine.token(),op(`e~${task.id}~deletedFrom`,null));assert.equal((await f.getDocFromServer(f.doc(a.db,'users',uidA,'generations',gA,'cells',`e~${task.id}~deletedFrom`))).data().value,'2026-11-04');pass('stale undelete does not resurrect a deleted task');
  const observed=new Promise((resolve,reject)=>{let stop=f.onSnapshot(f.doc(a2.db,'users',uidA,'generations',gA,'cells','p~dark~value'),{includeMetadataChanges:true},s=>{if(!s.metadata.fromCache&&s.data()?.value===true){stop();resolve();}},reject);});
  await a.engine.send(a.engine.token(),op('p~dark~value',true));await observed;pass('second same-account SDK listener receives server update');
  await signOut(a.auth);await denied(()=>f.getDocFromServer(cellA));await signInWithEmailAndPassword(a.auth,credentials.A.email,credentials.A.password);assert.equal(a.auth.currentUser.uid,uidA);pass('logout denies reads and relogin restores the same UID');
  result.status='passed';
}catch(e){result.status='failed';result.error={code:e.code||null,message:typeof e.message==='string'?e.message.slice(0,220):'failure'};console.error('FAIL '+(e.code||e.name||'error'));process.exitCode=1;}
finally{
  for(const e of clients)e.invalidate();await Promise.allSettled(apps.map(deleteApp));clearTimeout(deadline);
  await mkdir('local-evidence',{recursive:true});await writeFile('local-evidence/live-sdk-result.json',JSON.stringify(result,null,2));
  console.log(JSON.stringify({status:result.status,passed:passed.length,fixtureAccounts:fixtures.length,resultFile:'local-evidence/live-sdk-result.json',physicalDevicesTested:false}));
}
