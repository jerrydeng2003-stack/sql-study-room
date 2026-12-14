const CACHE='sql-room-web-v2.3.0-offline-guides';
const ASSETS=['./','./index.html','./style.css','./app.js','./content.json','./fixtures.json','./worker.js','./engine-core.js','./trace-core.js','./visualization.js','./step-core.js','./workbench.js','./learning-help.js','./vendor/sql-wasm.js','./vendor/sql-wasm.wasm','./icon.svg','./manifest.webmanifest'];
self.addEventListener('install',event=>event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(ASSETS)).then(()=>self.skipWaiting())));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  const previous=(await caches.keys()).filter(k=>k.startsWith('sql-room-web-')&&k!==CACHE);
  await Promise.all(previous.map(k=>caches.delete(k)));
  await self.clients.claim();
  // Existing pages save their drafts on pagehide before loading the new assets.
  if(previous.length)for(const client of await self.clients.matchAll({type:'window'})){
    // Do not await navigation during activation: its fetch waits for activation.
    if(new URL(client.url).origin===self.location.origin)client.navigate(client.url).catch(()=>{});
  }
})()));
self.addEventListener('fetch',event=>{
  if(event.request.method!=='GET'||new URL(event.request.url).origin!==self.location.origin)return;
  event.respondWith(caches.match(event.request).then(cached=>cached||fetch(event.request)));
});
