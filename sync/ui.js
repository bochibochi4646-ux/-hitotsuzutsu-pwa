import {backup,freshState,today} from '../core.js';
import {mergeStates} from './model.js';
import {readLocal,updateLocal} from './local.js';
import {loadLegacy} from '../storage.js';
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function accountPanel(engine){
  const logged=engine.scope.mode==='account';
  return `<section class="panel account-panel"><h2>アカウントと同期</h2><p class="setting-desc">${logged?esc(engine.user?.email):'同じアカウントの端末間で自動同期できるよ。'}</p><p class="setting-hint" role="status" data-sync-status>${esc(engine.status())}${engine.error?'：'+esc(engine.error):''}</p><div class="account-actions">${logged?'<button class="btn" data-act="sync-logout">ログアウト</button><button class="btn" data-act="sync-retry">再同期</button><button class="btn" data-act="sync-recovery">復旧用ファイルを書き出す</button>':'<button class="btn primary" data-act="sync-login">ログイン・新規登録</button>'}</div><p class="setting-hint">送信待ちはアカウントごとに端末へ保存するよ。アプリを閉じている間の同期は保証できないよ。</p></section>`;
}
export function migrationPanel(engine){return `<main class="sync-gate"><h1>最初のデータを選ぼう</h1><p>ログインだけでは、この端末の元データは送信されないよ。</p><p>クラウドを使う：元の端末データはそのまま残るよ。<br>端末データを取り込む：クラウドが空のときだけ選べるよ。<br>統合：クラウドの設定を使い、端末のタスクを別IDで追加するよ。同じタスクが両方にあると重複するよ。</p><div class="account-actions"><button class="btn primary" data-act="sync-cloud">${engine.scope.generation?'クラウドを使う':'空のクラウドで始める'}</button><button class="btn" data-act="sync-migration">端末データの取り込み・統合</button></div>${accountPanel(engine)}</main>`;}
export function signedOutPanel(engine){return `<main class="sync-gate"><h1>ログアウトしたよ</h1><p>アカウントのデータと送信待ちは、端末内の専用領域に保管しているよ。</p>${accountPanel(engine)}<button class="btn quiet" data-act="sync-local">元の端末専用アプリを開く</button></main>`;}

