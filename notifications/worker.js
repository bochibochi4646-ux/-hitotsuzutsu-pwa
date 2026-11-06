import {createRemoteJWKSet,jwtVerify} from 'jose';
import {buildPushPayload} from '@block65/webcrypto-web-push';
import {validDate} from '../core.js';
import {validReminderTime,nextReminder,zonedParts,reminderText,messageSeed} from '../reminders.js';
const jwks=createRemoteJWKSet(new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'));
const problem=(message,status=400)=>Object.assign(new Error(message),{status});
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
const hash=async value=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value)))].map(x=>x.toString(16).padStart(2,'0')).join('');
export function validateSubscription(s){
  if(!s||typeof s.endpoint!=='string'||s.endpoint.length>2048)throw problem('通知先が正しくないよ');
  const u=new URL(s.endpoint),host=u.hostname;
  if(u.protocol!=='https:'||u.port||u.username||u.password||u.hash||!(host==='fcm.googleapis.com'||host==='web.push.apple.com'||host.endsWith('.push.apple.com')||host==='updates.push.services.mozilla.com'))throw problem('対応していない通知先だよ');
  if(!/^[A-Za-z0-9_-]{87}$/.test(s.keys?.p256dh)||!/^[A-Za-z0-9_-]{22}$/.test(s.keys?.auth))throw problem('通知キーが正しくないよ');
  return {endpoint:s.endpoint,keys:{p256dh:s.keys.p256dh,auth:s.keys.auth},expirationTime:null};
}
export function validateCounts(counts){const a=Object.entries(counts||{});if(a.length<1||a.length>36||a.some(([d,n])=>!validDate(d)||!Number.isSafeInteger(n)||n<0||n>100000))throw problem('残り件数が正しくないよ');return Object.fromEntries(a);}
export async function authenticate(request,env,keys=jwks){
  const match=/^Bearer ([^ ]+)$/.exec(request.headers.get('Authorization')||'');if(!match)throw problem('ログインしてね',401);
  try{const {payload}=await jwtVerify(match[1],keys,{issuer:`https://securetoken.google.com/${env.FIREBASE_PROJECT_ID}`,audience:env.FIREBASE_PROJECT_ID,algorithms:['RS256']});if(!/^[a-zA-Z0-9_-]{1,128}$/.test(payload.sub||''))throw Error();return {uid:payload.sub,token:match[1]};}catch{throw problem('ログインを確認してね',401);}
}
async function body(request){if(Number(request.headers.get('Content-Length'))>16000)throw problem('データが大きすぎるよ',413);const text=await request.text();if(text.length>16000)throw problem('データが大きすぎるよ',413);try{return JSON.parse(text);}catch{throw problem('形式が正しくないよ');}}
export async function sendPush(env,row,data,fetcher=fetch){
  const sub=validateSubscription(JSON.parse(row.subscription));
  const payload=await buildPushPayload({data,options:{ttl:900,urgency:'normal',topic:'hitotsuzutsu-daily'}},{...sub},{subject:env.VAPID_SUBJECT,publicKey:env.VAPID_PUBLIC_KEY,privateKey:env.VAPID_PRIVATE_KEY});
  return fetcher(sub.endpoint,{...payload,redirect:'error',signal:AbortSignal.timeout(10000)});
}
async function route(request,env,authenticator){
  const path=new URL(request.url).pathname;
  if(path==='/config'&&request.method==='GET'){if(!env.DB||!env.VAPID_PUBLIC_KEY||!env.VAPID_PRIVATE_KEY)throw problem('通知サーバーは準備中だよ',503);return json({publicKey:env.VAPID_PUBLIC_KEY});}
  if(request.method!=='POST')return json({error:'not found'},404);
  const input=await body(request);
  // Revocation is a device-bound capability, queued locally for offline logout.
  if(path==='/revoke'){
    if(!/^[a-f0-9]{64}$/.test(input.id||'')||!/^[a-f0-9]{64}$/.test(input.secret||''))throw problem('通知停止の形式が正しくないよ');
    await env.DB.prepare('DELETE FROM subscriptions WHERE id=? AND revoke_hash=?').bind(input.id,await hash(input.secret)).run();return json({ok:true});
  }
  const {uid,token}=await authenticator(request,env);
  if(path==='/status'){const row=await env.DB.prepare('SELECT COUNT(*) AS n FROM subscriptions WHERE uid=?').bind(uid).first();return json({subscribed:row.n>0});}
  if(path==='/subscribe'){
    const sub=validateSubscription(input.subscription);if(!validReminderTime(input.time)||!/^[a-f0-9]{64}$/.test(input.secret||''))throw problem('通知設定を確認してね');
    try{zonedParts(Date.now(),input.timezone);}catch{throw problem('タイムゾーンを確認してね');}
    const id=await hash(sub.endpoint),prior=await env.DB.prepare('SELECT uid FROM subscriptions WHERE id=?').bind(id).first();if(prior&&prior.uid!==uid)throw problem('前のアカウントの通知停止を完了してね',409);
    const count=await env.DB.prepare('SELECT COUNT(*) AS n FROM subscriptions WHERE uid=?').bind(uid).first();if(!prior&&count.n>=10)throw problem('通知できる端末は10台までだよ',429);
    const origin=request.headers.get('Origin');
    await env.DB.prepare('INSERT INTO subscriptions(id,uid,subscription,app_origin,time,timezone,next_at,revoke_hash) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET subscription=excluded.subscription,app_origin=excluded.app_origin,time=excluded.time,timezone=excluded.timezone,next_at=excluded.next_at,revoke_hash=excluded.revoke_hash WHERE subscriptions.uid=excluded.uid').bind(id,uid,JSON.stringify(sub),origin,input.time,input.timezone,nextReminder(Date.now(),input.time,input.timezone),await hash(input.secret)).run();return json({id});
  }
  if(path==='/snapshot'){
    const counts=validateCounts(input.counts);if(!/^[a-zA-Z0-9_-]{1,100}$/.test(input.generation||'')||!Number.isSafeInteger(input.rev)||input.rev<0)throw problem('同期状態を確認してね');
    const meta=await fetch(`https://firestore.googleapis.com/v1/projects/${env.FIREBASE_PROJECT_ID}/databases/(default)/documents/users/${uid}/sync/meta`,{headers:{Authorization:`Bearer ${token}`},signal:AbortSignal.timeout(10000)});if(!meta.ok)throw problem('同期が終わってから再試行してね',409);
    const doc=await meta.json();if(doc.fields?.generation?.stringValue!==input.generation||Number(doc.fields?.rev?.integerValue)!==input.rev||!doc.updateTime)throw problem('最新データの同期待ちだよ',409);
    await env.DB.prepare('INSERT INTO snapshots(uid,server_at,generation,rev,counts,updated_at) VALUES(?,?,?,?,?,?) ON CONFLICT(uid) DO UPDATE SET server_at=excluded.server_at,generation=excluded.generation,rev=excluded.rev,counts=excluded.counts,updated_at=excluded.updated_at WHERE excluded.server_at>=snapshots.server_at').bind(uid,doc.updateTime,input.generation,input.rev,JSON.stringify(counts),Date.now()).run();return json({ok:true});
  }
  if(path==='/test'){
    const row=await env.DB.prepare('SELECT * FROM subscriptions WHERE id=? AND uid=?').bind(input.id,uid).first();if(!row)throw problem('この端末の通知をオンにしてね',404);
    if(Date.now()-row.last_test_at<60000)throw problem('テスト通知は1分待ってね',429);
    const claim=await env.DB.prepare('UPDATE subscriptions SET last_test_at=? WHERE id=? AND uid=? AND last_test_at<? RETURNING id').bind(Date.now(),input.id,uid,Date.now()-60000).first();if(!claim)throw problem('1分待ってね',429);
    const day=zonedParts(Date.now(),row.timezone).day,snapshot=await env.DB.prepare('SELECT counts FROM snapshots WHERE uid=?').bind(uid).first(),count=JSON.parse(snapshot?.counts||'{}')[day]??0;
    const res=await sendPush(env,row,{uid,day,test:true,body:count?reminderText(count,messageSeed(uid,day)):'テスト通知だよ。今日はもうタスクが残ってないね！'});if(!res.ok)throw problem('通知先へ送れなかったよ',502);return json({ok:true});
  }
  return json({error:'not found'},404);
}
export async function handleRequest(request,env,authenticator=authenticate){
  const origin=request.headers.get('Origin'),allowed=(env.ALLOWED_ORIGINS||'').split(',');
  if(!origin||!allowed.includes(origin))return json({error:'origin denied'},403);
  let response;
  try{response=request.method==='OPTIONS'?new Response(null,{status:204}):await route(request,env,authenticator);}catch(e){response=json({error:e.status?e.message:'通知サーバーに接続できなかったよ'},e.status||503);}
  response.headers.set('Access-Control-Allow-Origin',origin);response.headers.set('Vary','Origin');response.headers.set('Access-Control-Allow-Headers','Authorization, Content-Type');response.headers.set('Access-Control-Allow-Methods','GET, POST, OPTIONS');return response;
}
export async function runScheduled(env,now=Date.now(),sender=sendPush){
  const {results}=await env.DB.prepare('SELECT * FROM subscriptions WHERE next_at<=? AND lease_until<? ORDER BY next_at LIMIT 4').bind(now,now).all();
  for(const row of results){
    const {day,time}=zonedParts(now,row.timezone),next=nextReminder(now,row.time,row.timezone);
    // A delayed cron should never deliver last night's reminder the next morning.
    const late=now-row.next_at>15*60000;
    const claim=await env.DB.prepare('UPDATE subscriptions SET lease_until=? WHERE id=? AND next_at=? AND lease_until<? RETURNING id').bind(now+120000,row.id,row.next_at,now).first();if(!claim)continue;
    const snapshot=await env.DB.prepare('SELECT counts FROM snapshots WHERE uid=?').bind(row.uid).first(),count=JSON.parse(snapshot?.counts||'{}')[day];
    if(late||row.last_day===day||!count){await env.DB.prepare('UPDATE subscriptions SET next_at=?,lease_until=0 WHERE id=?').bind(next,row.id).run();continue;}
    try{
      const res=await sender(env,row,{uid:row.uid,day,body:reminderText(count,messageSeed(row.uid,day))});
      if(res.status===404||res.status===410){await env.DB.prepare('DELETE FROM subscriptions WHERE id=? AND uid=?').bind(row.id,row.uid).run();continue;}
      if(!res.ok)throw Error('push failed');
      await env.DB.prepare('UPDATE subscriptions SET next_at=?,last_day=?,lease_until=0 WHERE id=?').bind(next,day,row.id).run();
    }catch{await env.DB.prepare('UPDATE subscriptions SET lease_until=? WHERE id=?').bind(now+120000,row.id).run();}
  }
}
export default {fetch(request,env){return handleRequest(request,env);},async scheduled(event,env,ctx){ctx.waitUntil(runScheduled(env));}};
