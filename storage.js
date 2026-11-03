import * as legacy from './legacy-storage.js';
import {openLocal} from './sync/local.js';
import {checked} from './sync/model.js';
export {withWriteLock} from './legacy-storage.js';
let engine;
export function connectStorage(value){engine=value;}
export async function openStore(){await legacy.openStore();await openLocal();}
export function scopeToken(){return engine?.token()||{mode:'legacy'};}
export function assertScope(t){engine?.assert(t);}
export async function loadState(t=scopeToken()){assertScope(t);if(t.mode==='legacy'){const value=await legacy.loadState();assertScope(t);return value;}if(t.mode==='account')return engine.load(t);return null;}
export async function saveState(value,t=scopeToken()){assertScope(t);if(t.mode!=='legacy')throw new Error('アカウントの保存には変更処理を使ってね');await legacy.saveState(checked(value));assertScope(t);}
export async function mutateState(fn,fallback,t=scopeToken()){
  assertScope(t);if(t.mode==='account')return engine.mutate(fn,t);
  if(t.mode!=='legacy')throw new Error('ログインを確認してね');
  return legacy.withWriteLock(async()=>{assertScope(t);const current=await legacy.loadState();assertScope(t);const next=checked(current||fallback);fn(next);const safe=checked(next);await legacy.saveState(safe);assertScope(t);return safe;});
}
export async function loadLegacy(){return legacy.loadState();}
