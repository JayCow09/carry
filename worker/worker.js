/* Carry tee lookup: a small Cloudflare Worker between Carry and GolfCourseAPI.
   - Holds the GolfCourseAPI key as a secret (GCA_KEY), so it never ships in Carry's code.
   - Answers only two requests from Carry's own site:
       GET /search?q=<course name>   courses that match, with where they are
       GET /course/<id>              one course's tees: rating, slope, yards, par, holes
   - Keeps every answer in Workers KV (binding TEES), so a course looked up once costs
     nothing the next time, and stops asking GolfCourseAPI past DAILY_LIMIT requests a day
     (the free plan allows 35). */
const API='https://api.golfcourseapi.com/v1';
const ORIGINS=['https://jaycow09.github.io'];          // Carry's GitHub Pages site
const DAY=86400;

export default{
  async fetch(req,env){
    const origin=req.headers.get('Origin')||'';
    const cors={'Access-Control-Allow-Origin':ORIGINS.includes(origin)?origin:ORIGINS[0],'Vary':'Origin'};
    const out=(body,status=200,extra={})=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json','Cache-Control':status===200?'public, max-age=3600':'no-store',...cors,...extra}});
    if(req.method==='OPTIONS')return new Response(null,{status:204,headers:{...cors,'Access-Control-Allow-Methods':'GET','Access-Control-Max-Age':'86400'}});
    if(req.method!=='GET')return out({error:'GET only'},405);
    if(!ORIGINS.includes(origin))return out({error:'not allowed'},403);
    if(!env.GCA_KEY||!env.TEES)return out({error:'not set up'},503);
    const u=new URL(req.url);let key,path;
    if(u.pathname==='/search'){
      const q=(u.searchParams.get('q')||'').normalize('NFKC').replace(/\s+/g,' ').trim();
      if(q.length<3||q.length>60||!/^[\p{L}\p{N} &'’.,()\/-]+$/u.test(q))return out({error:'bad name'},400);
      key='s:'+q.toLowerCase();path='/search?search_query='+encodeURIComponent(q);
    }else{
      const m=/^\/course\/([0-9a-z-]{1,40})$/i.exec(u.pathname);
      if(!m)return out({error:'not found'},404);
      key='c3:'+m[1];path='/courses/'+encodeURIComponent(m[1]);   // c3: read the tees from inside "course" (earlier answers were cached empty)
    }
    const hit=await env.TEES.get(key,'json');
    if(hit){console.log(key.slice(0,40),'from cache');return out(hit)}
    // a daily budget, so a busy day can't run past the plan's limit
    const today=new Date().toISOString().slice(0,10),nk='n:'+today,used=+(await env.TEES.get(nk)||0),lim=+(env.DAILY_LIMIT||30);
    if(used>=lim)return out({error:'daily limit reached, try tomorrow'},429);
    await env.TEES.put(nk,String(used+1),{expirationTtl:2*DAY});
    const ask=auth=>fetch(API+path,{headers:{Authorization:auth+' '+env.GCA_KEY,Accept:'application/json'}});
    let r;try{r=await ask('Bearer');if(r.status===401||r.status===403)r=await ask('Key')}catch(e){return out({error:'lookup failed'},502)}   // some GolfCourseAPI examples use "Key"
    console.log(path.split('?')[0],r.status);   // shows in the Worker's logs: which call, and what GolfCourseAPI answered
    if(r.status===404)return out({error:'not found'},404);
    if(!r.ok)return out({error:'lookup failed ('+r.status+')'},502);
    const j=await r.json();
    const body=key.startsWith('s:')?{courses:(j.courses||[]).slice(0,15).map(slim)}:full(j.course||j);   // GolfCourseAPI wraps one course in "course"
    // searches are kept for 30 days, courses for 90; ratings change rarely. A course with no tees, or a
    // search with no matches, is kept only a day, so it's asked again soon
    const empty=key.startsWith('s:')?!body.courses.length:!(body.tees.male.length+body.tees.female.length);
    await env.TEES.put(key,JSON.stringify(body),{expirationTtl:(empty?1:key.startsWith('s:')?30:90)*DAY});
    return out(body);
  }
};
const loc=l=>l?{city:l.city||'',state:l.state||'',country:l.country||'',lat:typeof l.latitude==='number'?l.latitude:null,lon:typeof l.longitude==='number'?l.longitude:null}:{};
const slim=c=>({id:String(c.id??''),club:c.club_name||'',name:c.course_name||'',...loc(c.location)});
const nine=(r,s)=>r!=null||s!=null?{rating:r??null,slope:s??null}:null;
const tee=t=>({name:String(t.tee_name||'').slice(0,24),rating:t.course_rating??null,slope:t.slope_rating??null,yards:t.total_yards??null,par:t.par_total??null,
  front:nine(t.front_course_rating,t.front_slope_rating),back:nine(t.back_course_rating,t.back_slope_rating),
  holes:(t.holes||[]).map(h=>({par:h.par??null,yards:h.yardage??null,hcp:h.handicap??null}))});
const full=c=>({...slim(c),tees:{male:(c.tees?.male||[]).map(tee),female:(c.tees?.female||[]).map(tee)}});
