import {mkdir,copyFile,rm,readdir,readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
await mkdir('dist',{recursive:true});
for(const name of await readdir('dist'))await rm('dist/'+name,{recursive:true,force:true});
const files=['index.html','app.js','core.js','storage.js','local-data.js','local-ui.js','styles.css','calendar.js','celebration.js','help.js','help.html','manifest.webmanifest','icon.svg','icon-192.png','icon-512.png','.nojekyll','_headers','sync/model.js'];
await mkdir('dist/sync',{recursive:true});
const hash=createHash('sha256');
for(const name of files){const bytes=await readFile(name);hash.update(name).update(bytes);await copyFile(name,'dist/'+name);}
const sw=(await readFile('sw.js','utf8')).replace(/const CACHE='[^']+';/,`const CACHE='hitotsuzutsu-independent-local-${hash.digest('hex').slice(0,16)}';`);
await writeFile('sw.js',sw);await writeFile('dist/sw.js',sw);
console.log('Built local-only static PWA in dist/; no Firebase SDK/config/auth/network sync.');
