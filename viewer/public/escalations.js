(()=>{
let filter='escalated',query='',qraw='',banner=null,busy=false;
const day=t=>t?new Date(t).toLocaleString([],{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}):'-';
const get=async u=>{try{const r=await fetch(u);return r.ok?await r.json():null}catch{return null}};

function updateNavBadge(ad){
 const b=document.getElementById('esc-nav-badge');
 if(!b||!ad)return;
 const n=Number(ad.escalatedCount||0)+(ad.lastError?1:0);
 if(n>0){b.textContent=ad.lastError&&!ad.escalatedCount?'!':String(ad.escalatedCount);b.style.display='inline-block';}
 else{b.style.display='none';}
}

function parseKey(key){
 const m=String(key||'').match(/^([^#]+)#(\d+)$/);
 return m?{repo:m[1],pr:m[2],short:m[1].split('/').pop()}:{repo:'',pr:'',short:key};
}

function buildRows(ad){
 const qMap=new Map((ad.queue||[]).map(q=>[q.key,q]));
 const tracked=ad.tracked||{};
 const keys=new Set([...Object.keys(tracked),...qMap.keys()]);
 const out=[];
 for(const key of keys){
  const t=tracked[key]||{};
  const q=qMap.get(key)||{};
  const escalated=Boolean(t.escalatedAt||q.status==='escalated');
  const status=escalated?'escalated':(q.status||'tracked');
  out.push({
   key,
   ...parseKey(key),
   status,
   escalated,
   attempts:Number(t.attempts??q.attempts??0),
   reason:q.reason||t.reason||'-',
   detail:q.detail||'',
   escalatedAt:t.escalatedAt||null,
   lastDispatchedAt:t.lastDispatchedAt||null,
   lastTaskId:t.lastTaskId||q.taskId||null,
   provider:q.provider||null,
   model:q.model||null
  });
 }
 out.sort((a,b)=>(b.escalated-a.escalated)||((Date.parse(b.escalatedAt||b.lastDispatchedAt||0)||0)-(Date.parse(a.escalatedAt||a.lastDispatchedAt||0)||0)));
 return out;
}

function card(r,maxAttempts){
 const prHtml=r.repo&&r.pr
  ?'<a class="dp-pr" target="_blank" rel="noopener" href="https://github.com/'+esc(r.repo)+'/pull/'+esc(r.pr)+'">'+esc(r.short)+' #'+esc(r.pr)+' ↗</a>'
  :'<span class="dp-pr unlinked">'+esc(r.key)+'</span>';
 const stCls=r.escalated?'nolink':(r.status==='active'||r.status==='dispatched'?'sent':'ready');
 const stLbl=r.escalated?'Escalated':(r.status==='no-slot'?'No free slot':r.status);
 const actBtn=(r.escalated||r.attempts>0)
  ?'<button class="dp-post-btn esc-reset-one" data-key="'+esc(r.key)+'">Reset &amp; Retry</button>'
  :'';
 return '<article class="dp-card">'
  +'<div class="dp-top"><div class="dp-badges">'+prHtml
  +'<span class="dp-tag">'+esc(r.attempts)+' / '+esc(maxAttempts)+' attempts</span>'
  +'<span class="dp-status '+stCls+'">'+esc(stLbl)+'</span></div>'
  +'<div class="dp-meta-act"><span class="dp-meta">'
  +(r.escalatedAt?'Escalated '+esc(day(r.escalatedAt)):(r.lastDispatchedAt?'Last run '+esc(day(r.lastDispatchedAt)):'Tracked'))
  +(r.lastTaskId?' · '+esc(r.lastTaskId):'')
  +'</span>'+actBtn+'</div></div>'
  +'<div class="dp-claim">'+esc(r.reason)+'</div>'
  +(r.detail?'<div class="dp-why">'+esc(r.detail)+'</div>':'')
  +'</article>';
}

function draw(el,ad){
 updateNavBadge(ad);
 const all=buildRows(ad);
 const escRows=all.filter(r=>r.escalated);
 const waitRows=all.filter(r=>!r.escalated&&['cooldown','no-slot','queued'].includes(r.status));
 const rows=all.filter(r=>{
  if(filter==='escalated'&&!r.escalated)return false;
  if(filter==='waiting'&&!(!r.escalated&&['cooldown','no-slot','queued'].includes(r.status)))return false;
  if(!query)return true;
  return [r.key,r.reason,r.detail,r.status,r.lastTaskId].some(v=>String(v||'').toLowerCase().includes(query));
 });
 const errHtml=ad.lastError
  ?'<div class="dp-banner err"><span><strong>Auto-Dispatch Error:</strong> '+esc(ad.lastError)+'</span></div>'
  :'';
 const bannerHtml=banner?'<div class="dp-banner '+banner.kind+'"><span>'+esc(banner.text)+'</span><button type="button" class="dp-banner-close" aria-label="Dismiss">✕</button></div>':'';
 const maxAttempts=ad.maxAttempts||2;
 const cdMin=Math.round((ad.cooldownMs||300000)/60000);
 el.innerHTML='<div class="disprovals-page">'
  +'<div class="dp-head"><div><div class="cc-eyebrow">AUTO-DISPATCH / RECOVERY</div><h2>Escalations</h2>'
  +'<p class="cc-lead">PRs that hit the attempt cap ('+esc(maxAttempts)+' attempts, '+esc(cdMin)+'m cooldown) or stalled in auto-dispatch. Reset one or all to retry immediately.</p></div>'
  +'<div class="dp-head-actions"><div class="dp-stats">'
  +'<div class="dp-stat"><b>'+escRows.length+'</b><span>Escalated</span></div>'
  +'<div class="dp-stat ready"><b>'+waitRows.length+'</b><span>Waiting</span></div>'
  +'<div class="dp-stat sent"><b>'+(ad.activeCount||0)+'</b><span>Active</span></div></div>'
  +'<button type="button" class="pill" id="esc-poll-now"'+(busy?' disabled':'')+'>Poll Now</button>'
  +'<button type="button" class="dp-send-all" id="esc-reset-all"'+(busy||escRows.length===0?' disabled':'')+'>'+(busy?'Resetting…':'Reset &amp; Retry All ('+escRows.length+')')+'</button>'
  +'</div></div>'
  +errHtml+bannerHtml
  +'<div class="dp-toolbar"><div class="dp-filters">'
  +[['escalated','Escalated',escRows.length],['waiting','Waiting / Cooldown',waitRows.length],['all','All Tracked',all.length]].map(([k,lbl,n])=>
   '<button type="button" class="dp-filter'+(filter===k?' on':'')+'" data-f="'+k+'">'+lbl+' <b>'+n+'</b></button>'
  ).join('')
  +'</div><input class="dp-search" type="search" aria-label="Search escalations" placeholder="Search PR, reason, status, or task…" value="'+esc(qraw)+'"></div>'
  +'<div class="dp-list">'+(rows.length?rows.map(r=>card(r,maxAttempts)).join(''):'<div class="empty">'+(filter==='escalated'?'No escalated PRs right now.':'Nothing matches this filter.')+'</div>')+'</div>'
  +'<div class="dp-meta" style="text-align:right">Auto-Dispatch: '+(ad.enabled?'ON':'OFF')+' · Last poll: '+esc(day(ad.lastPollAt))+'</div>'
  +'</div>';

 el.querySelector('.dp-banner-close')?.addEventListener('click',()=>{banner=null;draw(el,ad);});
 el.querySelectorAll('.dp-filter').forEach(b=>b.onclick=()=>{filter=b.dataset.f;draw(el,ad);});
 const s=el.querySelector('.dp-search');
 s.oninput=e=>{if(e&&e.isComposing)return;qraw=s.value;query=qraw.trim().toLowerCase();const pos=s.selectionStart;draw(el,ad);const n=el.querySelector('.dp-search');n.focus();n.setSelectionRange(pos,pos);};

 el.querySelector('#esc-poll-now')?.addEventListener('click',async()=>{
  busy=true;banner=null;draw(el,ad);
  try{
   const r=await fetch('/auto-dispatch/poll',{method:'POST'});
   const data=await r.json().catch(()=>({}));
   banner=r.ok?{kind:'ok',text:'Auto-dispatch poll finished.'}:{kind:'err',text:'Poll failed: '+(data.error||r.statusText)};
   busy=false;draw(el,r.ok?data:ad);
  }catch(err){busy=false;banner={kind:'err',text:'Poll failed: '+err.message};draw(el,ad);}
 });

 el.querySelector('#esc-reset-all')?.addEventListener('click',async()=>{
  busy=true;banner=null;draw(el,ad);
  try{
   const r=await fetch('/auto-dispatch/reset',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({poll:true})});
   const data=await r.json().catch(()=>({}));
   if(!r.ok)throw new Error(data.error||r.statusText);
   banner={kind:'ok',text:'Reset '+data.reset+' PR(s) and triggered a fresh auto-dispatch poll.'};
   busy=false;draw(el,data);
  }catch(err){busy=false;banner={kind:'err',text:'Reset failed: '+err.message};draw(el,ad);}
 });

 el.querySelectorAll('.esc-reset-one').forEach(b=>b.onclick=async()=>{
  b.disabled=true;b.textContent='Resetting…';
  try{
   const r=await fetch('/auto-dispatch/reset',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({key:b.dataset.key,poll:true})});
   const data=await r.json().catch(()=>({}));
   if(!r.ok)throw new Error(data.error||r.statusText);
   banner={kind:'ok',text:'Reset '+b.dataset.key+' and queued for retry.'};
   draw(el,data);
  }catch(err){b.disabled=false;b.textContent='Reset & Retry';banner={kind:'err',text:'Reset failed: '+err.message};draw(el,ad);}
 });
}

PAGES.escalations=async el=>{
 if(document.activeElement?.classList.contains('dp-search')&&el.contains(document.activeElement))return;
 if(!el.querySelector('.disprovals-page'))el.innerHTML='<div class="empty">Loading…</div>';
 const ad=await get('/auto-dispatch');
 if(!el.isConnected||tab!=='escalations')return;
 if(!ad){el.innerHTML='<div class="empty">Could not load auto-dispatch state.</div>';return;}
 draw(el,ad);
};

setInterval(async()=>{const ad=await get('/auto-dispatch');if(ad)updateNavBadge(ad);},15000);
get('/auto-dispatch').then(ad=>{if(ad)updateNavBadge(ad);});
})();
