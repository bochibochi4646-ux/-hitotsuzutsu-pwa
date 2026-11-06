import {readLocal,updateLocal,readVault} from './sync/local.js';
import {DEFAULT_REMINDER_TIME,validReminderTime,reminderCounts} from './reminders.js';
import {reminderServiceUrl} from './reminder-config.js';
const enc=new TextEncoder(),hex=a=>[...a].map(x=>x.toString(16).padStart(2,'0')).join('');
const digest=async value=>hex(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(value))));
const key=uid=>'notify:'+uid;
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export class ReminderClient{
  constructor(engine,refresh){this.engine=engine;this.refresh=refresh;this.pref={enabled:false,time:DEFAULT_REMINDER_TIME};this.message='通知はオフだよ';this.uid=null;this.seq=0;this.snapshotKey='';this.anySubscribed=false;this.busy=false;
    document.addEventListener('submit',e=>{if(e.target.id!=='reminder-form')return;e.preventDefault();this.save(e.target);});
    document.addEventListener('click',e=>{if(e.target.closest('[data-reminder-test]'))this.test();});
    engine.addEventListener('scope',()=>this.attach());engine.addEventListener('change',()=>this.dataChanged());engine.addEventListener('status',()=>this.schedule());
    window.addEventListener('online',()=>{this.revokePending().catch(()=>{});this.checkRemote().catch(()=>{});this.schedule();});this.interval=setInterval(()=>{this.revokePending().catch(()=>{});this.checkRemote().catch(()=>{});this.schedule();},60000);
  }
  dataChanged(){if(!this.loading&&this.engine.accepted&&this.engine.scope.mode==='account'&&this.uid!==this.engine.scope.uid)return this.attach();this.schedule();}
  supported(){return 'Notification'in window&&'serviceWorker'in navigator&&'PushManager'in window;}
  panel(){const ready=this.uid&&!this.loading,configured=!!reminderServiceUrl,supported=this.supported();return `<section class="panel"><h2>タスクの通知</h2><p class="setting-desc">残っているタスクを、1日1回ちょっとしつこくお知らせ。<br>初期時刻は20:00。タスクが0個の日は通知しないよ。</p><form id="reminder-form"><label class="reminder-toggle"><input name="enabled" type="checkbox" ${this.pref.enabled?'checked':''} ${!ready||!supported||!configured?'disabled':''}>この端末で通知する</label><div class="field"><label for="reminder-time">通知する時刻</label><input id="reminder-time" name="time" type="time" value="${esc(this.pref.time)}" required ${!ready?'disabled':''}></div><p class="setting-hint">${!this.uid?'ログイン後に設定できるよ。':!supported?'iPad・iPhoneはホーム画面に追加したアプリから開いてね。':!configured?'通知の送信機能を準備中だよ。時刻の設定は保存できるよ。':'オンにすると、この端末の通知許可を確認するよ。'}<br>時刻・オン/オフはアカウント別・端末別。ログアウトすると通知はオフになるよ。端末のタイムゾーンで通知するよ。OSの設定や通信状態によって遅れることがあるよ。<br>通知用サーバーにアカウントの識別情報・通知先・残り件数を送るよ。パスワードやタスク名は送らないよ。</p><p class="setting-hint" data-reminder-status role="status">${esc(this.message)}</p><div class="account-actions"><button class="btn primary" type="submit" ${!ready?'disabled':''}>通知設定を保存</button><button class="btn" type="button" data-reminder-test ${!this.pref.enabled||!configured?'disabled':''}>テスト通知</button></div><details class="setting-hint"><summary>通知文の例</summary><p>「まだタスクが〇個残ってます！」<br>「まだ〇個残ってるけどいいの？」<br>「通知です。はい、残り〇個の件です。」<br>日替わりで12種類から選ぶよ。通知は1日1回だけ。</p></details></form></section>`;}
  paint(message){this.message=message;const label=document.querySelector('[data-reminder-status]');if(label)label.textContent=message;}
  async pause(){await updateLocal('preferences','notification-active',p=>({...p,enabled:false}));try{const reg=await navigator.serviceWorker?.getRegistration();for(const n of await reg?.getNotifications()||[])n.close();}catch{ /* permission may already have been revoked */ }}
  async revokePending(){if(!reminderServiceUrl||!navigator.onLine)return;const queued=await readLocal('preferences','notification-revocations')||[];for(const q of queued){try{const response=await fetch(reminderServiceUrl+'/revoke',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(q),signal:AbortSignal.timeout(8000)});if(response.ok)await updateLocal('preferences','notification-revocations',a=>(a||[]).filter(x=>x.id!==q.id));}catch{break;}}}
  async stop(pref=this.pref){const seq=this.seq;await this.pause();if(pref.id&&pref.secret)await updateLocal('preferences','notification-revocations',a=>[...(a||[]).filter(x=>x.id!==pref.id),{id:pref.id,secret:pref.secret}]);try{const reg=await navigator.serviceWorker?.getRegistration(),sub=await reg?.pushManager?.getSubscription();if(seq===this.seq&&pref.id&&sub&&await digest(sub.endpoint)===pref.id)await sub.unsubscribe();}catch{ /* Local guard still suppresses notifications while offline. */ }this.revokePending().catch(()=>{});}
  async attach(){const seq=++this.seq,scope=this.engine.scope;this.loading=true;this.uid=null;this.anySubscribed=false;this.snapshotKey='';clearTimeout(this.timer);try{
    const active=await readLocal('preferences','notification-active');if(seq!==this.seq)return;await this.pause();if(seq!==this.seq)return;
    const uid=scope.mode==='account'&&this.engine.accepted?scope.uid:null;
    if(active?.uid&&active.uid!==uid&&scope.mode!=='locked'){const old=await readLocal('preferences',key(active.uid));if(seq!==this.seq)return;await this.stop(old||{});if(old)await updateLocal('preferences',key(active.uid),p=>({...p,enabled:false}));}
    if(seq!==this.seq)return;const pref=uid?await readLocal('preferences',key(uid))||{enabled:false,time:DEFAULT_REMINDER_TIME}:{enabled:false,time:DEFAULT_REMINDER_TIME};if(seq!==this.seq)return;this.uid=uid;this.pref=pref;
    if(pref.enabled&&this.supported()&&Notification.permission!=='granted'){this.pref={...pref,enabled:false};await this.stop(pref);await updateLocal('preferences',key(uid),()=>this.pref);if(seq!==this.seq)return;}
    await updateLocal('preferences','notification-active',()=>({uid,enabled:!!uid&&!!this.pref.enabled&&!!reminderServiceUrl}));
    if(seq!==this.seq)return;this.paint(this.pref.enabled?'通知はオンだよ':'通知はオフだよ');this.loading=false;this.refresh();this.checkRemote().catch(()=>{});this.schedule();
  }catch{if(seq===this.seq){this.loading=false;this.paint('通知設定を開けなかったよ');this.refresh();}}}
  async request(path,data){const token=this.engine.token(),user=this.engine.user;if(!user||token.uid!==this.uid)throw Error('ログインを確認してね');const idToken=await user.getIdToken();this.engine.assert(token);const response=await fetch(reminderServiceUrl+path,{method:'POST',headers:{'Authorization':`Bearer ${idToken}`,'Content-Type':'application/json'},body:JSON.stringify(data),signal:AbortSignal.timeout(12000)});this.engine.assert(token);const value=await response.json();if(!response.ok)throw Error(value.error||'通知設定に接続できなかったよ');return value;}
  async save(form){if(this.busy||!this.uid)return;const uid=this.uid,seq=this.seq,time=form.elements.time.value,enabled=form.elements.enabled.checked;if(!validReminderTime(time)){this.paint('通知時刻を確認してね');return;}
    this.busy=true;form.querySelector('[type=submit]').disabled=true;
    try{
      if(enabled){
        if(!reminderServiceUrl)throw Error('通知の送信機能は準備中だよ');if(!this.supported())throw Error('ホーム画面に追加したアプリから設定してね');
        // Permission must be requested directly from this button gesture.
        const permission=await Notification.requestPermission();if(permission!=='granted')throw Error('通知が許可されていないよ。端末の設定で許可してね');if(seq!==this.seq)return;
        const reg=await navigator.serviceWorker.ready,config=await fetch(reminderServiceUrl+'/config',{signal:AbortSignal.timeout(8000)}).then(async r=>{if(!r.ok)throw Error('通知の送信機能を準備中だよ');return r.json();});if(seq!==this.seq)return;
        await this.revokePending().catch(()=>{});const bytes=Uint8Array.from(atob(config.publicKey.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
        const sub=await reg.pushManager.getSubscription()||await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:bytes});if(seq!==this.seq)return;
        const secret=this.pref.secret||hex(crypto.getRandomValues(new Uint8Array(32))),timezone=Intl.DateTimeFormat().resolvedOptions().timeZone;
        const pendingRevoke={id:await digest(sub.endpoint),secret};await updateLocal('preferences','notification-revocations',a=>[...(a||[]).filter(x=>x.id!==pendingRevoke.id),pendingRevoke]);if(seq!==this.seq)return;
        const {id}=await this.request('/subscribe',{subscription:sub.toJSON(),time,timezone,secret});if(seq!==this.seq)return;
        this.pref={enabled:true,time,timezone,secret,id};this.anySubscribed=true;
      }else{await this.stop();if(seq!==this.seq)return;this.pref={...this.pref,enabled:false,time};}
      const savedPref={...this.pref};await updateLocal('preferences',key(uid),()=>savedPref);if(seq!==this.seq)return;
      if(savedPref.enabled)await updateLocal('preferences','notification-revocations',a=>(a||[]).filter(x=>x.id!==savedPref.id));if(seq!==this.seq)return;
      await updateLocal('preferences','notification-active',()=>({uid,enabled:this.pref.enabled}));this.snapshotKey='';this.paint(this.pref.enabled?'通知はオンだよ。残り件数を確認中…':'通知はオフだよ');this.refresh();await this.snapshot();
    }catch(e){if(seq===this.seq)this.paint(e.message||'通知設定を保存できなかったよ');}finally{this.busy=false;if(form.isConnected)form.querySelector('[type=submit]').disabled=false;}
  }
  async checkRemote(){if(!reminderServiceUrl||!this.uid||!navigator.onLine||document.visibilityState==='hidden')return;const seq=this.seq;const status=await this.request('/status',{});if(seq!==this.seq)return;this.anySubscribed=status.subscribed;this.schedule();}
  schedule(){clearTimeout(this.timer);if((this.pref.enabled||this.anySubscribed)&&this.uid&&reminderServiceUrl)this.timer=setTimeout(()=>this.snapshot().catch(e=>this.paint(e.message)),2000);}
  async snapshot(){if((!this.pref.enabled&&!this.anySubscribed)||!this.uid||!reminderServiceUrl||!navigator.onLine)return;
    const t=this.engine.token(),meta=this.engine.cloudMeta;if(t.uid!==this.uid||!this.engine.serverReady||this.engine.sending||this.engine.pendingCount||!meta)return;
    const v=await readVault(t.uid,t.generation);this.engine.assert(t);if(!v||v.outbox.length||Object.values(v.cells).reduce((max,c)=>Math.max(max,c.rev||0),0)!==meta.rev)return;
    const state=await this.engine.load(t),counts=reminderCounts(state),stamp=JSON.stringify([meta.generation,meta.rev,counts]);if(this.snapshotKey===stamp)return;
    await this.request('/snapshot',{generation:meta.generation,rev:meta.rev,counts});this.engine.assert(t);this.snapshotKey=stamp;if(this.pref.enabled)this.paint('通知はオンだよ。残り件数を更新したよ');
  }
  async test(){if(this.busy||!this.pref.enabled)return;this.busy=true;try{await this.snapshot();await this.request('/test',{id:this.pref.id});this.paint('テスト通知を送ったよ。端末の通知を確認してね');}catch(e){this.paint(e.message);}finally{this.busy=false;}}
}
