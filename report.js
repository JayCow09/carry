/* Carry error reporter.
   Catches errors on the phone, keeps a short deduplicated log in localStorage,
   and lets you file it as a GitHub issue in one tap (prefilled new-issue page).
   No token lives in this file: the page is public, so filing goes through your own
   GitHub sign-in. Loaded before the app script so it also catches start-up errors. */
(function(){
  'use strict';
  var REPO='JayCow09/carry';
  var KEY='carry.errors.v1';
  var MAX_ERRORS=20, MAX_NET=10, MAX_STACK=600;
  var VERSION=(document.documentElement.getAttribute('data-version')||'unknown');

  function load(){try{var d=JSON.parse(localStorage.getItem(KEY));if(d&&d.errors&&d.net)return d}catch(e){}return{errors:[],net:[]}}
  var L=load();
  function persist(){try{localStorage.setItem(KEY,JSON.stringify(L))}catch(e){}}
  function now(){return new Date().toISOString()}
  function clip(s,n){s=String(s==null?'':s);return s.length>n?s.slice(0,n)+'…':s}
  // strip the site origin so stacks read "index.html:412:9"
  function tidy(s){return clip(String(s||'').split(location.origin+'/').join('').replace(/https?:\/\/[^\s)]*\/carry\//g,''),MAX_STACK)}
  function where(){var t=document.querySelector('#tabs button[aria-current="true"]');return (t&&t.textContent.trim())||(location.hash||'').slice(1)||''}

  function record(kind,msg,stack){
    msg=clip(msg||'Unknown error',300);stack=tidy(stack);
    var sig=kind+'|'+msg+'|'+(stack.split('\n')[1]||stack.split('\n')[0]||'');
    var e=null;
    for(var i=0;i<L.errors.length;i++)if(L.errors[i].sig===sig){e=L.errors[i];break}
    if(e){e.count++;e.last=now();e.reported=false;L.errors.splice(i,1);L.errors.push(e)}
    else{e={sig:sig,kind:kind,msg:msg,stack:stack,count:1,first:now(),last:now(),view:where(),reported:false};L.errors.push(e)}
    while(L.errors.length>MAX_ERRORS)L.errors.shift();
    persist();showChip();
  }

  window.addEventListener('error',function(ev){
    // failed loads of the app's own files (not fonts or map tiles, which fail offline)
    if(!ev.message&&ev.target&&ev.target!==window){var src=ev.target.src||ev.target.href||'';if(src&&src.indexOf(location.origin)===0)record('load','Failed to load '+tidy(src),'');return}
    // "Script error." with no file or line comes from a script on another origin (a Safari extension or
    // content blocker): the browser hides the details, so there is nothing to fix. Every app script is same-origin.
    if(/^Script error\.?$/.test(ev.message||'')&&!ev.filename&&!ev.lineno)return;
    var st=ev.error&&ev.error.stack||((ev.filename||'')+':'+ev.lineno+':'+ev.colno);
    record('error',ev.message,st);
  },true);
  window.addEventListener('unhandledrejection',function(ev){
    var r=ev.reason;record('promise',r&&r.message||String(r),r&&r.stack||'');
  });

  // Network failures for map/course data (Overpass etc.), kept as context for a report.
  // Only host, path and status are kept: request bodies hold course coordinates.
  if(window.fetch){
    var f0=window.fetch;
    window.fetch=function(input,init){
      var url='';try{url=String(input&&input.url||input)}catch(e){}
      var skip=/arcgisonline|fonts\.(googleapis|gstatic)|tile/.test(url)||(init&&init.mode==='no-cors');
      var t0=Date.now();
      return f0.apply(this,arguments).then(function(r){
        if(!skip&&!r.ok&&r.type!=='opaque')net(url,'HTTP '+r.status,Date.now()-t0);return r;
      },function(err){if(!skip)net(url,err&&err.name==='AbortError'?'aborted':(err&&err.message||'failed'),Date.now()-t0);throw err});
    };
  }
  function net(url,what,ms){
    var u;try{u=new URL(url,location.href);u=u.host+u.pathname}catch(e){u=clip(url,80)}
    L.net.push({t:now(),url:u,what:clip(what,80),ms:ms,online:navigator.onLine});
    while(L.net.length>MAX_NET)L.net.shift();persist();
  }

  /* ---------- report ---------- */
  function env(){
    var sw=navigator.serviceWorker&&navigator.serviceWorker.controller?'yes':'no';
    var standalone=(window.matchMedia&&matchMedia('(display-mode: standalone)').matches)||navigator.standalone?'home screen app':'browser tab';
    return ['- App: Carry '+VERSION+' ('+standalone+', offline cache: '+sw+')',
      '- Device: '+navigator.userAgent,
      '- Screen: '+screen.width+'×'+screen.height+' @'+(window.devicePixelRatio||1)+'x, online: '+navigator.onLine,
      '- Reported: '+new Date().toString()].join('\n');
  }
  function body(note,list){
    var out=['### What happened',note&&note.trim()?note.trim():'_(no note)_',''];
    if(list.length){
      out.push('### Errors ('+list.length+')');
      list.slice().reverse().forEach(function(e){
        out.push('**'+e.kind+':** `'+e.msg.replace(/`/g,"'")+'`  ');
        out.push('×'+e.count+' · first '+e.first+' · last '+e.last+(e.view?' · on '+e.view:''));
        if(e.stack)out.push('```\n'+e.stack+'\n```');
        out.push('');
      });
    }
    if(L.net.length){
      out.push('### Recent network failures');
      L.net.slice(-6).reverse().forEach(function(n){out.push('- '+n.t+' '+n.url+' → '+n.what+' ('+n.ms+' ms'+(n.online?'':', offline')+')')});
      out.push('');
    }
    out.push('### Device',env(),'','<!-- carry-report -->');
    return out.join('\n');
  }
  function issueUrl(note){
    var list=L.errors.filter(function(e){return !e.reported});
    var title=list.length?'App error: '+clip(list[list.length-1].msg,70):'Problem report: '+clip((note||'').trim().split('\n')[0]||'from the app',70);
    // keep the URL under the length GitHub and mobile browsers accept
    var n=list.length,b,url;
    do{b=body(note,list.slice(list.length-n));url='https://github.com/'+REPO+'/issues/new?labels=app-error&title='+encodeURIComponent(title)+'&body='+encodeURIComponent(b);n--}while(url.length>7000&&n>0);
    if(url.length>7000)url=url.slice(0,7000);
    return url;
  }

  /* ---------- UI (self-contained so it works even if the app failed to start) ---------- */
  var css='.cr-chip{position:fixed;right:12px;bottom:calc(84px + env(safe-area-inset-bottom,0px));z-index:2900;background:#7a1f2b;color:#fff;border:0;border-radius:999px;padding:8px 12px;font:700 13px system-ui,sans-serif;box-shadow:0 2px 8px rgba(0,0,0,.3)}'+
    '.cr-wrap{position:fixed;inset:0;z-index:3100;background:rgba(0,0,0,.45);display:flex;align-items:flex-end;justify-content:center}'+
    '.cr-box{background:#fff;color:#1a1a1a;width:100%;max-width:520px;border-radius:16px 16px 0 0;padding:18px 16px calc(18px + env(safe-area-inset-bottom,0px));font:15px system-ui,sans-serif;max-height:85vh;overflow:auto}'+
    '.cr-box h3{margin:0 0 6px;font-size:18px}.cr-box p{margin:6px 0;color:#555;font-size:13px}'+
    '.cr-box textarea{width:100%;box-sizing:border-box;min-height:80px;border:1px solid #ccc;border-radius:10px;padding:10px;font:15px system-ui,sans-serif;margin:8px 0}'+
    '.cr-box pre{background:#f4f1ee;border-radius:8px;padding:8px;font-size:11px;white-space:pre-wrap;word-break:break-word;max-height:140px;overflow:auto}'+
    '.cr-row{display:flex;gap:8px;margin-top:10px}.cr-row button{flex:1;border:0;border-radius:10px;padding:12px;font:700 15px system-ui,sans-serif;background:#eee;color:#1a1a1a}.cr-row .cr-pri{background:#7a1f2b;color:#fff}';
  function addCss(){if(document.getElementById('cr-css'))return;var s=document.createElement('style');s.id='cr-css';s.textContent=css;document.head.appendChild(s)}
  function unreported(){return L.errors.filter(function(e){return !e.reported}).length}
  var chip=null;
  function showChip(){
    if(!document.body){document.addEventListener('DOMContentLoaded',showChip);return}
    var n=unreported();
    if(!n){if(chip){chip.remove();chip=null}return}
    addCss();
    if(!chip){chip=document.createElement('button');chip.className='cr-chip';chip.onclick=function(){open()};document.body.appendChild(chip)}
    chip.textContent='⚠ '+(n===1?'1 error':n+' errors')+' · Report';
  }
  function esc(s){return String(s).replace(/[&<>"]/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]})}
  function open(){
    addCss();
    var list=L.errors.filter(function(e){return !e.reported});
    var w=document.createElement('div');w.className='cr-wrap';
    w.innerHTML='<div class="cr-box" role="dialog" aria-label="Report a problem"><h3>Report a problem</h3>'+
      '<p>'+(list.length?list.length+' error'+(list.length>1?'s':'')+' logged on this phone. ':'No errors logged, but you can still describe what went wrong. ')+
      'This opens GitHub with the details filled in. Tap <b>Create</b> there to send it.</p>'+
      '<textarea id="cr-note" placeholder="What were you doing? (optional)"></textarea>'+
      (list.length?'<pre>'+esc(list.slice(-3).reverse().map(function(e){return e.msg+(e.count>1?' (×'+e.count+')':'')}).join('\n'))+'</pre>':'')+
      '<div class="cr-row"><button id="cr-x">'+(list.length?'Dismiss':'Cancel')+'</button><button class="cr-pri" id="cr-go">Open GitHub</button></div></div>';
    document.body.appendChild(w);
    w.onclick=function(e){if(e.target===w)w.remove()};
    w.querySelector('#cr-x').onclick=function(){L.errors.forEach(function(e){e.reported=true});persist();showChip();w.remove()};
    w.querySelector('#cr-go').onclick=function(){
      var url=issueUrl(w.querySelector('#cr-note').value);
      L.errors.forEach(function(e){e.reported=true});L.net=[];persist();showChip();w.remove();
      var win=window.open(url,'_blank');if(!win)location.href=url;
    };
  }

  /* ---------- feature requests (same prefilled-issue route, labelled enhancement) ---------- */
  function featureUrl(idea,why){
    idea=(idea||'').trim();why=(why||'').trim();
    var title='Feature request: '+clip(idea.split('\n')[0]||'from the app',80);
    var b=['### The idea',idea||'_(no idea written)_','','### Why it would help',why||'_(not given)_','',
      '### Sent from',env(),'','<!-- carry-feature -->'].join('\n');
    var url='https://github.com/'+REPO+'/issues/new?labels=enhancement&title='+encodeURIComponent(title)+'&body='+encodeURIComponent(b);
    return url.length>7000?url.slice(0,7000):url;
  }
  function openFeature(){
    addCss();
    var w=document.createElement('div');w.className='cr-wrap';
    w.innerHTML='<div class="cr-box" role="dialog" aria-label="Request a feature"><h3>Request a feature</h3>'+
      '<p>Got an idea for Carry? Write it here. This opens GitHub with it filled in. Tap <b>Create</b> there to send it.</p>'+
      '<textarea id="cr-idea" placeholder="What would you like Carry to do?"></textarea>'+
      '<textarea id="cr-why" style="min-height:60px" placeholder="Why would it help? (optional)"></textarea>'+
      '<div class="cr-row"><button id="cr-x">Cancel</button><button class="cr-pri" id="cr-go">Open GitHub</button></div></div>';
    document.body.appendChild(w);
    var idea=w.querySelector('#cr-idea');setTimeout(function(){idea.focus()},50);
    w.onclick=function(e){if(e.target===w)w.remove()};
    w.querySelector('#cr-x').onclick=function(){w.remove()};
    w.querySelector('#cr-go').onclick=function(){
      if(!idea.value.trim()){idea.focus();idea.placeholder='Write your idea first';return}
      var url=featureUrl(idea.value,w.querySelector('#cr-why').value);w.remove();
      var win=window.open(url,'_blank');if(!win)location.href=url;
    };
  }

  window.carryReport={
    open:open,
    feature:openFeature,
    featureUrl:featureUrl,
    // for handled errors the app wants on record: carryReport.log('Course load', err)
    log:function(label,err){record('handled',label+(err?': '+(err.message||err):''),err&&err.stack||'')},
    get entries(){return L},
    url:issueUrl,
    clear:function(){L={errors:[],net:[]};persist();showChip()}
  };
  showChip();
})();
