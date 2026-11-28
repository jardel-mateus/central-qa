(function(){
  const $=id=>document.getElementById(id); const esc=v=>window.CentralQAV9?.esc?window.CentralQAV9.esc(v):String(v??'');
  async function loadActions(){
    const box=$('v9Actions'); if(!box) return;
    try{ const r=await fetch('/api/v9/dashboard/action-center'); const d=await r.json(); if(!r.ok) throw new Error(d.error||'Erro');
      $('v9ActionGenerated').textContent='Atualizado em '+(d.signals?.gerado_em||'');
      box.innerHTML=(d.actions||[]).map(a=>`<div class="v9-action"><i class="v9-priority ${esc(a.prioridade)}"></i><div><strong>${esc(a.titulo)}</strong><small>${esc(a.descricao)}</small></div><a href="${esc(a.url||'#')}">${esc(a.acao||'Abrir')}</a></div>`).join('') || '<div class="v8-empty">Sem ações automáticas.</div>';
    }catch(e){ box.innerHTML='<div class="v8-empty">Não foi possível carregar ações: '+esc(e.message||e)+'</div>'; }
  }
  function copyExecutive(){
    const text=[
      'Central QA — Resumo Executivo',
      'Saúde: '+($('dashHealthScore')?.textContent||''),
      'Projetos Planner: '+($('kPlanner')?.textContent||''),
      'Escopo QA: '+($('kQaTotal')?.textContent||''),
      'Execução: '+($('kExecution')?.textContent||''),
      'Qualidade: '+($('kQuality')?.textContent||''),
      'Riscos QA: '+($('kRisk')?.textContent||''),
      'Atrasados: '+($('kLate')?.textContent||''),
      '',
      'Ações recomendadas:',
      ...Array.from(document.querySelectorAll('.v9-action')).slice(0,6).map(x=>'- '+x.innerText.replace(/\s+/g,' '))
    ].join('\n');
    navigator.clipboard?.writeText(text); window.CentralQAV9?.toast?.('Resumo executivo copiado.');
  }
  document.addEventListener('DOMContentLoaded',()=>{ setTimeout(loadActions,600); $('btnRefreshDash')?.addEventListener('click',()=>setTimeout(loadActions,700)); $('btnCopyExecutive')?.addEventListener('click',copyExecutive); });
})();