export function setupAccountUI(engine,{openModal,closeModal,download,notify,showError,refresh,waitPending}){
  let source=null,sourceToken=null,downloaded=false;
  function authForm(){openModal('ログイン・新規登録',`<form id="sync-auth-form"><div class="field"><label for="sync-email">メールアドレス</label><input id="sync-email" name="email" type="email" autocomplete="username" required></div><div class="field"><label for="sync-password">パスワード（6文字以上）</label><input id="sync-password" name="password" type="password" autocomplete="current-password" minlength="6"></div><p class="setting-hint">パスワードはFirebase Authenticationだけで扱うよ。</p><div id="sync-auth-error" class="form-error" role="alert"></div><div class="account-actions"><button class="btn primary" type="submit" name="action" value="login">ログイン</button><button class="btn" type="submit" name="action" value="register">新規登録</button><button class="btn quiet" type="submit" name="action" value="reset">再設定メール</button></div></form>`);}
  document.addEventListener('submit',async e=>{
    if(e.target.id!=='sync-auth-form')return;e.preventDefault();const token=engine.token(),form=e.target,action=e.submitter?.value||'login',error=form.querySelector('#sync-auth-error'),email=form.elements.email.value.trim(),password=form.elements.password.value;
    if(action!=='reset'&&password.length<6){error.textContent='パスワードを6文字以上で入力してね。';return;}
    const buttons=[...form.querySelectorAll('button')];buttons.forEach(b=>b.disabled=true);
    try{await waitPending();engine.assert(token);await engine.authAction(action,email,password);if(action==='reset'){notify('登録されている場合は再設定メールが届くよ');}else closeModal();}
    catch(err){if(error.isConnected)error.textContent=authError(err);}
    finally{form.elements.password.value='';buttons.forEach(b=>b.disabled=false);}
  });
  document.addEventListener('click',async e=>{
    const button=e.target.closest('[data-act^="sync-"]');if(!button||button.disabled)return;const action=button.dataset.act,t=engine.token();button.disabled=true;
    try{
      if(action==='sync-login'){authForm();return;}
      if(action==='sync-local'){engine.invalidate();engine.scope={mode:'legacy',uid:null,generation:null};engine.message='未ログイン・端末保存';engine.emit('scope');return;}
      if(action==='sync-logout'){
        await waitPending();engine.assert(t);
        // Close and clear fields before the SDK changes user, including other tabs.
        closeModal();await engine.authAction('logout');return;
      }
      if(action==='sync-retry'){await engine.flush();return;}
      if(action==='sync-cloud'){if(engine.cloudMeta===undefined)throw new Error('オンラインでクラウドの確認が終わるまで待ってね');await engine.acceptCloud();return;}
      if(action==='sync-recovery'){const data=await engine.recovery();engine.assert(t);download(JSON.stringify(data,null,2),`hitotsuzutsu-recovery-${today()}.json`,'application/json');notify('復旧用ファイルを書き出したよ');return;}
      if(action==='sync-migration'){
        if(engine.cloudMeta===undefined)throw new Error('オンラインでクラウドを確認してから選んでね');
        const owner=await readLocal('preferences','legacy-owner');engine.assert(t);if(owner&&owner.uid!==t.uid)throw new Error('この端末の元データは別アカウントの移行元として登録済みだよ。そのアカウントでログインしてね。');
        source=await loadLegacy()||freshState();engine.assert(t);sourceToken=t;downloaded=false;
        openModal('端末データを保護して取り込む',`<p>元のIndexedDBは変更せず残すよ。科目 ${source.subjects.length}件・繰り返し ${source.templates.length}件・追加 ${source.extras.length}件。</p><p>クラウドにデータがある場合は統合になるよ。同じタスクが増える可能性があるよ。移行中に別端末が変更した場合は切り替えを中止するよ。</p><button class="btn" data-act="sync-backup-source">① 元形式のJSONを書き出す</button><label class="sync-check"><input type="checkbox" id="sync-backup-saved">② ファイルアプリ等でバックアップの保存を確認した</label><label class="sync-check"><input type="checkbox" id="sync-source-owner">これは今ログインしている自分の端末データ</label><button class="btn primary" data-act="sync-import-source">③ ${t.generation?'クラウドへ統合する':'端末データでクラウドを始める'}</button>`);return;
      }
      if(action==='sync-backup-source'){engine.assert(sourceToken);download(JSON.stringify(backup(source),null,2),`weekly-todo-before-migration-${today()}.json`,'application/json');downloaded=true;return;}
      if(action==='sync-import-source'){
        engine.assert(sourceToken);if(!downloaded||!document.querySelector('#sync-backup-saved')?.checked||!document.querySelector('#sync-source-owner')?.checked)throw new Error('先にJSONを書き出して、保存とデータの持ち主を確認してね');
        const expected=engine.cloudMeta;await updateLocal('preferences','legacy-owner',owner=>{if(owner&&owner.uid!==t.uid)throw new Error('別アカウントの移行元だよ');return {uid:t.uid};});engine.assert(t);
        const cloud=t.generation?await engine.load(t):null;engine.assert(t);source.settings.onboarded=true;
        await engine.stage(cloud?mergeStates(cloud,source):source,expected);source=null;closeModal();refresh();return;
      }
    }catch(err){showError(err.message||'処理に失敗したよ');}finally{if(button.isConnected)button.disabled=false;}
  });
  engine.addEventListener('scope',()=>{source=null;sourceToken=null;downloaded=false;});
}
function authError(err){const code=err.code;return ({'auth/invalid-credential':'メールアドレスかパスワードを確認してね。','auth/email-already-in-use':'このメールは登録済みだよ。ログインか再設定を試してね。','auth/invalid-email':'メールアドレスの形式を確認してね。','auth/weak-password':'別の強いパスワードを設定してね。','auth/network-request-failed':'通信できなかったよ。ネットワークを確認してね。','auth/too-many-requests':'試行回数が多いので少し待ってね。'})[code]||err.message||'認証に失敗したよ';}
