import {freshState,validateBackup,validDate,uid} from '../core.js';

export const SCHEMA=2;
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const copy=x=>structuredClone(x);
export function checked(s){return validateBackup({format:'weekly-todo',version:1,data:s});}
const key=(...parts)=>parts.join('~');

// Each independently editable field has its own document. Progress is derived.
export function flatten(input){
  const s=checked(input),m={};
  s.subjects.forEach((x,i)=>{for(const f of ['name','color'])m[key('s',x.id,f)]=x[f];m[key('s',x.id,'order')]=i;});
  for(const t of s.templates){
    for(const f of ['kind','order'])m[key('t',t.id,f)]=t[f];
    const deleted=t.versions.filter(v=>v.deleted).map(v=>v.from).sort()[0];
    if(deleted)m[key('t',t.id,'deletedFrom')]=deleted;
    for(const v of t.versions)for(const f of ['name','subjectId','weekdays','deleted'])m[key('v',t.id,v.from,f)]=v[f];
  }
  for(const t of s.extras){
    for(const f of ['name','subjectId','originDate','due','order','completedDate','deletedFrom'])m[key('e',t.id,f)]=t[f];
    for(const g of t.segments)m[key('g',t.id,g.start,'end')]=g.end;
  }
  for(const [k,v] of Object.entries(s.records))m[key('r',k,'done')]=v;
  for(const [k,v] of Object.entries(s.overrides))m[key('o',k,'target')]=v;
  for(const [k,v] of Object.entries(s.settings))m[key('p',k,'value')]=v;
  return m;
}

