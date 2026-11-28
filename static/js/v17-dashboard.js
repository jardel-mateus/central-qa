(function(){
  const $ = id => document.getElementById(id);
  let state = null;
  const esc = s => String(s ?? '').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
  const num = v => Number(v||0);
  async function fetchJSON(url){ const r=await fetch(url,{credentials:'same-origin'}); if(!r.ok) throw new Error(url+' '+r.status); return await r.json(); }
  function setText(id, txt){ const el=$(id); if(el) el.textContent=txt; }
  function toast(msg){ let t=document.createElement('div'); t.className='v17-toast'; t.textContent=msg; document.body.appendChild(t); setTimeout(()=>t.remove(),2600); }
  function pct(v){ return Math.round(Math.max(0, Math.min(100, num(v)))); }
  function statusLabel(k){ return ({pass:'Aprovados',fail:'Falhas',blocked:'Bloqueados',retest:'Reteste',exec:'Em execução',untested:'Não iniciados',pending:'Pendentes'})[k] || k; }
  function copyText(txt){ const v=txt||montarResumo(); navigator.clipboard?.writeText(v).then(()=>toast('Resumo copiado.')).catch(()=>{ const ta=document.createElement('textarea'); ta.value=v; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); toast('Resumo copiado.'); }); }
  function montarResumo(){ if(!state) return 'Dashboard ainda não carregado.'; const c=state.cards||{}, h=state.health||{}, rm=state.responsaveis_meta||{}, mm=state.module_progress_meta||{}; return `Central QA - Resumo executivo\nAtualizado em: ${state.generated_at||''}\nSaúde geral: ${h.score||0}% (${h.label||''})\nExecução: ${c.execution||0}%\nQualidade: ${c.quality||0}%\nRiscos QA + issues: ${c.risk_total||0}\nIssues abertas: ${c.issues_open||0}\nPublicações: ${c.publicacoes_total||0}\nDemandas ativas consideradas na carga: ${rm.ativos_total||0}\nDemandas ativas sem responsável: ${rm.sem_responsavel||0}\nItens sem módulo informado: ${mm.sem_modulo_total||0}`; }

  function renderCards(d){
    const c=d.cards||{}, h=d.health||{};
    setText('v17Generated','Atualizado em '+(d.generated_at||'--'));
    setText('v17HealthLabel',h.label||'Saúde em análise');
    setText('v17HealthScore',Math.round(num(h.score)));
    setText('v17HealthTitle',h.label||'Saúde em análise');
    setText('v17Execution',pct(c.execution)+'%');
    setText('v17Quality',pct(c.quality)+'%');
    setText('v17Risks',c.risk_total||0);
    setText('v17Issues',c.issues_open||0);
    setText('v17Planner',c.planner_total||0);
    setText('v17QaTotal',c.qa_total||0);
    setText('v17QCases',c.qacenter_cases||0);
    setText('v17Pubs',c.publicacoes_total||0);
    $('v17HealthRing')?.style.setProperty('--p', pct(h.score)+'%');
  }
  function renderAttention(items){
    const box=$('v17AttentionList'); if(!box) return; box.innerHTML='';
    (items||[]).slice(0,6).forEach(a=>{ const pri=String(a.priority||'Baixa').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,''); const div=document.createElement('div'); div.className='v17-action'; div.innerHTML=`<span class="v17-priority ${pri}">${esc(a.priority||'Baixa')}</span><div><h3>${esc(a.title||'')}</h3><p>${esc(a.detail||'')}</p><a class="v17-link" href="${esc(a.url||'#')}">Abrir</a></div>`; box.appendChild(div); });
    if(!box.children.length) box.innerHTML='<div class="v17-empty">Nenhuma ação necessária agora.</div>';
  }
  function renderStatusVisual(sc){
    const box=$('v17StatusVisual'); if(!box) return; box.innerHTML='';
    const entries=Object.entries(sc||{}).filter(([k,v])=>num(v)>0);
    const total=entries.reduce((s,[,v])=>s+num(v),0);
    if(!total){ box.innerHTML='<div class="v17-empty">Sem execução importada ainda.</div>'; return; }
    const pass=num(sc.pass), fail=num(sc.fail)+num(sc.blocked)+num(sc.retest), exec=num(sc.exec), untested=num(sc.untested);
    const passPct=Math.round((pass/total)*100);
    box.innerHTML=`<div class="v17-donut-row"><div class="v17-mini-ring" style="--p:${passPct}%"><strong>${passPct}</strong><small>% OK</small></div><div class="v17-status-summary"><strong>${total}</strong><span>itens acompanhados</span><p>${pass} aprovados · ${fail} com falha/bloqueio/reteste · ${exec} em execução · ${untested} não iniciados</p></div></div><div class="v17-status-bars"></div>`;
    const bars=box.querySelector('.v17-status-bars');
    entries.slice(0,8).forEach(([k,v])=>{ const p=Math.round((num(v)/total)*100); const row=document.createElement('div'); row.className='v17-bar-row'; row.innerHTML=`<div><strong>${esc(statusLabel(k))}</strong><small>${v} item(ns)</small></div><span>${p}%</span><i><b style="width:${p}%"></b></i>`; bars.appendChild(row); });
  }
  function renderOwnerVisual(rows){
    const box=$('v17OwnerVisual'); if(!box) return; box.innerHTML='';
    const meta=state?.responsaveis_meta||{};
    const list=(rows||[]).filter(r=>num(r.total)>0).slice(0,8);
    const max=Math.max(1,...list.map(r=>num(r.total)));
    const head=document.createElement('div');
    head.className='v18-owner-context';
    head.innerHTML=`<strong>${num(meta.ativos_total)} demanda(s) ativa(s)</strong><span>${esc(meta.criterio||'Carga calculada por demandas ativas do Planner.')}</span>`;
    box.appendChild(head);
    if(num(meta.sem_responsavel)>0){
      const warn=document.createElement('div');
      warn.className='v18-owner-warning';
      warn.innerHTML=`⚠️ ${num(meta.sem_responsavel)} demanda(s) ativa(s) sem responsável. Isso é pendência de cadastro, não carga de pessoa.`;
      box.appendChild(warn);
    }
    if(!list.length){
      const empty=document.createElement('div');
      empty.className='v17-empty';
      empty.textContent='Nenhum responsável com demanda ativa no critério atual.';
      box.appendChild(empty);
      return;
    }
    list.forEach(r=>{
      const total=num(r.total);
      const p=Math.max(4, Math.min(100, Math.round((total/max)*100)));
      const share=meta.ativos_total ? Math.round((total/meta.ativos_total)*100) : 0;
      const row=document.createElement('div');
      row.className='v17-owner-row v18-owner-row';
      row.innerHTML=`<div class="v17-owner-top"><strong title="${esc(r.nome||r.responsavel||'')}">${esc(r.nome||r.responsavel||'Sem responsável')}</strong><span>${total}</span></div><i><b style="width:${p}%"></b></i><small>${share}% das demandas ativas atribuídas</small>`;
      box.appendChild(row);
    });
  }
  function renderModules(rows){
    const box=$('v17Modules'); if(!box) return; box.innerHTML='';
    const meta=state?.module_progress_meta||{};
    if(num(meta.sem_modulo_total)>0){
      const warn=document.createElement('div');
      warn.className='v18-module-warning';
      warn.innerHTML=`ℹ️ ${num(meta.sem_modulo_total)} item(ns) estão sem módulo informado e não entram neste ranking.`;
      box.appendChild(warn);
    }
    (rows||[]).slice(0,8).forEach(r=>{
      const total=num(r.total||r.count), pass=num(r.pass||r.aprovado), p=total?Math.round((pass/total)*100):0;
      const div=document.createElement('div');
      div.className='v17-list-item';
      div.innerHTML=`<strong>${esc(r.modulo||r.module||r.nome||'Módulo')}</strong><p>${total} item(ns) acompanhados · ${p}% aprovação</p><div class="v17-progress"><i style="width:${Math.max(3,p)}%"></i></div>`;
      box.appendChild(div);
    });
    if(!box.children.length) box.innerHTML='<div class="v17-empty">Sem módulos informados nos dados. Preencha módulo/área nos casos ou issues para este gráfico fazer sentido.</div>';
  }
  function renderPortfolio(){
    const tbody=$('v17Portfolio'); if(!tbody||!state) return; const q=($('v17Search')?.value||'').toLowerCase(); const f=$('v17RiskFilter')?.value||'';
    let rows=(state.portfolio||[]).filter(r=>{ const s=JSON.stringify(r).toLowerCase(); if(q&&!s.includes(q)) return false; const st=String(r.status||'').toLowerCase(); const obs=String(r.observacoes||'').toLowerCase(); if(f==='execucao'&&!/(exec|andamento|teste|valid)/.test(st)) return false; if(f==='concluido'&&!/(conclu|finaliz|ok|aprov)/.test(st)) return false; if(f==='risco'&&!/(atras|falha|bloq|pend|reprov|risco)/.test(st+' '+obs)) return false; return true; }).slice(0,80);
    tbody.innerHTML=''; rows.forEach(r=>{ const tr=document.createElement('tr'); tr.innerHTML=`<td><strong>${esc(r.nome||'Sem nome')}</strong><br><small>${esc(String(r.observacoes||'').slice(0,130))}</small></td><td><span class="v17-badge">${esc(r.origem||'Planner')}</span></td><td>${esc(r.responsavel||'Sem responsável')}</td><td>${esc(r.status||'Sem status')}</td><td>${esc(r.data_final||'-')}</td><td><a class="v17-link" href="/relatorios">Relatório</a></td>`; tbody.appendChild(tr); });
    if(!rows.length) tbody.innerHTML='<tr><td colspan="6">Nenhum projeto encontrado com os filtros.</td></tr>';
  }
  function renderCritical(rows){ const box=$('v17Critical'); if(!box) return; box.innerHTML=''; (rows||[]).slice(0,10).forEach(r=>{ const div=document.createElement('div'); div.className='v17-list-item'; div.innerHTML=`<strong>${esc(r.titulo||r.item||r.projeto||'Item crítico')}</strong><p>${esc(r.status||r.criticidade||'')} · ${esc(r.projeto||r.projeto_nome||'')} · ${esc(r.modulo||r.camada||'')}</p>`; box.appendChild(div); }); if(!box.children.length) box.innerHTML='<div class="v17-empty">Nenhum item crítico carregado.</div>'; }
  function renderPublicacoes(pub){ const box=$('v17Publicacoes'); if(!box) return; const rows=(pub&&pub.recentes)||[]; box.innerHTML=''; rows.slice(0,10).forEach(p=>{ const div=document.createElement('div'); div.className='v17-list-item'; div.innerHTML=`<strong>${esc(p.nome_aplicacao||p.repositorio_git||'Publicação')}</strong><p>${esc(p.camada||'')} · ${esc(p.categoria||'')} · TAG: ${esc(p.tag_git_prd||p.tag_git_qas||'-')}</p>`; box.appendChild(div); }); if(!box.children.length) box.innerHTML='<div class="v17-empty">Nenhuma publicação importada.</div>'; }
  async function load(){ try{ const d=await fetchJSON('/api/v16/dashboard/final'); state=d; renderCards(d); renderAttention(d.attention); renderStatusVisual(d.status_counts); renderOwnerVisual(d.responsaveis); renderModules(d.module_progress); renderPortfolio(); renderCritical(d.critical); renderPublicacoes(d.publicacoes); }catch(e){ console.error(e); toast('Não consegui carregar o dashboard.'); } }
  document.addEventListener('DOMContentLoaded',()=>{ $('v17Refresh')?.addEventListener('click',load); $('v17Copy')?.addEventListener('click',()=>copyText(state?.executive_text)); $('v17Search')?.addEventListener('input',renderPortfolio); $('v17RiskFilter')?.addEventListener('change',renderPortfolio); load(); });
})();
