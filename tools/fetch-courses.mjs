// Fetches OpenStreetMap data for the courses in courses/wanted.json and saves it in
// courses/ so the app can load them without waiting on the public map servers.
// Run by .github/workflows/fetch-courses.yml (Node 20+, no dependencies).
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
const OVERPASS=['https://overpass-api.de/api/interpreter','https://overpass.private.coffee/api/interpreter','https://overpass.kumi.systems/api/interpreter'];
const UA={'User-Agent':'carry-golf-app course fetcher (github.com/JayCow09/carry)'};
async function overpass(q){
  let err;
  for(let round=0;round<2;round++)for(const url of OVERPASS){
    try{
      const r=await fetch(url,{method:'POST',headers:{...UA,'Content-Type':'application/x-www-form-urlencoded'},body:'data='+encodeURIComponent(q),signal:AbortSignal.timeout(60000)});
      if(!r.ok)throw new Error(url+' '+r.status);
      const j=await r.json();if(!Array.isArray(j.elements)||/error|timed out/i.test(j.remark||''))throw new Error(url+' '+(j.remark||'bad reply'));
      console.log('ok from',url);return j;
    }catch(e){err=e;console.log('failed:',e.message)}
    await new Promise(z=>setTimeout(z,5000*(round+1)));
  }
  throw err;
}
// Backups that don't use Overpass: Nominatim to find the course, OSM's main API for its map.
async function getJSON(url){const r=await fetch(url,{headers:UA,signal:AbortSignal.timeout(60000)});if(!r.ok){const e=new Error(url+' '+r.status);e.status=r.status;throw e}return r.json()}
async function nominatim(w){
  const j=await getJSON(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=10&q=${encodeURIComponent(w.query||w.name)}`);
  let golf=j.filter(e=>e.type==='golf_course'&&e.osm_type!=='node');
  if(!golf.length&&w.near){ // no match by name: any golf course in a small box around the spot
    const [la,lo]=w.near,vb=[lo-.03,la+.03,lo+.03,la-.03].join(',');
    const k=await getJSON(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=20&q=golf&viewbox=${vb}&bounded=1`);
    golf=k.filter(e=>e.type==='golf_course'&&e.osm_type!=='node');console.log('nearby golf:',golf.map(e=>e.name).join(' | '))}
  return golf.map(e=>{const b=e.boundingbox.map(Number);return{type:e.osm_type,id:e.osm_id,tags:{name:e.name},bounds:{minlat:b[0],maxlat:b[1],minlon:b[2],maxlon:b[3]}}});
}
async function osmMap(bb,depth=0){
  try{return(await getJSON(`https://api.openstreetmap.org/api/0.6/map.json?bbox=${[bb[1],bb[0],bb[3],bb[2]].map(v=>v.toFixed(6)).join(',')}`)).elements}
  catch(e){if(e.status!==400||depth>2)throw e;const a=(bb[0]+bb[2])/2,o=(bb[1]+bb[3])/2;const out=[];for(const q of [[bb[0],bb[1],a,o],[bb[0],o,a,bb[3]],[a,bb[1],bb[2],o],[a,o,bb[2],bb[3]]])out.push(...await osmMap(q,depth+1));return out}
}
function osmToOverpass(els){
  const nodes=new Map(),ways=new Map(),seen=new Set(),out=[];
  els.forEach(e=>{if(e.type==='node')nodes.set(e.id,e);else if(e.type==='way')ways.set(e.id,e)});
  const geom=w=>w.nodes.map(id=>nodes.get(id)).filter(Boolean).map(n=>({lat:n.lat,lon:n.lon}));
  const want=t=>t&&(t.golf||t.natural==='water'||t.leisure==='golf_course'||t.natural==='wood'||t.natural==='tree'||t.natural==='tree_row'||t.landuse==='forest');
  els.forEach(e=>{const k=e.type+e.id;if(seen.has(k)||!want(e.tags))return;seen.add(k);
    if(e.type==='node'){if(e.tags.natural==='tree')out.push({type:'node',id:e.id,tags:e.tags,lat:e.lat,lon:e.lon})}
    else if(e.type==='way'){const g=geom(e);if(g.length>1)out.push({type:'way',id:e.id,tags:e.tags,geometry:g})}
    else if(e.type==='relation')out.push({type:'relation',id:e.id,tags:e.tags,members:(e.members||[]).filter(m=>m.type==='way'&&ways.has(m.ref)).map(m=>({type:'way',ref:m.ref,role:m.role,geometry:geom(ways.get(m.ref))}))})});
  return out;
}
const RAD=Math.PI/180;
const hav=(a,b)=>{const dLa=(b[0]-a[0])*RAD,dLo=(b[1]-a[1])*RAD,s=Math.sin(dLa/2)**2+Math.cos(a[0]*RAD)*Math.cos(b[0]*RAD)*Math.sin(dLo/2)**2;return 2*6371000*Math.asin(Math.sqrt(s))};
const wanted=JSON.parse(readFileSync('courses/wanted.json','utf8'));
const index=existsSync('courses/index.json')?JSON.parse(readFileSync('courses/index.json','utf8')):[];
for(const w of wanted){
  const re=w.name.replace(/[\\"^$.*+?()[\]{}|]/g,'.');
  let found;
  try{found=await overpass(`[out:json][timeout:60];nwr["leisure"="golf_course"]["name"~"${re}",i](around:20000,${w.near[0]},${w.near[1]});out tags bb;`)}
  catch(e){console.log('Overpass search failed, using Nominatim');found={elements:await nominatim(w)}}
  if(!found.elements.length){console.log('NOT FOUND:',w.name);continue}
  const e=found.elements.map(e=>{const b=e.bounds;const pos=b?[(b.minlat+b.maxlat)/2,(b.minlon+b.maxlon)/2]:[e.lat,e.lon];return{e,pos,d:hav(w.near,pos)}}).sort((a,b)=>a.d-b.d)[0];
  const id=e.e.type[0]+e.e.id,b=e.e.bounds,name=e.e.tags?.name||w.name;
  const pad=.003,bb=b?[b.minlat-pad,b.minlon-pad,b.maxlat+pad,b.maxlon+pad]:[e.pos[0]-.015,e.pos[1]-.02,e.pos[0]+.015,e.pos[1]+.02];
  const box=bb.map(v=>v.toFixed(6)).join(',');
  const self=e.e.type==='way'?`way(${e.e.id});out geom;`:e.e.type==='relation'?`rel(${e.e.id});out geom;`:'';
  let data;
  try{data=await overpass(`[out:json][timeout:90];${self}(way["golf"](${box});way["natural"="water"](${box});rel["natural"="water"](${box});way["natural"~"^(wood|tree_row)$"](${box});rel["natural"="wood"](${box});way["landuse"="forest"](${box});node["natural"="tree"](${box}););out geom(${box});`)}
  catch(err){console.log('Overpass map failed, using the OSM API');data={elements:osmToOverpass(await osmMap(bb))}}
  const holes=data.elements.filter(x=>x.tags?.golf==='hole').length;
  console.log(`${name} (${id}): ${data.elements.length} features, ${holes} hole lines`);
  const prev=index.find(x=>x.id===id);
  if(prev&&prev.holes>holes){console.log(`Keeping the saved copy (${prev.holes} holes): this reply has fewer, likely a bad server answer`);continue}
  writeFileSync(`courses/${id}.json`,JSON.stringify({id,name,pos:e.pos.map(v=>+v.toFixed(6)),bb:b?[b.minlat,b.minlon,b.maxlat,b.maxlon]:null,fetched:new Date().toISOString(),elements:data.elements}));
  const entry={id,name,pos:e.pos.map(v=>+v.toFixed(6)),bb:b?[b.minlat,b.minlon,b.maxlat,b.maxlon]:null,holes,fetched:new Date().toISOString().slice(0,10)};
  const i=index.findIndex(x=>x.id===id);if(i>=0)index[i]=entry;else index.push(entry);
}
writeFileSync('courses/index.json',JSON.stringify(index,null,1)+'\n');
