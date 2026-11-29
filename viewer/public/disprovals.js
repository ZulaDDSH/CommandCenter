(()=>{
let lastSig='';let query='',qraw='',filter='all',page=0,banner=null,sendingAll=false,stopSending=false,repoFilter='',progress='',statusTimer=0;
const selected=new Set();
const PAGE_SIZE=25;const openedEv=new Set();
const day=t=>new Date(t).toLocaleString([],{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
const get=async u=>{try{const r=await fetch(u);return r.ok?await r.json():null}catch(e){return null}};
const isStale=r=>!r.postedToPr&&!r.dismissed&&(r.prOpen===false||r.openFindings===0);
const hasTarget=r=>!r.postedToPr&&!r.dismissed&&Boolean(r.repo&&r.pr&&/\b(?:[A-Z]-)?F\d+\b/i.test(r.findingId||''));
const canSend=r=>hasTarget(r)&&r.prStatus==='verified'&&!isStale(r);
const canSendUnverified=r=>hasTarget(r)&&['unavailable','unsupported','invalid'].includes(r.prStatus);
const statusOf=r=>r.postedToPr?'sent':r.dismissed?'dismissed':isStale(r)?'stale':canSend(r)?'ready':hasTarget(r)?'unchecked':'nolink';

function fmtProse(s){
 let t=String(s||'').trim();
 t=t.replace(/^\*{0,2}(?:[A-Z]-)?F\d+\*{0,2}\s*(?:[—–:-]\s*)?/i,'');
 t=t.replace(/^\*{0,2}DISPROVED(?:\s+at\s+prior\s+head)?\*{0,2}\s*(?:[—–:-]\s*)?/i,'');
 let h=esc(t);
 h=h.replace(/`([^`]+)`/g,'<code>$1</code>');
 h=h.replace(/\*\*([^*]+)\*\*/g,'<strong>$1</strong>');
 return h||'-';
}

function card(r,i){
 const k=r.id||`${r.repo}#${r.pr}:${r.findingId||i}`,st=statusOf(r);
 const repoShort=r.repo?r.repo.split('/').pop():'';
 const prHtml=r.repo&&r.pr
  ?'<a class="dp-pr" target="_blank" rel="noopener" href="https://github.com/'+esc(r.repo)+'/pull/'+esc(r.pr)+'">'+esc(repoShort)+' #'+esc(r.pr)+' ↗</a>'
  :'<span class="dp-pr unlinked">No PR linked</span>';
 const choose=canSend(r)?'<label class="dp-select"><input type="checkbox" data-select="'+esc(k)+'"'+(selected.has(k)?' checked':'')+(sendingAll?' disabled':'')+'> Select</label>':'';
 const stHtml=st==='sent'?'<span class="dp-status sent">Sent to PR ✓</span>'
  :st==='dismissed'?'<span class="dp-status nolink">Dismissed</span>'
  :st==='stale'?'<span class="dp-status nolink">'+(r.prOpen===false?'PR closed/merged':'0 open findings')+'</span>'
  :st==='unchecked'?'<span class="dp-status nolink">'+(r.prStatus==='checking'?'Checking PR status':'PR status unavailable')+'</span>'
  :st==='ready'?'<span class="dp-status ready">Ready to send</span>'
  :'<span class="dp-status nolink">Unlinked</span>';
 const actHtml=r.postedToPr
  ?(r.prCommentUrl?'<a class="dp-link" target="_blank" rel="noopener" href="'+esc(r.prCommentUrl)+'">View bot comment ↗</a>':'<span class="dp-meta">Posted as bot</span>')
  :(canSend(r)?'<button class="pill dp-dismiss-btn" data-dismiss="'+esc(k)+'">Dismiss</button><button class="dp-post-btn" data-id="'+esc(k)+'">Send to PR</button>':canSendUnverified(r)?'<button class="dp-post-btn" data-unverified data-id="'+esc(k)+'">Send without PR status</button>':'');
 const ev=String(r.evidence||'').trim();
 return '<article class="dp-card" data-k="'+esc(k)+'">'
  +'<div class="dp-top"><div class="dp-badges">'+choose+prHtml
  +(r.findingId?'<span class="dp-tag">'+esc(r.findingId)+'</span>':'')
  +stHtml+'</div>'
  +'<div class="dp-meta-act"><span class="dp-meta">'+esc(r.by||'agent')+' · '+esc(r.at?day(r.at):'-')+'</span>'+actHtml+'</div></div>'
  +(r.claim?'<div class="dp-claim">'+esc(r.claim)+'</div>':'')
  +'<div class="dp-why">'+fmtProse(r.howDisproved)+'</div>'
  +(ev?'<details class="dp-ev" data-ev="'+esc(k)+'"'+(openedEv.has(k)?' open':'')+'><summary>▸ Evidence &amp; report</summary><pre>'+esc(ev)+'</pre></details>':'')
  +'</article>';
}

function draw(el,all){
 const keep=window.scrollY;
 const available=new Set(all.filter(canSend).map(r=>r.id));let removed=0;for(const id of selected)if(!available.has(id)){selected.delete(id);removed++}
 if(removed)banner={kind:'err',text:(banner?banner.text+' ':'')+`${removed} item(s) were removed from the selection because their PR status changed.`};
 const counts={all:all.length,ready:0,sent:0,stale:0,dismissed:0,nolink:0,unchecked:0};
 for(const r of all)counts[statusOf(r)]++;
 const rows=all.filter(r=>{
  if(filter!=='all'&&statusOf(r)!==filter)return false;
  if(repoFilter&&`${r.repo}#${r.pr}`!==repoFilter)return false;
  if(!query)return true;
  return [r.repo,r.pr,r.findingId,r.claim,r.howDisproved,r.evidence,r.by].some(v=>String(v||'').toLowerCase().includes(query));
 });
 const pages=Math.max(1,Math.ceil(rows.length/PAGE_SIZE));page=Math.min(page,pages-1);
 const visible=rows.slice(page*PAGE_SIZE,(page+1)*PAGE_SIZE);
 const prOptions=[...new Set(all.filter(r=>r.repo&&r.pr).map(r=>`${r.repo}#${r.pr}`))].sort();
 const visibleReady=visible.filter(canSend);
 const bannerHtml=banner?'<div class="dp-banner '+banner.kind+'"><span>'+esc(banner.text)+'</span><button type="button" class="dp-banner-close" aria-label="Dismiss">✕</button></div>':'';
 el.innerHTML='<div class="disprovals-page">'
  +'<div class="dp-head"><div><h2>Disprovals</h2><p class="cc-lead">Review the evidence, select findings, and send them to their pull requests.</p></div>'
  +'<div class="dp-head-actions"><div class="dp-stats">'
  +'<div class="dp-stat"><b>'+counts.all+'</b><span>Total</span></div>'
  +'<div class="dp-stat ready"><b>'+counts.ready+'</b><span>Ready to send</span></div>'
  +'<div class="dp-stat sent"><b>'+counts.sent+'</b><span>Sent to PR</span></div></div>'
  +'<button type="button" class="dp-send-all" id="dp-send-selected"'+(!selected.size||sendingAll?' disabled':'')+'>Send selected ('+selected.size+')</button>'+(sendingAll?'<button class="pill" id="dp-stop">Stop after current</button>':'')
  +'</div></div>'
  +bannerHtml
  +'<div class="dp-toolbar"><div class="dp-filters">'
  +[['ready','Ready to send',counts.ready],['sent','Sent to PR',counts.sent],['stale','Resolved / Closed',counts.stale],['dismissed','Dismissed',counts.dismissed],['nolink','Unlinked',counts.nolink],['unchecked','PR status unknown',counts.unchecked],['all','All',counts.all]].map(([k,lbl,n])=>
   '<button type="button" class="dp-filter'+(filter===k?' on':'')+'" data-f="'+k+'">'+lbl+' <b>'+n+'</b></button>'
  ).join('')
  +'</div><select class="dp-repo" aria-label="Filter by pull request"><option value="">All pull requests</option>'+prOptions.map(p=>'<option value="'+esc(p)+'"'+(p===repoFilter?' selected':'')+'>'+esc(p)+'</option>').join('')+'</select><input class="dp-search" type="search" aria-label="Search disprovals" placeholder="Search PR, finding, explanation, or agent…" value="'+esc(qraw)+'"></div>'
  +'<div class="dp-selection"><label><input type="checkbox" id="dp-page-select"'+(visibleReady.length&&visibleReady.every(r=>selected.has(r.id))?' checked':'')+(!visibleReady.length||sendingAll?' disabled':'')+'> Select ready on this page ('+visibleReady.length+')</label><span>'+selected.size+' selected across pages</span><button class="pill" id="dp-clear"'+(!selected.size||sendingAll?' disabled':'')+'>Clear selection</button><span role="status">'+esc(progress)+'</span></div>'
  +'<p class="dp-note">Ready means the PR has open findings and a finding tag was detected. Review the evidence before sending. PR status is checked in the background.</p>'
  +'<div class="dp-list">'+(visible.length?visible.map(card).join(''):'<div class="empty">'+(query||filter!=='all'?'Nothing matches this filter.':'No disproved findings logged yet.')+'</div>')+'</div>'
  +(pages>1?'<div class="archive-pager"><button class="pill" data-page="prev"'+(page===0?' disabled':'')+'>Previous</button><span>Page '+(page+1)+' of '+pages+'</span><button class="pill" data-page="next"'+(page+1>=pages?' disabled':'')+'>Next</button></div>':'')
  +'</div>';
 window.scrollTo(0,keep);
 el.querySelector('.dp-banner-close')?.addEventListener('click',()=>{banner=null;draw(el,all)});
 el.querySelectorAll('.dp-filter').forEach(b=>b.onclick=()=>{filter=b.dataset.f;page=0;draw(el,all)});
 el.querySelectorAll('[data-page]').forEach(b=>b.onclick=()=>{page+=b.dataset.page==='next'?1:-1;draw(el,all)});
 el.querySelector('.dp-repo').onchange=e=>{repoFilter=e.target.value;page=0;draw(el,all)};
 el.querySelector('#dp-page-select').onchange=e=>{for(const r of visibleReady)e.target.checked?selected.add(r.id):selected.delete(r.id);draw(el,all)};
 el.querySelector('#dp-clear').onclick=()=>{selected.clear();draw(el,all)};
 el.querySelectorAll('[data-select]').forEach(c=>c.onchange=()=>{c.checked?selected.add(c.dataset.select):selected.delete(c.dataset.select);draw(el,all)});
 el.querySelector('#dp-stop')?.addEventListener('click',()=>{stopSending=true;progress='Stopping after the current item...';draw(el,all)});
 const s=el.querySelector('.dp-search');
 s.addEventListener('compositionend',()=>s.oninput());
 s.oninput=e=>{if(e&&e.isComposing)return;qraw=s.value;query=qraw.trim().toLowerCase();page=0;const pos=s.selectionStart;draw(el,all);const n=el.querySelector('.dp-search');n.focus();n.setSelectionRange(pos,pos)};
 el.querySelectorAll('.dp-ev').forEach(d=>d.addEventListener('toggle',()=>{d.open?openedEv.add(d.dataset.ev):openedEv.delete(d.dataset.ev)}));
 el.querySelectorAll('.dp-dismiss-btn').forEach(b=>b.onclick=async()=>{
  if(sendingAll)return;
  b.disabled=true;b.textContent='Dismissing…';
  try{
   const r=await fetch('/disprovals/dismiss',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({id:b.dataset.dismiss})});
   const data=await r.json().catch(()=>({}));
   if(!r.ok)throw new Error(data.error||r.statusText);
   selected.delete(b.dataset.dismiss);
   lastSig='';PAGES.disprovals(el);
  }catch(err){
   b.disabled=false;b.textContent='Dismiss';
   banner={kind:'err',text:'Could not dismiss: '+err.message};draw(el,all);
  }
 });
 el.querySelectorAll('.dp-post-btn').forEach(b=>b.onclick=async()=>{
  if(sendingAll)return;
  if(b.hasAttribute('data-unverified')&&!confirm('PR status could not be verified. Check the PR yourself before sending. Send this item anyway?'))return;
  b.disabled=true;b.textContent='Sending…';
  try{
   const r=await fetch('/disprovals/post',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({id:b.dataset.id,allowUnverified:b.hasAttribute('data-unverified')})});
   const data=await r.json().catch(()=>({}));
   if(!r.ok)throw new Error(data.error||r.statusText);
   selected.delete(b.dataset.id);
   banner={kind:'ok',text:'Posted disproval to PR as review bot.'};
   lastSig='';PAGES.disprovals(el);
  }catch(err){
   b.disabled=false;b.textContent='Send to PR';
   banner={kind:'err',text:'Could not post to PR: '+err.message};draw(el,all);
  }
 });
 el.querySelector('#dp-send-selected')?.addEventListener('click',async()=>{
  if(sendingAll||!selected.size)return;
  const ids=[...selected];
  if(!confirm(`Send ${ids.length} selected disproval(s) to their pull requests? Review their evidence first.`))return;
  sendingAll=true;stopSending=false;banner=null;let sent=0;
  try{
   for(const id of ids){
    if(stopSending)break;
    progress=`Sending ${sent+1} of ${ids.length}...`;if(el.isConnected&&tab==='disprovals')draw(el,all);
    const r=await fetch('/disprovals/post',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({id})});
    const data=await r.json().catch(()=>({}));
    if(!r.ok)throw new Error(data.error||r.statusText);
    const index=all.findIndex(x=>x.id===id);if(index>=0)all[index]=data;
    selected.delete(id);sent++;
   }
   banner={kind:'ok',text:`Sent ${sent} of ${ids.length}. ${selected.size} remain selected.`};
  }catch(err){banner={kind:'err',text:`Stopped after ${sent} of ${ids.length}: ${err.message}. Remaining items are still selected.`};}
  finally{sendingAll=false;progress='';lastSig='';if(el.isConnected&&tab==='disprovals'){const latest=await get('/disprovals');if(Array.isArray(latest))draw(el,latest);}}
 });
}

