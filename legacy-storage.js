const DB='weekly-todo-v1';
let db;
export async function openStore(){return new Promise((resolve,reject)=>{const req=indexedDB.open(DB,1);req.onupgradeneeded=()=>req.result.createObjectStore('state');req.onsuccess=()=>{db=req.result;db.onversionchange=()=>db.close();resolve();};req.onerror=()=>reject(req.error);req.onblocked=()=>reject(new Error('ほかのタブを閉じて、もう一度開いてね。'));});}
export async function loadState(){return new Promise((resolve,reject)=>{const tx=db.transaction('state','readonly'),r=tx.objectStore('state').get('main');r.onsuccess=()=>resolve(r.result??null);r.onerror=()=>reject(r.error);});}
export async function saveState(value){return new Promise((resolve,reject)=>{const tx=db.transaction('state','readwrite');tx.objectStore('state').put(value,'main');tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error||new Error('保存が中断されたよ。'));});}
// A lock spans load, mutation and commit, preventing stale tabs from overwriting data.
export async function withWriteLock(fn){return navigator.locks?navigator.locks.request('weekly-todo-write',fn):fn();}
