// Fetches OpenStreetMap data for the courses in courses/wanted.json and saves it in
// courses/ so the app can load them without waiting on the public map servers.
// Run by .github/workflows/fetch-courses.yml (Node 20+, no dependencies).
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
const OVERPASS=['https://overpass-api.de/api/interpreter','https://overpass.private.coffee/api/interpreter','https://ovp.dresel.systems/api/interpreter','https://overpass.kumi.systems/api/interpreter'];
const UA={'User-Agent':'carry-golf-app course fetcher (github.com/JayCow09/carry)'};
async function overpass(q){
  let err;
  for(let round=0;round<3;round++)for(const url of OVERPASS){
    try{
      const r=await fetch(url,{method:'POST',headers:{...UA,'Content-Type':'application/x-www-form-urlencoded'},body:'data='+encodeURIComponent(q),signal:AbortSignal.timeout(90000)});
      if(!r.ok)throw new Error(url+' '+r.status);
      const j=await r.json();if(!Array.isArray(j.elements)||/error|timed out/i.test(j.remark||''))throw new Error(url+' '+(j.remark||'bad reply'));
      console.log('ok from',url);return j;
    }catch(e){err=e;console.log('failed:',e.message)}
    await new Promise(z=>setTimeout(z,5000*(round+1)));
  }
  throw err;
}
const RAD=Math.PI/180;
const hav=(a,b)=>{const dLa=(b[0]-a[0])*RAD,dLo=(b[1]-a[1])*RAD,s=Math.sin(dLa/2)**2+Math.cos(a[0]*RAD)*Math.cos(b[0]*RAD)*Math.sin(dLo/2)**2;return 2*6371000*Math.asin(Math.sqrt(s))};
const wanted=JSON.parse(readFileSync('courses/wanted.json','utf8'));
const index=existsSync('courses/index.json')?JSON.parse(readFileSync('courses/index.json','utf8')):[];
for(const w of wanted){
  const re=w.name.replace(/[\\"^$.*+?()[\]{}|]/g,'.');
  const found=await overpass(`[out:json][timeout:60];nwr["leisure"="golf_course"]["name"~"${re}",i](around:20000,${w.near[0]},${w.near[1]});out tags bb;`);
  if(!found.elements.length){console.log('NOT FOUND:',w.name);continue}
  const e=found.elements.map(e=>{const b=e.bounds;const pos=b?[(b.minlat+b.maxlat)/2,(b.minlon+b.maxlon)/2]:[e.lat,e.lon];return{e,pos,d:hav(w.near,pos)}}).sort((a,b)=>a.d-b.d)[0];
  const id=e.e.type[0]+e.e.id,b=e.e.bounds,name=e.e.tags?.name||w.name;
  const pad=.003,bb=b?[b.minlat-pad,b.minlon-pad,b.maxlat+pad,b.maxlon+pad]:[e.pos[0]-.015,e.pos[1]-.02,e.pos[0]+.015,e.pos[1]+.02];
  const box=bb.map(v=>v.toFixed(6)).join(',');
  const self=e.e.type==='way'?`way(${e.e.id});out geom;`:e.e.type==='relation'?`rel(${e.e.id});out geom;`:'';
  const data=await overpass(`[out:json][timeout:90];${self}(way["golf"](${box});way["natural"="water"](${box});rel["natural"="water"](${box}););out geom(${box});`);
  const holes=data.elements.filter(x=>x.tags?.golf==='hole').length;
  console.log(`${name} (${id}): ${data.elements.length} features, ${holes} hole lines`);
  writeFileSync(`courses/${id}.json`,JSON.stringify({id,name,pos:e.pos.map(v=>+v.toFixed(6)),bb:b?[b.minlat,b.minlon,b.maxlat,b.maxlon]:null,fetched:new Date().toISOString(),elements:data.elements}));
  const entry={id,name,pos:e.pos.map(v=>+v.toFixed(6)),bb:b?[b.minlat,b.minlon,b.maxlat,b.maxlon]:null,holes,fetched:new Date().toISOString().slice(0,10)};
  const i=index.findIndex(x=>x.id===id);if(i>=0)index[i]=entry;else index.push(entry);
}
writeFileSync('courses/index.json',JSON.stringify(index,null,1)+'\n');
