import {openLocalOnly,readState,initializeState,changeState} from './local-data.js';
let engine;
export function connectStorage(value){engine=value;}
export const openStore=openLocalOnly;
export function scopeToken(){return engine.token();}
export function assertScope(t){engine.assert(t);}
export async function loadState(t=scopeToken()){assertScope(t);const value=await readState();assertScope(t);return value;}
export async function saveState(value,t=scopeToken()){assertScope(t);const result=await initializeState(value,'explicit');assertScope(t);return result;}
export async function mutateState(fn,fallback,t=scopeToken()){assertScope(t);if(t.mode!=='local')throw new Error('先に使うデータを選んでね。');const result=await changeState(fn);assertScope(t);return result;}
