import {freshState,backup,uid} from './core.js';
import {checked,materialize,overlay} from './sync/model.js';

// A new database: neither the original state nor account vaults are overwritten.
const DATABASE='hitotsuzutsu-local-only-v1';
let database;
export async function openLocalOnly(){if(database)return;database=await new Promise((resolve,reject)=>{const r=indexedDB.open(DATABASE,1);r.onupgradeneeded=()=>{r.result.createObjectStore('state');r.result.createObjectStore('checkpoints');};r.onsuccess=()=>{r.result.onversionchange=()=>{r.result.close();database=null;};resolve(r.result);};r.onerror=()=>reject(r.error);r.onblocked=()=>reject(new Error('ほかのタブを閉じて開き直してね。'));});}
export async function readState(){await openLocalOnly();return new Promise((resolve,reject)=>{const t=database.transaction('state'),r=t.objectStore('state').get('main');r.onsuccess=()=>resolve(r.result??null);r.onerror=()=>reject(r.error);});}
async function write(fn,{initial=false,checkpoint=false,source=null}={}){await openLocalOnly();return new Promise((resolve,reject)=>{let result,failure;const t=database.transaction(['state','checkpoints'],'readwrite'),store=t.objectStore('state'),r=store.get('main');r.onsuccess=()=>{try{if(initial&&r.result)throw new Error('ほかの画面ですでに引き継いだよ。開き直して内容を確認してね。');if(!initial&&!r.result)throw new Error('先に使うデータを選んでね。');result=checked(fn(r.result?checked(r.result):freshState()));if(checkpoint&&r.result)t.objectStore('checkpoints').put({at:new Date().toISOString(),state:checked(r.result),reason:'before-restore'},uid());if(initial)t.objectStore('checkpoints').put({at:new Date().toISOString(),state:result,source,reason:'initial-copy'},uid());store.put(result,'main');}catch(e){failure=e;t.abort();}};t.oncomplete=()=>resolve(result);t.onabort=()=>reject(failure||t.error||new Error('端末への保存が中断されたよ。'));t.onerror=()=>reject(failure||t.error);});}
export const initializeState=(s,source)=>write(()=>checked(s),{initial:true,source});
export const changeState=fn=>write(s=>{fn(s);return s;});
export const restoreState=s=>write(()=>checked(s),{checkpoint:true});
export async function recoveryBackup(){await openLocalOnly();const state=await readState();const checkpoints=await new Promise((resolve,reject)=>{const r=database.transaction('checkpoints').objectStore('checkpoints').getAll();r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});return {format:'hitotsuzutsu-local-recovery-v1',state:state?backup(state):null,checkpoints:checkpoints.map(c=>({...c,state:backup(c.state)}))};}

// Inspect previous databases read-only. No Firebase SDK, auth storage or network.
async function readPrevious(name,store){return new Promise((resolve,reject)=>{let absent=false;const r=indexedDB.open(name);r.onupgradeneeded=()=>{absent=true;r.transaction.abort();};r.onerror=()=>absent?resolve([]):reject(r.error);r.onblocked=()=>reject(new Error('以前のデータを使っているタブを閉じてね。'));r.onsuccess=()=>{const db=r.result;if(!db.objectStoreNames.contains(store)){db.close();resolve([]);return;}const tx=db.transaction(store),s=tx.objectStore(store),request=s.openCursor(),out=[];request.onsuccess=()=>{const c=request.result;if(c){out.push({key:c.key,value:c.value});c.continue();}};tx.oncomplete=()=>{db.close();resolve(out);};tx.onerror=()=>{db.close();reject(tx.error);};};});}
export async function previousSources(){
 const reads=await Promise.allSettled([readPrevious('weekly-todo-v1','state'),readPrevious('hitotsuzutsu-account-sync-v2','vaults'),readPrevious('hitotsuzutsu-account-sync-v2','preferences')]);
 const [states,vaults,prefs]=reads.map(r=>r.status==='fulfilled'?r.value:[]),result=[];
 if(reads.some(r=>r.status==='rejected'))result.push({id:'unavailable',label:'以前の保存領域を読めなかったよ。管理ファイルを使ってね。',unavailable:true});
 for(const {key,value} of states)if(key==='main'){try{result.push({id:'legacy',label:'元の端末専用データ',state:checked(value),pending:0});}catch{result.push({id:'legacy',label:'元の端末専用データ（読み取り不可）',unavailable:true});}}
 for(const {key,value:v} of vaults){if(!v?.uid||!v.generation)continue;const pref=prefs.find(p=>p.key===v.uid)?.value;try{result.push({id:'vault:'+key,label:`アカウント ${v.uid} ／ 世代 ${v.generation}${pref?.generation===v.generation?'（最後に使用）':'（以前のデータ）'}`,state:materialize(overlay(v)),pending:v.outbox?.length||0,uid:v.uid,generation:v.generation});}catch{result.push({id:'vault:'+key,label:`読み取り不可：${v.uid} ／ ${v.generation}`,unavailable:true});}}
 return result;
}
export async function readPreviousSource(id){const source=(await previousSources()).find(s=>s.id===id);if(!source||source.unavailable)throw new Error('このデータを読み取れなかったよ。元の保存領域は変更していないよ。管理ファイルからの取り込みを選んでね。');return source;}