function watchPrStatus(el, all) {
 if(statusTimer)return;
 const pending=new Map(all.filter(r=>r.repo&&['checking','unavailable'].includes(r.prStatus)).map(r=>[r.repo,r.prStatus]));
 if(!pending.size)return;
 statusTimer=setTimeout(async()=>{
  statusTimer=0;if(!el.isConnected||tab!=='disprovals')return;
  if(document.activeElement?.classList.contains('dp-search')&&el.contains(document.activeElement)){watchPrStatus(el,all);return}
  const statuses=await get('/disprovals/pr-status');
  if(statuses&&[...pending].some(([repo,status])=>statuses[repo]&&statuses[repo]!==status)){lastSig='';PAGES.disprovals(el)}
  else watchPrStatus(el,all);
 },5000);
}

PAGES.disprovals=async el=>{
 if(document.activeElement?.classList.contains('dp-search')&&el.contains(document.activeElement))return;
 if(!el.querySelector('.disprovals-page'))el.innerHTML='<div class="empty">Loading…</div>';
 const all=await get('/disprovals');
 if(!el.isConnected||tab!=='disprovals')return;
 if(!Array.isArray(all)){if(!el.querySelector('.disprovals-page'))el.innerHTML='<div class="empty">Could not load disprovals.</div>';return}
 watchPrStatus(el,all);
 const sig=all.length+':'+all.filter(r=>r.postedToPr).length+':'+all.filter(r=>r.dismissed).length+':'+all.filter(canSend).length+':'+all.filter(r=>statusOf(r)==='unchecked').length+':'+(all[0]?.at||'');if(sig===lastSig&&el.querySelector('.disprovals-page'))return;lastSig=sig;
 draw(el,all);
};
})();
