
(function(){
  async function loadIssuesReport(){
    const aside=document.querySelector('.v8-reports aside.v8-col')||document.querySelector('.v8-reports aside'); if(!aside || document.getElementById('v13ReportIssues')) return;
    const card=document.createElement('article'); card.id='v13ReportIssues'; card.className='v13-report-card'; card.innerHTML='<h3>Issues vinculadas</h3><p>Carregando issues de planilhas...</p>'; aside.prepend(card);
    try{ const proj=document.getElementById('reportProject')?.value||''; const url='/api/issues/summary'+(proj?`?projeto=${encodeURIComponent(proj)}`:''); const res=await fetch(url,{credentials:'same-origin'}); const data=await res.json(); const s=data.summary||{}; card.innerHTML=`<h3>Issues vinculadas</h3><p><b>${s.total||0}</b> issues importadas • <b>${s.open_effective||0}</b> abertas/em andamento</p><p><b>${s.critical||0}</b> alta criticidade • <b>${s.bugs||0}</b> bugs • <b>${s.publicacoes_total||0}</b> publicações mapeadas</p><p style="color:#93a4bb">Essas issues entram como risco/pendência no memorial, sem serem somadas como caso de teste.</p>`; }catch(e){ card.innerHTML='<h3>Issues vinculadas</h3><p>Não foi possível carregar issues agora.</p>'; }
  }
  document.addEventListener('DOMContentLoaded',()=>{ loadIssuesReport(); document.getElementById('reportProject')?.addEventListener('change',()=>{ document.getElementById('v13ReportIssues')?.remove(); setTimeout(loadIssuesReport,150); }); });
})();
