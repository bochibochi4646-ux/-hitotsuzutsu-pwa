import {validDate,dayOfWeek,addTemplate,updateTemplate,versionAt,addExtra} from './core.js';

const BYDAY=['SU','MO','TU','WE','TH','FR','SA'];
export const normalizedName=s=>s.normalize('NFKC').replace(/\s+/g,' ').trim().toLowerCase();
const unescapeText=s=>s.replace(/\\([nN,;\\])/g,(_,c)=>c==='n'||c==='N'?'\n':c);
function property(line){let quote=false,split=-1;for(let i=0;i<line.length;i++){if(line[i]==='"')quote=!quote;if(line[i]===':'&&!quote){split=i;break;}}if(split<0)return null;const parts=line.slice(0,split).split(';'),name=parts.shift().toUpperCase(),params={};for(const p of parts){const at=p.indexOf('=');if(at>0)params[p.slice(0,at).toUpperCase()]=p.slice(at+1).replace(/^"|"$/g,'');}return {name,params,value:line.slice(split+1)};}
function eventDate(prop,timeZone){if(!prop)return null;const m=/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec(prop.value);if(!m)return null;const raw=`${m[1]}-${m[2]}-${m[3]}`;if(!validDate(raw)||m[4]&&(Number(m[4])>23||Number(m[5])>59||Number(m[6]||0)>60))return null;
  let date=raw;
  if(m[7]){const instant=new Date(`${raw}T${m[4]}:${m[5]}:${m[6]||'00'}Z`);if(Number.isNaN(instant.getTime()))return null;const parts=new Intl.DateTimeFormat('en-US',{timeZone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(instant);const get=t=>parts.find(p=>p.type===t).value;date=`${get('year')}-${get('month')}-${get('day')}`;}
  return {date,weekday:dayOfWeek(date),shift:(dayOfWeek(date)-dayOfWeek(raw)+7)%7};
}
export function inferSubject(name,categories,subjects){const text=normalizedName(categories+' '+name);for(const s of subjects){if(s.id!=='other'&&text.includes(normalizedName(s.name)))return s.id;}const rules=[[/数学|算数|\bmath(?:ematics)?\b/,'math'],[/英語|英文|英単語|英会話|鉄壁|\benglish\b/,'english'],[/物理|\bphysics\b/,'physics']];for(const [regex,id] of rules)if(regex.test(text)&&subjects.some(s=>s.id===id))return id;return 'other';}

// Import task candidates; never expand an unbounded calendar recurrence.
export function parseCalendar(text,subjects,{timeZone=Intl.DateTimeFormat().resolvedOptions().timeZone,groupByName=true}={}){
  if(typeof text!=='string'||text.length>5*1024*1024)throw new Error('5MB以下のICSファイルを選んでね。');
  const lines=text.replace(/^\uFEFF/,'').replace(/\r\n[ \t]|\n[ \t]|\r[ \t]/g,'').split(/\r\n|\n|\r/);
  if(!lines.some(l=>l.toUpperCase()==='BEGIN:VCALENDAR')||!lines.some(l=>l.toUpperCase()==='END:VCALENDAR'))throw new Error('ICS形式のカレンダーファイルを選んでね。');
  const events=[];let event=null,depth=0;
  for(const line of lines){const p=property(line);if(!p)continue;if(p.name==='BEGIN'&&p.value.toUpperCase()==='VEVENT'){if(event)throw new Error('予定の区切りが壊れているよ。別のICSファイルを試してね。');event=[];depth=0;continue;}if(!event)continue;if(p.name==='BEGIN'){depth++;continue;}if(p.name==='END'){if(p.value.toUpperCase()==='VEVENT'){if(depth)throw new Error('ICSの予定の区切りが正しくないよ。');events.push(event);event=null;if(events.length>2000)throw new Error('一度に読み込める予定は2,000件までだよ。');}else depth--;continue;}if(depth===0)event.push(p);}
  if(event)throw new Error('途中で切れたICSファイルのようだよ。書き出し直してね。');
  const groups=new Map(),entries=[],warnings=new Set();let skipped=0;
  for(const props of events){const get=n=>props.find(p=>p.name===n),all=n=>props.filter(p=>p.name===n);
    if(get('STATUS')?.value.toUpperCase()==='CANCELLED'){skipped++;continue;}
    if(get('RECURRENCE-ID')){skipped++;warnings.add('個別に変更された繰り返し予定は除外したよ。必要なら取り込み後に調整してね。');continue;}
    const name=unescapeText(get('SUMMARY')?.value||'').replace(/\s+/g,' ').trim();const start=eventDate(get('DTSTART'),timeZone);
    if(!name||name.length>120||!start){skipped++;warnings.add('名前がない・長すぎる、または開始日が読み取れない予定は除外したよ。');continue;}
    const weekdays=new Set();const rules=all('RRULE');let supported=true;
    if(rules.length){for(const rule of rules){const fields=Object.fromEntries(rule.value.toUpperCase().split(';').map(p=>{const i=p.indexOf('=');return [p.slice(0,i),p.slice(i+1)];}));if(!['WEEKLY','DAILY'].includes(fields.FREQ)){supported=false;break;}
      if(fields.BYDAY){for(const code of fields.BYDAY.split(',')){const n=BYDAY.indexOf(code);if(n<0){supported=false;break;}weekdays.add((n+start.shift)%7);}}
      else if(fields.FREQ==='DAILY')for(let i=0;i<7;i++)weekdays.add(i);else weekdays.add(start.weekday);
      if(fields.INTERVAL&&fields.INTERVAL!=='1'||fields.COUNT||fields.UNTIL||fields.BYMONTH||fields.BYMONTHDAY||fields.BYSETPOS)warnings.add('固定タスクでは回数・終了日・隔週などの条件を引き継がず、選んだ曜日に毎週表示するよ。');
    }}else weekdays.add(start.weekday);
    if(!supported||!weekdays.size){if(groupByName){skipped++;warnings.add('月・年単位など、毎週に変換できない繰り返し予定は除外したよ。');continue;}weekdays.clear();weekdays.add(start.weekday);warnings.add('月・年単位などの繰り返し条件は引き継がないよ。固定タスクにする場合は、開始日の曜日を候補にしているので確認してね。');}
    for(const prop of all('RDATE'))for(const date of prop.value.split(',')){const d=eventDate({...prop,value:date},timeZone);if(d)weekdays.add(d.weekday);else warnings.add('読み取れない追加日付は除外したよ。');}
    if(get('EXDATE'))warnings.add('除外日付は引き継がないよ。毎日・固定タスクでは、その日も表示するよ。');
    const categories=unescapeText(all('CATEGORIES').map(p=>p.value).join(' ')),subjectId=inferSubject(name,categories,subjects),key=normalizedName(name)+'|'+subjectId;
    entries.push({name,subjectId,date:start.date,weekdays:[...weekdays].sort(),selected:true});
    if(!groups.has(key))groups.set(key,{name,subjectId,weekdays:[],selected:true});const row=groups.get(key);row.weekdays=[...new Set([...row.weekdays,...weekdays])].sort();
  }
  return {rows:groupByName?[...groups.values()]:entries,eventCount:events.length,skipped,warnings:[...warnings]};
}

export function importCalendarRows(state,rows,startDate){
  if(!validDate(startDate))throw new Error('開始日を選んでね。');
  // Validate every selected row before changing state, including mixed-kind imports.
  const selected=rows.filter(row=>row.selected).map(row=>{
    const kind=row.kind??'fixed',name=typeof row.name==='string'?row.name.trim():'';
    if(!['daily','fixed','extra'].includes(kind)||!name||name.length>120||!state.subjects.some(s=>s.id===row.subjectId))throw new Error('タスクの種類・名前・科目を確認してね。');
    if(kind==='extra'&&!validDate(row.date))throw new Error('1日タスクの登録日を確認してね。');
    if(kind==='fixed'&&(!Array.isArray(row.weekdays)||!row.weekdays.length||row.weekdays.some(n=>!Number.isInteger(n)||n<0||n>6)))throw new Error('固定タスクの曜日を1つ以上選んでね。');
    return {...row,kind,name};
  });
  const summary={added:0,updated:0,skipped:0};
  for(const row of selected){
    const {name,kind,subjectId}=row;
    if(kind==='extra'){
      // Re-importing an existing occurrence must not reset its completion or placement.
      const existing=state.extras.some(t=>!t.deletedFrom&&t.originDate===row.date&&normalizedName(t.name)===normalizedName(name)&&t.subjectId===subjectId);
      if(existing)summary.skipped++;else {addExtra(state,{name,subjectId,date:row.date});summary.added++;}
      continue;
    }
    const existing=state.templates.find(t=>{const v=versionAt(t,startDate);return t.kind===kind&&v&&!v.deleted&&normalizedName(v.name)===normalizedName(name)&&v.subjectId===subjectId;});
    if(existing){const v=versionAt(existing,startDate),weekdays=kind==='fixed'?[...new Set([...v.weekdays,...row.weekdays])].sort():[];if(kind==='daily'||weekdays.length===v.weekdays.length)summary.skipped++;else {updateTemplate(state,existing.id,{weekdays},startDate);summary.updated++;}}
    else {addTemplate(state,{name,subjectId,kind,weekdays:kind==='fixed'?[...new Set(row.weekdays)].sort():[]},startDate);summary.added++;}
  }
  return summary;
}
