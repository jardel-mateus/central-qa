(function(){
  const $ = (id)=>document.getElementById(id);
  const esc = (v)=>String(v ?? '').replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const pct = (v)=>`${Number(v||0).toFixed(1).replace('.0','')}%`;
  let dataCache=null, statusChart=null, trendChart=null;
  function pill(status){ const s=String(status||'').toLowerCase(); let cls='info'; if(s.includes('aprov')||s.includes('pass')) cls='pass'; else if(s.includes('falh')||s.includes('fail')) cls='fail'; else if(s.includes('bloq')||s.includes('block')||s.includes('ret')) cls='warn'; return `<span class="v8-pill ${cls}">${esc(status||'Sem status')}</span>`; }
  function health(score){ if(score>=85) return ['Saudável','Boa previsibilidade e baixo risco aparente.']; if(score>=65) return ['Atenção controlada','Existem pontos de atenção, mas ainda administráveis.']; if(score>=40) return ['Risco moderado','Falhas, bloqueios ou atrasos precisam de ação rápida.']; return ['Crítico','Risco alto para a entrega. Priorize correção, reteste e alinhamento.']; }
  async function load(){
    $('btnRefreshDash').disabled=true;
    try{
      const r = await fetch('/api/v8/dashboard/strong');
      const d = await r.json();
      if(!r.ok) throw new Error(d.error||'Erro ao carregar dashboard');
      dataCache=d; render(d);
    }catch(e){
      document.querySelector('.v8-dashboard').insertAdjacentHTML('afterbegin', `<div class="v8-empty">Não foi possível carregar o dashboard: ${esc(e.message||e)}</div>`);
    }finally{$('btnRefreshDash').disabled=false;}
  }
  function render(d){
    const c=d.cards||{};
    $('kPlanner').textContent=c.planner_total||0; $('kQaTotal').textContent=c.qa_total||0; $('kExecution').textContent=pct(c.execution); $('kQuality').textContent=pct(c.quality); $('kRisk').textContent=c.risk_total||0; $('kLate').textContent=c.atrasados||0; $('kQCenter').textContent=c.qacenter_cases||0; $('kRuns').textContent=c.qacenter_runs||0; $('dashHealthScore').textContent=pct(c.health_score); const [t,txt]=health(Number(c.health_score||0)); $('dashHealthTitle').textContent=t; $('dashHealthText').textContent=txt; $('dashGenerated').textContent='Atualizado em '+(d.generated_at||'');
    renderStatus(d.status_counts||{}); renderTrend(d.trend||[]); renderModules(d.module_progress||[]); renderOwners(d.responsaveis||[]); renderCritical(d.critical||[]); renderPortfolio();
  }
  function renderStatus(s){
    const labels=['Pass','Falhas','Bloqueados','Reteste','Em execução','Não iniciados']; const vals=[s.pass||0,s.fail||0,s.blocked||0,s.retest||0,s.exec||0,s.untested||0];
    if(statusChart) statusChart.destroy(); statusChart = new Chart($('chartDashStatus'), {type:'doughnut',data:{labels,datasets:[{data:vals}]},options:{responsive:true,maintainAspectRatio:false,plugins:{legend:{position:'bottom',labels:{color:'#cbd5e1'}}}}});
  }
  function renderTrend(rows){
    const labels=rows.map(x=>x.periodo); const total=rows.map(x=>x.total||0); const risk=rows.map(x=>(x.fail||0)+(x.blocked||0)+(x.retest||0));
    if(trendChart) trendChart.destroy(); trendChart = new Chart($('chartDashTrend'), {type:'line',data:{labels,datasets:[{label:'Total',data:total,tension:.35},{label:'Risco',data:risk,tension:.35}]},options:{responsive:true,maintainAspectRatio:false,plugins:{legend:{labels:{color:'#cbd5e1'}}},scales:{x:{ticks:{color:'#94a3b8'},grid:{color:'rgba(148,163,184,.12)'}},y:{ticks:{color:'#94a3b8'},grid:{color:'rgba(148,163,184,.12)'}}}}});
  }
  function renderModules(rows){
    $('dashModules').innerHTML = rows.length ? rows.map(m=>`<div class="v8-list-row"><div style="min-width:0"><strong>${esc(m.modulo)}</strong><small>${m.total||0} registros · ${m.fail||0} falhas · ${pct(m.failure_rate)}</small><div class="v8-progress"><i style="width:${Math.max(0,Math.min(100,Number(m.concluded_pct||0)))}%"></i></div></div><span class="v8-pill ${Number(m.failure_rate||0)>20?'fail':'info'}">${pct(m.concluded_pct)}</span></div>`).join('') : '<div class="v8-empty">Sem dados por módulo.</div>';
  }
  function renderOwners(rows){
    $('dashOwners').innerHTML = rows.length ? rows.map(r=>`<div class="v8-list-row"><div><strong>${esc(r.nome)}</strong><small>itens no planejamento</small></div><span class="v8-pill info">${r.total}</span></div>`).join('') : '<div class="v8-empty">Sem responsáveis no Planner.</div>';
  }
  function renderCritical(rows){
    $('dashCritical').innerHTML = rows.length ? rows.map(r=>`<div class="v8-critical-item"><strong>${esc(r.id_ct)} · ${esc(r.titulo||'Sem título')}</strong><small>${esc(r.projeto||'Sem projeto')} · ${esc(r.modulo||'Sem módulo')}</small><br><span>${esc(r.status)} · ${esc(r.executor||'Sem executor')} · ${esc(r.data||'')}</span></div>`).join('') : '<div class="v8-empty">Nenhum item crítico encontrado.</div>';
  }
  function renderPortfolio(){
    const rows=(dataCache?.portfolio||[]); const q=($('dashSearch').value||'').toLowerCase(); const src=$('dashSource').value||'';
    const filtered=rows.filter(r=>(!src||r.origem===src) && (!q || [r.nome,r.origem,r.responsavel,r.status,r.tipo,r.data_final].join(' ').toLowerCase().includes(q)));
    $('dashPortfolio').innerHTML = filtered.length ? filtered.slice(0,120).map(r=>`<tr><td><b>${esc(r.nome)}</b><br><small>${esc(r.observacoes||'')}</small></td><td>${esc(r.origem)}</td><td>${esc(r.responsavel)}</td><td>${pill(r.status)}</td><td>${esc(r.tipo)}</td><td>${esc(r.data_final)}</td></tr>`).join('') : '<tr><td colspan="6">Nenhum projeto encontrado com os filtros.</td></tr>';
  }
  $('btnRefreshDash')?.addEventListener('click',load); $('dashSearch')?.addEventListener('input',renderPortfolio); $('dashSource')?.addEventListener('change',renderPortfolio); document.addEventListener('DOMContentLoaded',load);
})();