// Deletion always wins over later stale offline edits. It is never inferred
// from the absence of a document, and no client clock orders writes.
export function resolveCell(k,old,change,rev,opId){
  const next={value:copy(change.value),removed:change.removed,rev,opId};
  if(k.endsWith('~deletedFrom')&&old&&!old.removed&&validDate(old.value)){
    next.value=validDate(next.value)?[old.value,next.value].sort()[0]:old.value;next.removed=false;
  }
  if(k.startsWith('s~')&&k.endsWith('~gone')&&old?.value===true){next.value=true;next.removed=false;}
  if(k.startsWith('v~')&&k.endsWith('~deleted')&&old?.value===true){next.value=true;next.removed=false;}
  return next;
}
export function overlay(vault){
  const cells=copy(vault.cells||{});
  for(const op of vault.outbox||[])for(const c of op.changes)cells[c.key]=resolveCell(c.key,cells[c.key],c,cells[c.key]?.rev||0,op.id);
  return cells;
}
export function materialize(cells){
  const m={};for(const [k,c] of Object.entries(cells))if(!c.removed)m[k]=c.value;
  const s=freshState();s.subjects=[];s.settings={...s.settings};
  const ids=prefix=>[...new Set(Object.keys(m).filter(k=>k.startsWith(prefix+'~')).map(k=>k.split('~')[1]))].sort();
  for(const id of ids('s'))if(!m[key('s',id,'gone')]&&typeof m[key('s',id,'name')]==='string')s.subjects.push({id,name:m[key('s',id,'name')],color:m[key('s',id,'color')]||'#ffffff'});
  if(!s.subjects.some(x=>x.id==='other'))s.subjects.push(freshState().subjects.find(x=>x.id==='other'));
  s.subjects.sort((a,b)=>(m[key('s',a.id,'order')]??999)-(m[key('s',b.id,'order')]??999)||a.id.localeCompare(b.id));
  const subject=id=>s.subjects.some(x=>x.id===id)?id:'other';
  for(const id of ids('t')){
    const dates=[...new Set(Object.keys(m).filter(k=>k.startsWith(key('v',id)+'~')).map(k=>k.split('~')[2]))].sort();
    let versions=dates.filter(d=>typeof m[key('v',id,d,'name')]==='string').map(d=>({from:d,name:m[key('v',id,d,'name')],subjectId:subject(m[key('v',id,d,'subjectId')]),weekdays:m[key('v',id,d,'weekdays')]||[],deleted:m[key('v',id,d,'deleted')]===true}));
    const cutoff=m[key('t',id,'deletedFrom')];
    if(cutoff&&versions.length){const v=[...versions].reverse().find(v=>v.from<=cutoff)||versions[0];versions=versions.filter(v=>v.from<cutoff);versions.push({...v,from:cutoff,deleted:true});}
    if(versions.length)s.templates.push({id,kind:m[key('t',id,'kind')],order:m[key('t',id,'order')]||0,versions});
  }
  for(const id of ids('e')){
    if(typeof m[key('e',id,'name')]!=='string')continue;
    const t={id};for(const f of ['name','subjectId','originDate','due','order','completedDate','deletedFrom'])t[f]=m[key('e',id,f)]??null;
    t.subjectId=subject(t.subjectId);t.order??=0;
    const starts=Object.keys(m).filter(k=>k.startsWith(key('g',id)+'~')).map(k=>k.split('~')[2]).sort();
    t.segments=starts.map((start,i)=>{let end=m[key('g',id,start,'end')];const next=starts[i+1];if(next&&(!end||end>=next)){const d=new Date(next+'T12:00:00Z');d.setUTCDate(d.getUTCDate()-1);end=d.toISOString().slice(0,10);}return {start,end};});
    if(t.completedDate){t.segments=t.segments.filter(g=>g.start<=t.completedDate).map(g=>({...g,end:!g.end||g.end>t.completedDate?t.completedDate:g.end}));if(!t.segments.some(g=>g.end===t.completedDate))t.completedDate=null;}
    if(t.segments.length)s.extras.push(t);
  }
  for(const [k,v] of Object.entries(m)){const p=k.split('~');if(p[0]==='r'&&s.templates.some(t=>p[1].startsWith(t.id+'@')))s.records[p[1]]=v;if(p[0]==='o'&&s.templates.some(t=>p[1].startsWith(t.id+'@')))s.overrides[p[1]]=v;if(p[0]==='p')s.settings[p[1]]=v;}
  return checked(s);
}
export function changesBetween(before,after,cells){
  const a=flatten(before),b=flatten(after),changes=[];
  for(const k of new Set([...Object.keys(a),...Object.keys(b)]))if(!same(a[k],b[k]))changes.push({key:k,value:b[k]??null,removed:!Object.hasOwn(b,k),baseRev:cells[k]?.rev??0,baseOp:cells[k]?.opId??null});
  for(const sub of before.subjects)if(!after.subjects.some(x=>x.id===sub.id))changes.push({key:key('s',sub.id,'gone'),value:true,removed:false,baseRev:cells[key('s',sub.id,'gone')]?.rev??0,baseOp:null});
  return changes;
}
export function newVault(uid,generation,cells={}){return {uid,generation,cells:copy(cells),outbox:[],ready:false};}
export function enqueue(vault,mutator){
  const cells=overlay(vault),before=materialize(cells),after=copy(before);mutator(after);const safe=checked(after),changes=changesBetween(before,safe,cells);
  // Bulk ICS imports/reorders may exceed one transaction. Keep each task's
  // related fields together; all chunks are persisted in one local IDB commit.
  const groups=new Map();for(const c of changes){const p=c.key.split('~'),group=(['t','v'].includes(p[0])?'template':['e','g'].includes(p[0])?'extra':p[0])+'~'+p[1];if(!groups.has(group))groups.set(group,[]);groups.get(group).push(c);}
  let chunk=[];for(const group of groups.values()){if(group.length>100)throw new Error('このタスクの履歴が大きすぎるよ。管理ファイルの復元を使ってね。');if(chunk.length+group.length>100){vault.outbox.push({id:uid(),changes:chunk});chunk=[];}chunk.push(...group);}if(chunk.length)vault.outbox.push({id:uid(),changes:chunk});
  return materialize(overlay(vault));
}
export function editedFields(original,values){return Object.fromEntries(Object.entries(values).filter(([k,v])=>!same(original[k],v)));}
// Imported task IDs are remapped on merge, including occurrence identities.
// A task already in the cloud may therefore appear twice; UI warns beforehand.
export function mergeStates(cloud,local){
  const a=checked(cloud),b=checked(local),subjects=new Map(),tasks=new Map();
  for(const s of b.subjects){const existing=a.subjects.find(x=>x.name===s.name);const id=existing?.id||uid();subjects.set(s.id,id);if(!existing)a.subjects.push({...s,id});}
  for(const t of [...b.templates,...b.extras])tasks.set(t.id,uid());
  a.templates.push(...b.templates.map(t=>({...t,id:tasks.get(t.id),order:a.templates.length+t.order,versions:t.versions.map(v=>({...v,subjectId:subjects.get(v.subjectId)}))})));
  a.extras.push(...b.extras.map(t=>({...t,id:tasks.get(t.id),order:a.extras.length+t.order,subjectId:subjects.get(t.subjectId)})));
  for(const prop of ['records','overrides'])for(const [k,v] of Object.entries(b[prop])){const i=k.lastIndexOf('@');a[prop][tasks.get(k.slice(0,i))+k.slice(i)]=v;}
  return checked(a);
}
