const SHELL='carry-shell-v10',RUN='carry-run-v1';
const FILES=['./','index.html','manifest.webmanifest','icon-192.png','icon-512.png','leaflet.js','leaflet.css','courses/index.json'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(SHELL).then(c=>c.addAll(FILES.map(f=>new Request(f,{cache:'reload'})))).then(()=>self.skipWaiting()))});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>![SHELL,RUN].includes(k)).map(k=>caches.delete(k)))).then(()=>self.clients.claim()))});
self.addEventListener('fetch',e=>{
  const u=new URL(e.request.url);
  if(e.request.method!=='GET')return;
  // app files: network first so updates land, cache when offline
  if(u.origin===location.origin){
    // network first, but on weak course signal fall back to the cached copy after 3 s
    // cache:'no-cache' skips the browser's 10-minute HTTP cache (cheap ETag check), so a new build shows up on the next open
    const net=fetch(e.request,{cache:'no-cache'}).then(r=>{if(r.ok){const c=r.clone();caches.open(SHELL).then(x=>x.put(e.request,c))}return r});
    const cached=()=>caches.match(e.request,{ignoreSearch:true});
    e.respondWith(new Promise(res=>{
      let done=false;const ok=v=>{if(!done&&v){done=true;res(v)}};
      const t=setTimeout(()=>cached().then(ok),3000);
      net.then(r=>{clearTimeout(t);ok(r)}).catch(()=>{clearTimeout(t);cached().then(hit=>hit?ok(hit):ok(Response.error()))});
    }));
    return;
  }
  // map tiles, fonts, Leaflet: cache first
  if(/arcgisonline|cdnjs|fonts\.(googleapis|gstatic)/.test(u.host)){
    e.respondWith(caches.open(RUN).then(async c=>{const hit=await c.match(e.request);if(hit)return hit;const r=await fetch(e.request);if(r.ok||r.type==='opaque')c.put(e.request,r.clone());return r}));
  }
});
