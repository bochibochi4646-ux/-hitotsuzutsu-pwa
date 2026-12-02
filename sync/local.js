// A distinct DB; weekly-todo-v1/state/main is never an account migration target.
const DB='hitotsuzutsu-account-sync-v2';
let db;
export async function openLocal(){if(db)return;db=await new Promise((resolve,reject)=>{const r=indexedDB.open(DB,1);r.onupgradeneeded=()=>{r.result.createObjectStore('vaults');r.result.createObjectStore('preferences');};r.onsuccess=()=>{r.result.onversionchange=()=>{r.result.close();db=null;};resolve(r.result);};r.onerror=()=>reject(r.error);r.onblocked=()=>reject(new Error('ほかのタブを閉じてね。'));});}
export const vaultKey=(uid,generation)=>JSON.stringify([uid,generation]);
export async function readLocal(store,key){await openLocal();return new Promise((resolve,reject)=>{const t=db.transaction(store),r=t.objectStore(store).get(key);r.onsuccess=()=>resolve(r.result??null);r.onerror=()=>reject(r.error);});}
// No await between read and put: atomic in Safari even without Web Locks.
export async function updateLocal(store,key,fn){await openLocal();return new Promise((resolve,reject)=>{let result,failure;const t=db.transaction(store,'readwrite'),s=t.objectStore(store),r=s.get(key);r.onsuccess=()=>{try{const next=fn(r.result??null);result=next;s.put(next,key);}catch(e){failure=e;t.abort();}};t.oncomplete=()=>resolve(result);t.onerror=()=>reject(failure||t.error);t.onabort=()=>reject(failure||t.error||new Error('端末への保存が中断されたよ。'));});}
export async function readVault(uid,generation){return readLocal('vaults',vaultKey(uid,generation));}
export async function updateVault(uid,generation,fn){return updateLocal('vaults',vaultKey(uid,generation),fn);}
export async function listVaults(uid){await openLocal();return new Promise((resolve,reject)=>{const r=db.transaction('vaults').objectStore('vaults').getAll();r.onsuccess=()=>resolve(r.result.filter(v=>v.uid===uid));r.onerror=()=>reject(r.error);});}
