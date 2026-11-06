import {uid} from '../core.js';
import {SCHEMA,flatten,materialize,overlay,newVault,enqueue,resolveCell,checked} from './model.js';
import {openLocal,readLocal,updateLocal,readVault,updateVault,listVaults} from './local.js';

// SDK owns authentication persistence. Firestore uses memory cache only;
// our UID+generation outbox is the sole durable writer, including offline.
export class SyncEngine extends EventTarget{
  constructor(){super();this.epoch=0;this.scope={mode:'legacy',uid:null,generation:null};this.message='未ログイン・端末保存';this.stops=[];this.sending=false;this.error='';this.serverReady=false;}
  emit(type){this.dispatchEvent(new Event(type));}
  token(){return {...this.scope,epoch:this.epoch};}
  current(t){return t.epoch===this.epoch&&t.uid===this.scope.uid&&t.generation===this.scope.generation&&t.mode===this.scope.mode;}
  assert(t){if(!this.current(t))throw new Error('アカウントが切り替わったよ。もう一度操作してね。');}
  status(){if(this.error)return '同期エラー（変更は端末に保持）';if(this.scope.mode==='locked')return 'ログイン確認中';if(this.scope.mode==='signed-out')return '未ログイン';if(this.scope.mode==='legacy')return this.message;if(!this.scope.generation||!this.accepted)return '初回移行待ち';if(!globalThis.navigator?.onLine)return 'オフライン';if(this.sending||!this.serverReady)return '同期中';return this.pendingCount?'同期中':'同期済み';}
  invalidate(){this.epoch++;this.serverReady=false;this.serverMetaReady=false;this.serverCellsReady=false;this.error='';this.accepted=false;this.cloudMeta=undefined;this.pendingCount=0;this.sending=false;this.scope={mode:'locked',uid:null,generation:null};for(const stop of this.stops)stop();this.stops=[];this.emit('scope');}
  async start(config){
    await openLocal();
    if(!config){this.message='未ログイン・Firebase設定待ち';this.emit('status');return;}
    this.f=await import('../vendor/firebase.js');const f=this.f,app=f.initializeApp(config);
    this.auth=f.initializeAuth(app,{persistence:[f.indexedDBLocalPersistence,f.browserLocalPersistence]});
    this.db=f.initializeFirestore(app,{localCache:f.memoryLocalCache()});
    f.beforeAuthStateChanged(this.auth,async()=>{await this.beforeScopeChange?.();this.invalidate();});
    f.onAuthStateChanged(this.auth,user=>{this.activate(user).catch(e=>this.fail(e));},e=>this.fail(e));
    const resume=()=>{if(globalThis.document?.visibilityState==='hidden')return;this.flush();this.emit('status');};
    globalThis.addEventListener?.('online',resume);globalThis.addEventListener?.('offline',()=>this.emit('status'));globalThis.document?.addEventListener('visibilitychange',resume);
    this.retryTimer=setInterval(resume,30000);
  }
  fail(e){this.error=e?.code||e?.message||'同期に失敗したよ';this.emit('status');}
  async activate(user){
    this.invalidate();this.user=user;
    if(!user){this.scope={mode:this.hasLoggedIn?'signed-out':'legacy',uid:null,generation:null};this.message='未ログイン・端末保存';this.emit('scope');return;}
    this.hasLoggedIn=true;this.scope={mode:'account',uid:user.uid,generation:null};const token=this.token();
    const pref=await readLocal('preferences',user.uid);if(!this.current(token))return;
    this.accepted=!!pref?.accepted;
    const activationEpoch=this.epoch;if(pref?.generation){this.scope.generation=pref.generation;await this.openGeneration(pref.generation);}
    if(activationEpoch!==this.epoch)return;
    const epoch=this.epoch,f=this.f,ref=f.doc(this.db,'users',user.uid,'sync','meta');
    this.stops.push(f.onSnapshot(ref,{includeMetadataChanges:true},snap=>{
      if(epoch!==this.epoch)return;
      // Empty cache is not evidence of an empty server database.
      if(snap.metadata.fromCache)return;
      const meta=snap.exists()?snap.data():null;
      if(meta&&(meta.schema!==SCHEMA||typeof meta.generation!=='string')){this.fail(new Error('未対応のクラウド形式だよ'));return;}
      this.cloudMeta=meta;
      if((meta?.generation||null)!==this.scope.generation){this.changeGeneration(meta?.generation||null,epoch).catch(e=>this.fail(e));}
      else if(meta){this.serverMetaReady=true;this.serverReady=!!this.serverCellsReady;this.emit('status');this.flush();}
      else{this.emit('change');this.emit('status');}
    },e=>{if(epoch===this.epoch)this.fail(e);}));
    this.emit('scope');
  }
  async changeGeneration(generation,expectedEpoch){
    if(expectedEpoch!==this.epoch)return;
    // Notify first: forms and any callbacks holding prior state are invalid now.
    const uid=this.scope.uid;this.epoch++;const epoch=this.epoch;this.serverReady=false;this.serverMetaReady=false;this.scope.generation=generation;this.emit('scope');
    await updateLocal('preferences',uid,p=>({...p,generation}));if(epoch!==this.epoch)return;
    // Rebind meta as well, so callbacks all share the same epoch.
    const user=this.user;await this.activate(user);
    if(epoch>this.epoch)return;
  }
  async openGeneration(generation){
    const t=this.token(),uid=t.uid;
    await updateVault(uid,generation,v=>v||newVault(uid,generation));if(!this.current(t))return;
    this.pendingCount=(await readVault(uid,generation)).outbox.length;if(!this.current(t))return;
    const f=this.f,ref=f.collection(this.db,'users',uid,'generations',generation,'cells');
    this.stops.push(f.onSnapshot(ref,{includeMetadataChanges:true},async snap=>{
      if(!this.current(t)||snap.metadata.fromCache)return;
      try{const cells=Object.fromEntries(snap.docs.map(d=>[d.id,d.data()]));
        await updateVault(uid,generation,v=>{for(const [k,c] of Object.entries(cells))if(!v.cells[k]||c.rev>=v.cells[k].rev)v.cells[k]=c;return v;});
        if(!this.current(t))return;this.serverCellsReady=true;this.serverReady=!!this.serverMetaReady;this.emit('change');this.flush();
      }catch(e){if(this.current(t))this.fail(e);}
    },e=>{if(this.current(t))this.fail(e);}));
  }
  async load(t=this.token()){this.assert(t);if(!t.uid||!t.generation)return null;const v=await readVault(t.uid,t.generation);this.assert(t);return v?materialize(overlay(v)):null;}
  async mutate(fn,t=this.token()){
    this.assert(t);if(!this.accepted||!t.generation)throw new Error('先に初回データの選択をしてね。');
    let state;const v=await updateVault(t.uid,t.generation,v=>{this.assert(t);state=enqueue(v,fn);return v;});
    this.assert(t);this.pendingCount=v.outbox.length;this.emit('status');this.flush();return state;
  }
  async acceptCloud(){
    const t=this.token();if(!t.uid)throw new Error('ログインしてね');
    if(!t.generation){await this.stage(checkedEmpty(),null);return;}
    await updateLocal('preferences',t.uid,p=>({...p,accepted:true,generation:t.generation}));this.assert(t);this.accepted=true;this.emit('change');this.flush();
  }
  async stage(input,expected){
    const t=this.token();this.assert(t);if(!t.uid||!this.f||!globalThis.navigator?.onLine)throw new Error('移行・復元はオンラインで実行してね。');
    const state=checked(input),f=this.f,id=uid(),base=expected??null;
    // A recoverable local checkpoint exists before the first remote write.
    await updateLocal('preferences',t.uid,p=>({...p,transferId:id,transfers:{...p?.transfers,[id]:{id,base,state,phase:'staging'}}}));this.assert(t);
    const header=f.doc(this.db,'users',t.uid,'generations',id),cells=flatten(state),entries=Object.entries(cells);
    await f.writeBatch(this.db).set(header,{schema:SCHEMA,status:'staging',count:entries.length}).commit();
    for(let i=0;i<entries.length;i+=200){this.assert(t);const batch=f.writeBatch(this.db);for(const [k,value] of entries.slice(i,i+200))batch.set(f.doc(header,'cells',k),{value,removed:false,rev:0,opId:id});await batch.commit();}
    this.assert(t);const verified=await f.getDocsFromServer(f.collection(header,'cells'));if(verified.size!==entries.length)throw new Error('移行データの件数が一致しないよ。元データは保持しているよ。');
    const canonical=s=>JSON.stringify(Object.entries(flatten(s)).sort(([a],[b])=>a.localeCompare(b)));
    const roundtrip=materialize(Object.fromEntries(verified.docs.map(d=>[d.id,d.data()])));if(canonical(roundtrip)!==canonical(state))throw new Error('移行データの検証に失敗したよ');
    await f.writeBatch(this.db).update(header,{status:'ready'}).commit();this.assert(t);
    await updateVault(t.uid,id,v=>v||newVault(t.uid,id,Object.fromEntries(entries.map(([k,value])=>[k,{value,removed:false,rev:0,opId:id}]))));
    const meta=f.doc(this.db,'users',t.uid,'sync','meta');
    await f.runTransaction(this.db,async tx=>{this.assert(t);if(this.auth.currentUser?.uid!==t.uid)throw new Error('ログイン状態が変わったよ');const snap=await tx.get(meta),now=snap.exists()?snap.data():null;if((now?.generation||null)!==(base?.generation||null)||(now?.rev??0)!==(base?.rev??0))throw new Error('別端末で変更されたよ。クラウドを読み直して選択し直してね。退避データは残っているよ。');tx.set(meta,{schema:SCHEMA,generation:id,rev:0,lastOp:null});});
    await updateLocal('preferences',t.uid,p=>({...p,accepted:true,generation:id,transfers:{...p.transfers,[id]:{...p.transfers[id],phase:'activated'}}}));
    // Re-activation also archives any prior-generation outbox without replaying it.
    if(this.user?.uid===t.uid)await this.activate(this.user);
  }
  async flush(){
    if(this.sending||!this.accepted||!this.scope.generation||!this.serverMetaReady||!this.serverCellsReady||!globalThis.navigator?.onLine)return;
    const t=this.token();this.sendEpoch=t.epoch;this.sending=true;this.error='';this.serverReady=true;this.emit('status');
    try{
      while(this.current(t)&&this.auth.currentUser?.uid===t.uid){const vault=await readVault(t.uid,t.generation);this.assert(t);const op=vault.outbox[0];if(!op)break;
        const results=await this.send(t,op);this.assert(t);
        const v=await updateVault(t.uid,t.generation,v=>{for(const [k,c] of Object.entries(results))if(!v.cells[k]||c.rev>=v.cells[k].rev)v.cells[k]=c;v.outbox=v.outbox.filter(x=>x.id!==op.id);if(!(v.recovery||[]).some(x=>x.id===op.id))(v.recovery??=[]).push(op);return v;});
        this.pendingCount=v.outbox.length;this.emit('change');
      }
    }catch(e){if(this.current(t))this.fail(e);}
    finally{if(this.sendEpoch===t.epoch)this.sending=false;this.emit('status');if(!this.current(t))queueMicrotask(()=>this.flush());}
  }
  async send(t,op){
    const f=this.f,meta=f.doc(this.db,'users',t.uid,'sync','meta'),gen=f.doc(this.db,'users',t.uid,'generations',t.generation),marker=f.doc(gen,'operations',op.id);
    let observedRev=-1;
    for(let attempt=0;attempt<8;attempt++)try{return await f.runTransaction(this.db,async tx=>{
      this.assert(t);if(this.auth.currentUser?.uid!==t.uid)throw new Error('送信を中止したよ');
      const m=await tx.get(meta),done=await tx.get(marker);observedRev=m.exists()?m.data().rev:-1;if(!m.exists()||m.data().generation!==t.generation)throw new Error('別端末でデータが復元されたよ。前の送信待ちは退避しているよ。');
      const refs=op.changes.map(c=>f.doc(gen,'cells',c.key)),docs=await Promise.all(refs.map(r=>tx.get(r))),result={};
      if(done.exists()){docs.forEach((d,i)=>{if(d.exists())result[op.changes[i].key]=d.data();});return result;}
      const rev=m.data().rev+1,before={},base={};tx.update(meta,{rev,lastOp:op.id});
      op.changes.forEach((change,i)=>{const old=docs[i].exists()?docs[i].data():null,next=resolveCell(change.key,old,change,rev,op.id);result[change.key]=next;before[change.key]=old;base[change.key]={rev:change.baseRev,opId:change.baseOp,value:change.value,removed:change.removed};tx.set(refs[i],next);});tx.set(marker,{schema:SCHEMA,rev,at:f.serverTimestamp(),before,after:result,base});return result;
    });}catch(e){this.assert(t);if(e.code!=='permission-denied'||attempt===7)throw e;const latest=await f.getDocFromServer(meta);if(!latest.exists()||latest.data().generation!==t.generation||latest.data().rev<=observedRev)throw e;}
  }
  async authAction(action,email,password){if(!this.auth)throw new Error('Firebase接続設定の確認待ちだよ');if(action==='logout'){this.invalidate();await this.f.signOut(this.auth);return;}if(action==='reset'){await this.f.sendPasswordResetEmail(this.auth,email);return;}const fn=action==='register'?this.f.createUserWithEmailAndPassword:this.f.signInWithEmailAndPassword;await fn(this.auth,email,password);}
  async recovery(){const t=this.token();this.assert(t);const local=await readVault(t.uid,t.generation),archivedLocal=await listVaults(t.uid),preference=await readLocal('preferences',t.uid);let history=null;if(this.f&&globalThis.navigator?.onLine){const f=this.f,q=f.query(f.collection(this.db,'users',t.uid,'generations',t.generation,'operations'),f.orderBy('at','desc'),f.limit(2000));const snap=await f.getDocsFromServer(q);history=snap.docs.map(d=>({id:d.id,...d.data()}));}this.assert(t);return {format:'hitotsuzutsu-recovery-v2',uid:t.uid,generation:t.generation,local,archivedLocal,preference,history,historyLimit:2000};}
}
import {freshState} from '../core.js';
function checkedEmpty(){const s=freshState();s.settings.onboarded=true;return s;}
