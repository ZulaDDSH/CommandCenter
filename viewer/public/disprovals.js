(()=>{
let lastSig='';let query='',qraw='',page=0;const PAGE_SIZE=25;const opened=new Set();
const day=t=>new Date(t).toLocaleString([],{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
const get=async u=>{try{const r=await fetch(u);return r.ok?await r.json():null}catch(e){return null}};

function row(r,i){
 const k=r.id||`${r.repo}#${r.pr}:${r.findingId||i}`,o=opened.has(k);
 const label=`${r.repo?r.repo.split('/').pop():'PR'}#${r.pr||'?'} · ${r.findingId||'Finding'}`;
 const act=r.postedToPr?(r.prCommentUrl?'<a class="pill" target="_blank" rel="noopener" href="'+esc(r.prCommentUrl)+'">Sent to PR ✓</a>':'<span class="meta">Sent to PR ✓</span>'):(r.repo&&r.pr&&r.findingId?'<button class="pill dpost" data-id="'+esc(k)+'">Send to PR</button>':'');
 return '<details class="arow" data-k="'+esc(k)+'"'+(o?' open':'')+'><summary>'
  +'<span class="at">'+esc(label)+(r.claim?' — '+esc(r.claim):'')+'</span>'
  +'<span class="ap">'+esc(r.by||'agent')+'</span>'
  +'<span class="ad">'+esc(r.at?day(r.at):'-')+'</span>'
  +'<span class="ar yes">'+(r.postedToPr?'sent to PR':'disproved')+'</span></summary>'
  +'<div class="abody"><div class="asum"><b>How disproved:</b> '+esc(r.howDisproved||'-')+'</div>'
  +(r.evidence?'<pre class="arep">'+esc(r.evidence)+'</pre>':'')
  +(act?'<div style="margin-top:8px">'+act+'</div>':'')
  +'</div></details>';
}

function draw(el,all){
 const keep=el.querySelector('.alist')?.scrollTop||0;
 const rows=all.filter(r=>!query||[r.repo,r.pr,r.findingId,r.claim,r.howDisproved,r.evidence,r.by].some(v=>String(v||'').toLowerCase().includes(query)));
 const pages=Math.max(1,Math.ceil(rows.length/PAGE_SIZE));page=Math.min(page,pages-1);
 const visible=rows.slice(page*PAGE_SIZE,(page+1)*PAGE_SIZE);
 el.innerHTML='<div class="archive disprovals"><div class="cc-pagehead"><div><div class="cc-eyebrow">TRIAGE / AUDIT</div><h2>Disprovals</h2><p class="cc-lead">Review findings disproved against actual code and tests, and how each was disproved.</p></div>'
  +'<div class="cc-count"><b>'+all.length+'</b><span>disproved findings</span></div></div>'
  +'<div class="archive-main"><div class="archive-toolbar">'
  +'<input class="asearch" type="search" aria-label="Search disprovals" placeholder="Search PR, finding, how disproved, evidence, or agent" value="'+esc(qraw)+'"></div>'
  +'<div class="archive-caption"><b>History</b><span>'+rows.length+' matching · newest first</span></div>'
  +'<div class="alist">'+(visible.length?visible.map(row).join(''):'<div class="empty">'+(query?'Nothing matches your search.':'No disproved findings logged yet.')+'</div>')+'</div>'
  +'<div class="archive-pager"><button class="pill" data-page="prev"'+(page===0?' disabled':'')+'>Previous</button><span>Page '+(page+1)+' of '+pages+'</span><button class="pill" data-page="next"'+(page+1>=pages?' disabled':'')+'>Next</button></div>'
  +'</div></div>';
 el.querySelector('.alist').scrollTop=keep;
 el.querySelectorAll('[data-page]').forEach(b=>b.onclick=()=>{page+=b.dataset.page==='next'?1:-1;draw(el,all)});
 const s=el.querySelector('.asearch');
 s.addEventListener('compositionend',()=>s.oninput());
 s.oninput=e=>{if(e&&e.isComposing)return;qraw=s.value;query=qraw.trim().toLowerCase();page=0;const pos=s.selectionStart;draw(el,all);const n=el.querySelector('.asearch');n.focus();n.setSelectionRange(pos,pos)};
 el.querySelectorAll('.arow').forEach(d=>d.addEventListener('toggle',()=>{d.open?opened.add(d.dataset.k):opened.delete(d.dataset.k)}));
 el.querySelectorAll('.dpost').forEach(b=>b.onclick=async e=>{e.preventDefault();b.disabled=true;b.textContent='Sending…';try{const r=await fetch('/disprovals/post',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({id:b.dataset.id})});if(!r.ok)throw new Error(await r.text());lastSig='';PAGES.disprovals(el);}catch(err){b.disabled=false;b.textContent='Send to PR';alert('Could not post to PR: '+err.message);}});
}

PAGES.disprovals=async el=>{
 if(document.activeElement?.classList.contains('asearch')&&el.contains(document.activeElement))return;
 if(!el.querySelector('.disprovals'))el.innerHTML='<div class="empty">Loading…</div>';
 const all=await get('/disprovals');
 if(!el.isConnected||tab!=='disprovals')return;
 if(!Array.isArray(all)){if(!el.querySelector('.disprovals'))el.innerHTML='<div class="empty">Could not load disprovals.</div>';return}
 const sig=all.length+':'+(all[0]?.at||'');if(sig===lastSig&&el.querySelector('.disprovals'))return;lastSig=sig;
 draw(el,all);
};
})();
