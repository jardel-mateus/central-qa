
(function(){
  const $ = (id)=>document.getElementById(id);
  const fmt = (v)=>Number(v||0).toLocaleString('pt-BR');
  let state = null;
  function setText(id,v){ const el=$(id); if(el) el.textContent=v; }
  function pct(v){ return `${Math.round(Number(v||0))}%`; }
  function healthTitle(score){ score=Number(score||0); if(score>=85) return 'Saudável'; if(score>=70) return 'Atenção controlada'; if(score>=50) return 'Risco moderado'; return 'Crítico'; }
  function renderBars(id, data, dangerKeys=[]){
    const el=$(id); if(!el) return; const entries=Object.entries(data||{}).filter(([,v])=>Number(v)>0).slice(0,8); const max=Math.max(1,...entries.map(([,v])=>Number(v||0)));
    el.innerHTML = entries.length ? entries.map(([k,v])=>{ const cls=dangerKeys.some(d=>String(k).toLowerCase().includes(d))?'danger':String(k).toLowerCase().includes('pass')||String(k).toLowerCase().includes('closed')?'ok':''; return `<div class="v13-bar-row"><div class="v13-bar-top"><span>${k}</span><b>${fmt(v)}</b></div><div class="v13-bar-track"><div class="v13-bar-fill ${cls}" style="width:${Math.max(5,Number(v)/max*100)}%"></div></div></div>` }).join('') : '<div class="v13-empty">Sem dados para exibir.</div>';
  }
  function renderActions(actions){ const el=$('v13Actions'); if(!el) return; el.innerHTML=(actions||[]).slice(0,8).map(a=>`<div class="v13-action-item"><span class="v13-chip ${a.prioridade==='alta'?'danger':a.prioridade==='media'?'warn':'ok'}">${a.prioridade||'ação'}</span><b>${a.titulo||'Ação recomendada'}</b><p>${a.descricao||''}</p>${a.url?`<p><a class="v13-link" href="${a.url}">Abrir módulo</a></p>`:''}</div>`).join('') || '<div class="v13-empty">Nenhuma ação crítica no momento.</div>'; }
  function renderList(id, rows, mapper){ const el=$(id); if(!el) return; el.innerHTML=(rows||[]).slice(0,10).map(mapper).join('') || '<div class="v13-empty">Nenhum registro encontrado.</div>'; }
  function projectRows(payload){
    const projects = payload.projects || payload.portfolio || [];
    const issues = (((payload.issues||{}).by_project)||[]).map(p=>({nome:p.projeto, origem:'Issues Planilha', responsavel:'-', status:`${p.open} abertas`, previsao:'-', action:p.critical?`${p.critical} alta criticidade`:'Tratar pendências'}));
    return projects.concat(issues);
  }
  function renderPortfolio(){
    const payload=(state&&state.payload)||{}; const q=($('v13Search')?.value||'').toLowerCase(); const src=$('v13Source')?.value||''; const rows=projectRows(payload).filter(r=>{ const txt=JSON.stringify(r).toLowerCase(); return (!q || txt.includes(q)) && (!src || String(r.origem||r.source||'').includes(src)); }).slice(0,80);
    const el=$('v13Portfolio'); if(!el) return;
    el.innerHTML=rows.length?rows.map(r=>`<tr><td><b>${r.nome||r.projeto||r.name||'-'}</b></td><td>${r.origem||r.source||'-'}</td><td>${r.responsavel||r.owner||'-'}</td><td>${r.status||'-'}</td><td>${r.previsao||r.deadline||'-'}</td><td>${r.action||'Acompanhar'}</td></tr>`).join(''):'<tr><td colspan="6">Nenhum projeto encontrado.</td></tr>';
  }
  async function load(){
    setText('v13Generated','Atualizando...');
    const res=await fetch('/api/v13/dashboard/executivo',{credentials:'same-origin'}); const data=await res.json(); state=data;
    const cards=data.cards||{}; const payload=data.payload||{}; const issues=payload.issues||{};
    setText('v13Generated', data.generated_at ? `Atualizado em ${data.generated_at}` : 'Atualizado');
    setText('v13HealthScore', Math.round(Number(cards.health_score||0))); setText('v13HealthTitle', healthTitle(cards.health_score)); setText('v13HealthText', `${healthTitle(cards.health_score)} • ${pct(cards.execution)} execução`);
    setText('v13RiskTotal', fmt(cards.risk_total)); setText('v13IssuesOpen', fmt(issues.open_effective)); setText('v13Quality', pct(cards.quality)); setText('v13Pubs', fmt(issues.publicacoes_total));
    setText('v13Planner', fmt(cards.planner_total)); setText('v13QaTotal', fmt(cards.qa_total)); setText('v13Execution', pct(cards.execution)); setText('v13QCenter', fmt(cards.qacenter_cases));
    const ring=$('v13HealthRing'); if(ring){ ring.style.background=`conic-gradient(${Number(cards.health_score||0)>=70?'#22c55e':Number(cards.health_score||0)>=50?'#f59e0b':'#ef4444'} ${Number(cards.health_score||0)}%, rgba(255,255,255,.08) 0)`; }
    renderActions(data.actions||[]); renderBars('v13StatusBars', payload.status_counts||{}, ['fail','blocked','falha','bloq']); renderBars('v13IssueBars', {Abertas:issues.open, 'Em andamento':issues.progress, Concluídas:issues.closed, Canceladas:issues.canceled, 'Alta criticidade':issues.critical, Bugs:issues.bugs}, ['abertas','alta','bugs']);
    renderList('v13Modules', payload.module_progress||[], m=>`<div class="v13-list-item"><b>${m.module||m.modulo||'Módulo'}</b><p>${pct(m.progress||m.execution||0)} execução • ${m.fail||m.falhas||0} falha(s)</p></div>`);
    renderList('v13Critical', payload.critical||[], c=>`<div class="v13-list-item"><span class="v13-chip danger">risco ${c.risk_score||''}</span><b>${c.title||c.titulo||c.item||'Item crítico'}</b><p>${c.project||c.projeto||c.projeto_nome||''} • ${c.module||c.camada||''} • ${c.status||c.criticidade||''}</p></div>`);
    renderList('v13Publicacoes', payload.publicacoes && payload.publicacoes.recentes || [], p=>`<div class="v13-list-item"><b>${p.nome_aplicacao||p.repositorio_git||'Aplicação'}</b><p>${p.camada||''} • ${p.categoria||''} • QAS: ${p.data_publi_qas||'-'} • PRD: ${p.data_publi_prd||'-'}</p></div>`);
    renderPortfolio();
  }
  document.addEventListener('DOMContentLoaded',()=>{ $('v13Refresh')?.addEventListener('click', load); $('v13Copy')?.addEventListener('click',()=>{ navigator.clipboard.writeText(state?.executive_text||''); alert('Resumo copiado.'); }); $('v13Search')?.addEventListener('input', renderPortfolio); $('v13Source')?.addEventListener('change', renderPortfolio); load().catch(e=>{ console.error(e); setText('v13Generated','Erro ao carregar dashboard.'); }); });
})();
