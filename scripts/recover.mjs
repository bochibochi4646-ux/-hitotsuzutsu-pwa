// Runs offline. Never uploads or applies recovery data directly to Firestore.
import {readFile,writeFile} from 'node:fs/promises';
import {materialize,overlay,flatten} from '../sync/model.js';
import {backup} from '../core.js';
const [input,...args]=process.argv.slice(2),option=k=>args[args.indexOf(k)+1];
if(!input||!args.includes('--uid')||!args.includes('--generation'))throw new Error('Usage: node scripts/recover.mjs recovery.json --uid UID --generation GENERATION [--undo OPERATION | --redo OPERATION] [--output recovered.json]');
const data=JSON.parse(await readFile(input,'utf8')),uid=option('--uid'),gen=option('--generation');
if(data.format!=='hitotsuzutsu-recovery-v2'||data.uid!==uid)throw new Error('復旧ファイルのUIDが一致しないよ');
let vault=[data.local,...(data.archivedLocal||[])].find(v=>v?.uid===uid&&v.generation===gen);
if(!vault){const transfer=data.preference?.transfers?.[gen];if(transfer?.state)vault={uid,generation:gen,cells:Object.fromEntries(Object.entries(flatten(transfer.state)).map(([k,value])=>[k,{value,removed:false,rev:0,opId:gen}])),outbox:[]};}
if(!vault)throw new Error('この世代の端末キャッシュ・移行チェックポイントがファイルにないよ');
const cells=overlay(vault);
for(const kind of ['--undo','--redo'])if(args.includes(kind)){
  if(gen!==data.generation)throw new Error('クラウドの操作履歴は書き出し時の現行世代に限られるよ');
  const op=(data.history||[]).find(x=>x.id===option(kind));if(!op)throw new Error('指定した操作がないよ。書き出しは最新2000操作までだよ');
  for(const [key,cell] of Object.entries(kind==='--undo'?op.before:op.after)){if(cell===null)delete cells[key];else cells[key]=cell;}
}
const state=materialize(cells),out=option('--output')||'recovered-weekly-todo.json';await writeFile(out,JSON.stringify(backup(state),null,2));console.log(`復旧用の管理ファイルを作成: ${out}。内容を確認し、アプリの管理ファイル読み込みから復元してね。`);
