const SHELL='carry-shell-v1',RUN='carry-run-v1';
const FILES=['./','index.html','manifest.webmanifest','icon-192.png','icon-512.png','leaflet.js','leaflet.css'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(SHELL).then(c=>c.addAll(FILES)).then(()=>self.skipWaiting()))});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>![SHELL,RUN].includes(k)).map(k=>caches.delete(k)))).then(()=>self.clients.claim()))});
self.addEventListener('fetch',e=>{
  const u=new URL(e.request.url);
  if(e.request.method!=='GET')return;
  // app files: network first so updates land, cache when offline
  if(u.origin===location.origin){
    e.respondWith(fetch(e.request).then(r=>{const c=r.clone();caches.open(SHELL).then(x=>x.put(e.request,c));return r}).catch(()=>caches.match(e.request,{ignoreSearch:true})));
    return;
  }
  // map tiles, fonts, Leaflet: cache first
  if(/arcgisonline|cdnjs|fonts\.(googleapis|gstatic)/.test(u.host)){
    e.respondWith(caches.open(RUN).then(async c=>{const hit=await c.match(e.request);if(hit)return hit;const r=await fetch(e.request);if(r.ok||r.type==='opaque')c.put(e.request,r.clone());return r}));
  }
});
