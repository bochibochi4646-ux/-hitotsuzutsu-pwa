import test from 'node:test';
import assert from 'node:assert/strict';
import {freshState,tasksOn,backup,validateBackup,toggleTask,moveExtra} from '../core.js';
import {parseCalendar,importCalendarRows} from '../calendar.js';
const wrap=(...events)=>'BEGIN:VCALENDAR\r\nVERSION:2.0\r\n'+events.map(x=>'BEGIN:VEVENT\r\n'+x+'\r\nEND:VEVENT\r\n').join('')+'END:VCALENDAR\r\n';
const subjects=freshState().subjects;
test('weekly BYDAY, multiple days, automatic subjects, DTSTART fallback and ignored times',()=>{const r=parseCalendar(wrap('SUMMARY:数学①\r\nDTSTART;TZID=Asia/Tokyo:20260105T090000\r\nRRULE:FREQ=WEEKLY;BYDAY=MO,WE,FR','SUMMARY:物理②\r\nDTSTART;VALUE=DATE:20260106'),subjects);assert.equal(r.rows.length,2);assert.deepEqual(r.rows[0].weekdays,[1,3,5]);assert.equal(r.rows[0].subjectId,'math');assert.deepEqual(r.rows[1].weekdays,[2]);assert.equal(r.rows[1].subjectId,'physics');});
test('folded lines, escaped ICS text, nested alarms and case-insensitive properties',()=>{const r=parseCalendar(wrap('SUMMARY:英語\\, 長文の\r\n 復習\\;文法\r\nDTSTART:20260105T090000\r\nBEGIN:VALARM\r\nSUMMARY:無視する\r\nEND:VALARM'),subjects);assert.equal(r.rows[0].name,'英語, 長文の復習;文法');assert.equal(r.rows[0].subjectId,'english');});
test('same title on multiple dates merges weekdays and repeated imports do not duplicate',()=>{const r=parseCalendar(wrap('SUMMARY:数学①\r\nDTSTART:20260105T090000','SUMMARY:数学①\r\nDTSTART:20260107T100000'),subjects),s=freshState();assert.equal(r.rows.length,1);assert.deepEqual(r.rows[0].weekdays,[1,3]);assert.deepEqual(importCalendarRows(s,r.rows,'2026-11-03'),{added:1,updated:0,skipped:0});assert.deepEqual(importCalendarRows(s,r.rows,'2026-11-03'),{added:0,updated:0,skipped:1});assert.equal(s.templates.length,1);assert.deepEqual(validateBackup(backup(s)),s);});
test('new weekdays are merged while historical placement and completion remain intact',()=>{const s=freshState(),monday=parseCalendar(wrap('SUMMARY:数学①\r\nDTSTART:20260105T090000'),subjects).rows;importCalendarRows(s,monday,'2026-11-01');const t=tasksOn(s,'2026-11-02','2026-11-03')[0];toggleTask(s,t);const rows=[{...monday[0],weekdays:[3]}];assert.equal(importCalendarRows(s,rows,'2026-11-03').updated,1);assert.equal(tasksOn(s,'2026-11-02','2026-11-03')[0].done,true);assert.equal(tasksOn(s,'2026-11-04','2026-11-03').length,1);});
test('UTC date and BYDAY shift are converted correctly at the local midnight boundary',()=>{const r=parseCalendar(wrap('SUMMARY:英語\r\nDTSTART:20260104T230000Z\r\nRRULE:FREQ=WEEKLY;BYDAY=SU,TU'),subjects,{timeZone:'Asia/Tokyo'});assert.deepEqual(r.rows[0].weekdays,[1,3]);});
test('cancelled, detached and unsupported monthly events are excluded with feedback',()=>{const r=parseCalendar(wrap('SUMMARY:取消\r\nSTATUS:CANCELLED\r\nDTSTART:20260105T090000','SUMMARY:数学\r\nDTSTART:20260105T090000\r\nRRULE:FREQ=MONTHLY;BYDAY=1MO','SUMMARY:物理\r\nDTSTART:20260105T090000\r\nRECURRENCE-ID:20260105T090000'),subjects);assert.equal(r.rows.length,0);assert.equal(r.skipped,3);assert.ok(r.warnings.length);});
test('daily recurrence, dates, EXDATE and interval/end limits are handled explicitly',()=>{const r=parseCalendar(wrap('SUMMARY:鉄壁\r\nDTSTART:20260105T090000\r\nRRULE:FREQ=DAILY;INTERVAL=2;COUNT=10\r\nEXDATE:20260107T090000'),subjects);assert.deepEqual(r.rows[0].weekdays,[0,1,2,3,4,5,6]);assert.equal(r.warnings.length,2);});
test('invalid calendar, truncated events and invalid dates are rejected safely',()=>{assert.throws(()=>parseCalendar('not an ics',subjects));assert.throws(()=>parseCalendar('BEGIN:VCALENDAR\nBEGIN:VEVENT\nEND:VCALENDAR',subjects));const r=parseCalendar(wrap('SUMMARY:英語\r\nDTSTART:20269999T090000'),subjects);assert.equal(r.rows.length,0);assert.equal(r.skipped,1);});
test('unknown subjects use other; categories match renamed/custom subjects; deselection works',()=>{const ss=[...subjects,{id:'chemistry',name:'化学',color:'#885588'}];const r=parseCalendar(wrap('SUMMARY:授業①\r\nCATEGORIES:化学\r\nDTSTART:20260105T090000','SUMMARY:自習\r\nDTSTART:20260106T090000'),ss);assert.equal(r.rows[0].subjectId,'chemistry');assert.equal(r.rows[1].subjectId,'other');const s=freshState();r.rows[0].selected=false;importCalendarRows(s,r.rows,'2026-11-03');assert.equal(s.templates.length,1);});
test('individual ICS candidates preserve same-title distinct dates and UTC local dates',()=>{
  const r=parseCalendar(wrap('SUMMARY:数学\r\nDTSTART:20261104T230000Z','SUMMARY:数学\r\nDTSTART:20261106T090000'),subjects,{groupByName:false,timeZone:'Asia/Tokyo'});
  assert.equal(r.rows.length,2);assert.deepEqual(r.rows.map(x=>x.date),['2026-11-05','2026-11-06']);
  const s=freshState();importCalendarRows(s,r.rows.map(x=>({...x,kind:'extra'})),'2026-11-04');assert.equal(s.extras.length,2);assert.deepEqual(s.extras.map(x=>x.originDate),['2026-11-05','2026-11-06']);
});
test('mixed kinds import independently and round trip through existing backup and sync model',async()=>{
  const {flatten,materialize}=await import('../sync/model.js');
  const s=freshState(),row={name:'英語',subjectId:'english',weekdays:[3],selected:true,date:'2026-11-04'};
  assert.deepEqual(importCalendarRows(s,['daily','fixed','extra'].map(kind=>({...row,kind})),'2026-11-04'),{added:3,updated:0,skipped:0});
  assert.deepEqual(tasksOn(s,'2026-11-04','2026-11-04').map(x=>x.kind).sort(),['daily','extra','fixed']);
  assert.equal(tasksOn(s,'2026-11-05','2026-11-04').length,1);assert.deepEqual(validateBackup(backup(s)),s);
  const cells=Object.fromEntries(Object.entries(flatten(s)).map(([k,value])=>[k,{value,removed:false,rev:1,opId:'test'}]));assert.deepEqual(flatten(materialize(cells)),flatten(s));
});
test('one-day re-import preserves completed state and changed date placement',()=>{
  const s=freshState(),row={name:'復習',subjectId:'math',kind:'extra',date:'2026-11-04',selected:true};
  importCalendarRows(s,[row],'2026-11-04');toggleTask(s,tasksOn(s,'2026-11-04','2026-11-04')[0]);
  moveExtra(s,s.extras[0].id,'2026-11-06','2026-11-04');const before=structuredClone(s);assert.deepEqual(importCalendarRows(s,[row],'2026-11-04'),{added:0,updated:0,skipped:1});assert.deepEqual(s,before);
  importCalendarRows(s,[{...row,date:'2026-11-05'}],'2026-11-04');assert.equal(s.extras.length,2);
});
test('daily import deduplicates its own kind and does not merge into fixed templates',()=>{
  const s=freshState(),row={name:'読む',subjectId:'english',kind:'daily',selected:true};importCalendarRows(s,[row],'2026-11-04');
  toggleTask(s,tasksOn(s,'2026-11-04','2026-11-04')[0]);const before=structuredClone(s);assert.equal(importCalendarRows(s,[row],'2026-11-04').skipped,1);assert.deepEqual(s,before);
  assert.equal(importCalendarRows(s,[{...row,kind:'fixed',weekdays:[4]}],'2026-11-04').added,1);
});
test('invalid mixed import is rejected before any task is changed; deselected invalid row is ignored',()=>{
  const s=freshState(),before=structuredClone(s),row={name:'読む',subjectId:'english',kind:'daily',selected:true};
  for(const invalid of [{kind:'extra',date:'2026-02-30'},{kind:'fixed',weekdays:[]},{kind:'unknown'}]){assert.throws(()=>importCalendarRows(s,[row,{...row,...invalid}],'2026-11-04'));assert.deepEqual(s,before);}
  assert.equal(importCalendarRows(s,[row,{selected:false}],'2026-11-04').added,1);
});
test('monthly and repeated events can be chosen as one-day tasks without recurrence expansion',()=>{
  const r=parseCalendar(wrap('SUMMARY:模試\r\nDTSTART:20261104T090000\r\nRRULE:FREQ=MONTHLY;BYDAY=1WE','SUMMARY:鉄壁\r\nDTSTART:20261104T090000\r\nRRULE:FREQ=DAILY\r\nRDATE:20261110T090000'),subjects,{groupByName:false});
  assert.equal(r.rows.length,2);assert.ok(r.warnings.length);const s=freshState();importCalendarRows(s,r.rows.map(x=>({...x,kind:'extra'})),'2026-11-04');assert.equal(s.extras.length,2);assert.ok(s.extras.every(x=>x.originDate==='2026-11-04'));
});
