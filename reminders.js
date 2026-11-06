import {today,addDays,tasksOn,progress} from './core.js';
export const DEFAULT_REMINDER_TIME='20:00';
export const REMINDER_MESSAGES=[
  'まだタスクが{n}個残ってます！',
  'まだ{n}個残ってるけどいいの？',
  'おーい、残り{n}個がこっち見てるよ。',
  '今日のタスク、あと{n}個。忘れたふりしてない？',
  '残り{n}個。通知を消す前に、ひとつだけどう？',
  'あと{n}個あるの、ちゃんと見えてますよ。',
  'タスク{n}個「まだ待ってるんですけど。」',
  '今日の自分へ。残り{n}個、置いていきますね。',
  '残り{n}個。明日の自分に全部パスする気？',
  '通知です。はい、残り{n}個の件です。',
  'あと{n}個。ひとつ終わるまで、ちょっと気にならない？',
  '残り{n}個。そろそろ出番じゃない？'
];
export const validReminderTime=s=>typeof s==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(s);
export function reminderText(count,seed=0){if(!Number.isSafeInteger(count)||count<0)throw new Error('残り件数が正しくないよ');return REMINDER_MESSAGES[((seed%REMINDER_MESSAGES.length)+REMINDER_MESSAGES.length)%REMINDER_MESSAGES.length].replaceAll('{n}',String(count));}
export function reminderCounts(state,start=addDays(today(),-1),days=36){return Object.fromEntries(Array.from({length:days},(_,i)=>{const d=addDays(start,i),p=progress(tasksOn(state,d,d));return [d,p.total-p.done];}));}
const formatters=new Map();
export function zonedParts(now,zone){let formatter=formatters.get(zone);if(!formatter){formatter=new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});formatters.set(zone,formatter);}const parts=formatter.formatToParts(new Date(now)),get=t=>parts.find(p=>p.type===t).value;return {day:`${get('year')}-${get('month')}-${get('day')}`,time:`${get('hour')}:${get('minute')}`};}
// Search real instants, including skipped/repeated local minutes at DST changes.
export function nextReminder(now,time,zone){
  if(!validReminderTime(time))throw new Error('通知時刻を確認してね');
  const minute=Math.floor(now/60000)*60000,local=zonedParts(now,zone),offsets=new Set();
  for(const t of [minute-36*3600000,minute,minute+36*3600000]){const p=zonedParts(t,zone);offsets.add(Date.parse(p.day+'T'+p.time+':00Z')-t);}
  const candidates=[];
  for(let i=0;i<3;i++){const day=addDays(local.day,i),nominal=Date.parse(day+'T'+time+':00Z');for(const offset of offsets){const t=nominal-offset,p=zonedParts(t,zone);if(t>now&&p.day===day&&p.time===time)candidates.push(t);}}
  if(!candidates.length)throw new Error('通知時刻を計算できなかったよ');return Math.min(...candidates);
}
export function messageSeed(uid,day){let n=0;for(const c of uid+day)n=(n*31+c.charCodeAt(0))>>>0;return n;}
