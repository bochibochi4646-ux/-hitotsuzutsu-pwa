// Civil dates are calculated in UTC; the current day follows the device timezone.
export const DAYS = ['日','月','火','水','木','金','土'];
export const THEMES = {green:'#47755b',blue:'#4b6fbc',purple:'#8764b3',pink:'#b86385',mono:'#626567'};
export function today(now=new Date()){return `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}`;}
export function validDate(s){if(typeof s!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(s)||s<'1900-01-01'||s>'2199-12-31')return false;const d=new Date(s+'T12:00:00Z');return !Number.isNaN(d.getTime())&&d.toISOString().slice(0,10)===s;}
export function addDays(s,n){let d=new Date(s+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);}
export function diffDays(a,b){return Math.round((Date.parse(a+'T12:00:00Z')-Date.parse(b+'T12:00:00Z'))/86400000);}
export function dayOfWeek(s){return new Date(s+'T12:00:00Z').getUTCDay();}
export function weekStart(s){return addDays(s,-dayOfWeek(s));}
export function uid(){if(globalThis.crypto?.randomUUID)return globalThis.crypto.randomUUID();const bytes=new Uint8Array(16);if(globalThis.crypto?.getRandomValues)globalThis.crypto.getRandomValues(bytes);else for(let i=0;i<16;i++)bytes[i]=Math.floor(Math.random()*256);return Array.from(bytes,x=>x.toString(16).padStart(2,'0')).join('');}
export function freshState(){return {format:'weekly-todo',version:1,subjects:[{id:'math',name:'数学',color:'#6696d5'},{id:'english',name:'英語',color:'#d98283'},{id:'physics',name:'物理',color:'#d4b34d'},{id:'other',name:'その他',color:'#ffffff'}],templates:[],extras:[],records:{},overrides:{},settings:{theme:'green',dark:false,onboarded:false}};}
export function versionAt(t,d){return [...t.versions].reverse().find(v=>v.from<=d);}
export function addTemplate(s,{name,subjectId,kind,weekdays=[]},date){const t={id:uid(),kind,order:s.templates.length,versions:[{from:date,name,subjectId,weekdays:kind==='fixed'?[...weekdays]:[],deleted:false}]};s.templates.push(t);return t;}
export function updateTemplate(s,id,values,date){const t=s.templates.find(x=>x.id===id);if(!t)return;const v=versionAt(t,date)||t.versions[0];const next={...v,...values,from:date};t.versions=t.versions.filter(v=>v.from!==date&&(!values.deleted||v.from<date));t.versions.push(next);t.versions.sort((a,b)=>a.from.localeCompare(b.from));}
export function addExtra(s,{name,subjectId,date,due=null}){const t={id:uid(),name,subjectId,originDate:date,due,order:s.extras.length,segments:[{start:date,end:null}],completedDate:null,deletedFrom:null};s.extras.push(t);return t;}
export function tasksOn(s,date,now=today()){
  const result=[];
  for(const t of s.templates){
    // The source day is the occurrence identity even when manually moved.
    const sourceDays=new Set([date]);
    for(const [key,target] of Object.entries(s.overrides))if(key.startsWith(t.id+'@') && target===date)sourceDays.add(key.slice(t.id.length+1));
    for(const sourceDate of sourceDays){const v=versionAt(t,sourceDate);if(!v || v.deleted || (t.kind==='fixed'&&!v.weekdays.includes(dayOfWeek(sourceDate))))continue;
      const key=t.id+'@'+sourceDate;
      if((s.overrides[key]||sourceDate)!==date)continue;
      result.push({id:t.id,key,kind:t.kind,name:v.name,subjectId:v.subjectId,date,sourceDate,done:!!s.records[key],order:t.order});
    }
  }
  for(const t of s.extras){
    if(t.deletedFrom && date>=t.deletedFrom)continue;
    const visible=t.segments.some(g=>g.start<=date && (g.end===null?(date<=now||date===g.start):date<=g.end));
    if(!visible)continue;
    result.push({id:t.id,key:'extra@'+t.id,kind:'extra',name:t.name,subjectId:t.subjectId,date,sourceDate:t.originDate,done:t.completedDate===date,order:t.order,due:t.due,carry:Math.max(0,diffDays(date,t.originDate))});
  }
  const ranks=new Map(s.subjects.map((x,i)=>[x.id,i]));
  return result.sort((a,b)=>(ranks.get(a.subjectId)??999)-(ranks.get(b.subjectId)??999)||a.order-b.order||a.id.localeCompare(b.id));
}
export function progress(tasks){const unique=new Map();for(const t of tasks){const old=unique.get(t.key);unique.set(t.key,{done:!!old?.done||t.done});}const total=unique.size,done=[...unique.values()].filter(t=>t.done).length;return {done,total,percent:total?Math.round(done/total*100):0};}
export function weekProgress(s,date,now=today()){const start=weekStart(date);return progress(Array.from({length:7},(_,i)=>tasksOn(s,addDays(start,i),now)).flat());}
export function toggleTask(s,task){
  if(task.kind!=='extra'){s.records[task.key]=!s.records[task.key];return;}
  const t=s.extras.find(x=>x.id===task.id);if(!t)return;
  if(t.completedDate===task.date){t.completedDate=null;const g=t.segments.findLast(g=>g.start<=task.date);if(g)g.end=null;}
  else {t.completedDate=task.date;t.segments=t.segments.filter(g=>g.start<=task.date).map(g=>({...g,end:g.end===null||g.end>task.date?task.date:g.end}));}
}
export function moveExtra(s,id,target,now=today()){
  const t=s.extras.find(x=>x.id===id);if(!t)return;
  const cutoff=addDays(target<now?target:now,-1);
  t.segments=t.segments.filter(g=>g.start<=cutoff).map(g=>({...g,end:g.end===null||g.end>cutoff?cutoff:g.end}));
  t.segments.push({start:target,end:null});t.completedDate=null;t.deletedFrom=null;
}
export function deleteTask(s,task,now=today()){
  if(task.kind==='extra'){const t=s.extras.find(x=>x.id===task.id);if(t)t.deletedFrom=now;}
  else updateTemplate(s,task.id,{deleted:true},now);
}
export function deleteSubject(s,id){if(id==='other')return;s.subjects=s.subjects.filter(x=>x.id!==id);for(const t of s.templates)for(const v of t.versions)if(v.subjectId===id)v.subjectId='other';for(const t of s.extras)if(t.subjectId===id)t.subjectId='other';}
export function backup(s){return {format:'weekly-todo',version:1,exportedAt:new Date().toISOString(),data:structuredClone(s)};}
export function validateBackup(input){
  const fail=()=>{throw new Error('管理ファイルの形式・内容が正しくないよ。週間ToDoから書き出したJSONを選んでね。');};
  if(!input||input.format!=='weekly-todo'||input.version!==1||!input.data)fail();
  const s=input.data;
  if(s.format!=='weekly-todo'||s.version!==1||!Array.isArray(s.subjects)||!s.subjects.length||s.subjects.length>100||!Array.isArray(s.templates)||s.templates.length>10000||!Array.isArray(s.extras)||s.extras.length>20000||!s.settings)fail();
  const id=x=>typeof x==='string'&&/^[a-zA-Z0-9_-]{1,100}$/.test(x);
  const name=x=>typeof x==='string'&&x.trim().length>0&&x.length<=120;
  const date=x=>validDate(x);
  const nilDate=x=>x===null||date(x);
  const order=x=>Number.isSafeInteger(x)&&x>=0&&x<10000000;
  const unique=a=>new Set(a).size===a.length;
  if(!unique(s.subjects.map(x=>x.id)))fail();
  for(const x of s.subjects)if(!id(x.id)||!name(x.name)||!/^#[0-9a-fA-F]{6}$/.test(x.color))fail();
  if(!s.subjects.some(x=>x.id==='other'))fail();
  const sub=x=>s.subjects.some(y=>y.id===x);
  const ids=[...s.templates,...s.extras].map(x=>x.id);if(!unique(ids))fail();
  const keys=new Map();
  for(const t of s.templates){if(!id(t.id)||!['daily','fixed'].includes(t.kind)||!order(t.order)||!Array.isArray(t.versions)||!t.versions.length||t.versions.length>10000)fail();let prev='';
    for(const v of t.versions){if(!date(v.from)||v.from<=prev||!name(v.name)||!sub(v.subjectId)||typeof v.deleted!=='boolean'||!Array.isArray(v.weekdays)||!unique(v.weekdays)||v.weekdays.some(x=>!Number.isInteger(x)||x<0||x>6)||(t.kind==='fixed'&&!v.deleted&&!v.weekdays.length))fail();prev=v.from;}keys.set(t.id,t);
  }
  for(const t of s.extras){if(!id(t.id)||!name(t.name)||!sub(t.subjectId)||!date(t.originDate)||!nilDate(t.due)||!nilDate(t.completedDate)||!nilDate(t.deletedFrom)||!order(t.order)||!Array.isArray(t.segments)||!t.segments.length||t.segments.length>10000)fail();let prevEnd='';
    for(let i=0;i<t.segments.length;i++){const g=t.segments[i];if(!date(g.start)||!nilDate(g.end)||(g.end&&g.end<g.start)||(prevEnd&&g.start<=prevEnd)||(g.end===null&&i!==t.segments.length-1))fail();prevEnd=g.end;}
    if(t.completedDate&&!t.segments.some(g=>g.end===t.completedDate))fail();
  }
  // A schedule edit can hide an already recorded occurrence. Retain its record for history.
  const recordKey=k=>{const p=k.lastIndexOf('@'),t=keys.get(k.slice(0,p)),d=k.slice(p+1);return !!t&&date(d);};
  for(const prop of ['records','overrides'])if(!s[prop]||typeof s[prop]!=='object'||Array.isArray(s[prop])||Object.keys(s[prop]).length>300000)fail();
  for(const [k,v] of Object.entries(s.records))if(!recordKey(k)||typeof v!=='boolean')fail();
  for(const [k,v] of Object.entries(s.overrides))if(!recordKey(k)||!date(v))fail();
  if(!Object.hasOwn(THEMES,s.settings.theme)||typeof s.settings.dark!=='boolean'||typeof s.settings.onboarded!=='boolean')fail();
  // Explicitly reconstruct trusted fields. Imported HTML and unknown keys never enter the app.
  return {format:'weekly-todo',version:1,subjects:s.subjects.map(({id,name,color})=>({id,name,color})),templates:s.templates.map(({id,kind,order,versions})=>({id,kind,order,versions:versions.map(({from,name,subjectId,weekdays,deleted})=>({from,name,subjectId,weekdays:[...weekdays],deleted}))})),extras:s.extras.map(({id,name,subjectId,originDate,due,order,segments,completedDate,deletedFrom})=>({id,name,subjectId,originDate,due,order,segments:segments.map(({start,end})=>({start,end})),completedDate,deletedFrom})),records:Object.fromEntries(Object.entries(s.records)),overrides:Object.fromEntries(Object.entries(s.overrides)),settings:{theme:s.settings.theme,dark:s.settings.dark,onboarded:s.settings.onboarded}};
}
