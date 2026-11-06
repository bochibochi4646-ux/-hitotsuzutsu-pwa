importScripts('./reminder-sw.js');
const CACHE='hitotsuzutsu-independent-8e57c4b04d24cbd3';
const FILES=['./','./index.html','./styles.css','./app.js','./core.js','./storage.js','./legacy-storage.js','./firebase-config.js','./sync/model.js','./sync/local.js','./sync/engine.js','./sync/ui.js','./vendor/firebase.js','./calendar.js','./reminders.js','./reminders-client.js','./reminder-config.js','./reminder-sw.js','./celebration.js','./help.js','./help.html','./manifest.webmanifest','./icon.svg','./icon-192.png','./icon-512.png'];
self.addEventListener('install',event=>event.waitUntil((async()=>{const cache=await caches.open(CACHE);await cache.addAll(FILES);await self.skipWaiting();})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{for(const key of await caches.keys())if(key.startsWith('hitotsuzutsu-independent-')&&key!==CACHE)await caches.delete(key);await self.clients.claim();})()));
self.addEventListener('fetch',event=>{if(event.request.method!=='GET')return;const url=new URL(event.request.url),scope=new URL(self.registration.scope);if(url.origin!==scope.origin||!url.pathname.startsWith(scope.pathname))return;
  const relative=url.pathname.slice(scope.pathname.length);
  if(event.request.mode==='navigate'){event.respondWith((async()=>{const cache=await caches.open(CACHE);return await cache.match(new URL(relative==='help.html'?'./help.html':'./index.html',self.registration.scope))||fetch(event.request);})());}
  else if(FILES.some(x=>x.slice(2)===relative)){event.respondWith((async()=>await caches.match(new Request(url.origin+url.pathname))||fetch(event.request))());}
});
