
(function(){
  const $=(id)=>document.getElementById(id); const fmt=(v)=>Number(v||0).toLocaleString('pt-BR');
  let issues=[], pubs=[];
  function val(id){return ($(id)?.value||'').trim();}
  function set(id,v){const e=$(id); if(e)e.textContent=v;}
  function cls(bucket){return bucket==='closed'?'issues-status-closed':bucket==='progress'?'issues-status-progress':bucket==='canceled'?'':'issues-status-open';}
  function apply(){
    const proj=val('issuesFiltroProjeto').toLowerCase(), st=val('issuesFiltroStatus'), crit=val('issuesFiltroCrit').toLowerCase(), q=val('issuesFiltroBusca').toLowerCase();
    const rows=issues.filter(r=>(!proj||String(r.projeto_nome||'').toLowerCase().includes(proj))&&(!st||r.issue_status_bucket===st)&&(!crit||String(r.criticidade||'').toLowerCase().includes(crit))&&(!q||JSON.stringify(r).toLowerCase().includes(q)));
    const tbody=$('issuesRows'); if(tbody) tbody.innerHTML=rows.length?rows.slice(0,500).map(r=>`<tr><td><b>${r.criticidade||'-'}</b></td><td class="${cls(r.issue_status_bucket)}">${r.kanban||r.status_issue||r.issue_status_bucket||'-'}</td><td>${r.projeto_nome||'-'}</td><td>${r.fase||'-'} / ${r.camada||'-'}</td><td><b>${r.item||'-'}</b><div style="color:#93a4bb;max-width:420px;white-space:normal">${r.descricao||''}</div></td><td>${r.classificacao_issue||'-'}</td><td>${r.responsavel_task||'-'}</td></tr>`).join(''):'<tr><td colspan="7">Nenhuma issue encontrada.</td></tr>';
    set('issuesCount', `${fmt(rows.length)} registros`);
    const pubT=$('pubRows'); if(pubT) pubT.innerHTML=pubs.length?pubs.slice(0,200).map(p=>`<tr><td><b>${p.nome_aplicacao||p.repositorio_git||'-'}</b><div style="color:#93a4bb">${p.projeto_nome||''}</div></td><td>${p.camada||'-'}</td><td>${p.data_publi_qas||p.publi_qas||'-'}</td><td>${p.data_publi_prd||p.publi_prd||'-'}</td><td>${p.tipo_publicacao||'-'}<br>${p.tag_git_prd||''}</td></tr>`).join(''):'<tr><td colspan="5">Nenhum plano importado.</td></tr>';
  }
  window.carregarIssuesV13=async function(){
    const res=await fetch('/api/issues/summary',{credentials:'same-origin'}); const data=await res.json();
    issues=data.samples||[]; pubs=data.publicacoes||[]; const s=data.summary||{};
    set('issuesTotal',fmt(s.total)); set('issuesOpen',fmt(s.open_effective)); set('issuesCritical',fmt(s.critical)); set('issuesBugs',fmt(s.bugs)); set('issuesPubs',fmt(s.publicacoes_total));
    apply();
  }
  async function carregarProjetosSelect(){
    const sel=$('issuesProjetoSelect'); if(!sel) return;
    try{ const res=await fetch('/api/projetos/catalogo',{credentials:'same-origin'}); const data=await res.json(); const projetos=(data.projetos||[]).map(p=>p.nome||p.projeto||p.name||p).filter(Boolean); sel.innerHTML='<option value="">Detectar pelo nome do arquivo</option>'+[...new Set(projetos)].sort().map(p=>`<option>${p}</option>`).join(''); }catch(e){}
  }
  window.abrirModalIssues=async function(){ await carregarProjetosSelect(); $('modalIssues')?.classList.add('active'); }
  window.fecharModalIssues=function(){ $('modalIssues')?.classList.remove('active'); }
  window.abrirHistoricoImportsV13=async function(){ const m=$('modalIssuesImports'); if(m)m.classList.add('active'); const box=$('issuesImportsList'); if(box)box.textContent='Carregando...'; const res=await fetch('/api/issues/imports',{credentials:'same-origin'}); const data=await res.json(); if(box) box.innerHTML=(data.imports||[]).map(i=>`<div class="issues-import-row"><div><b>${i.arquivo||'Arquivo'}</b><div style="color:#93a4bb">${i.projeto_nome||'-'} • ${i.total_issues||0} issues • ${i.total_publicacoes||0} publicações • ${i.imported_at||''}</div></div><button class="issues-btn ghost" onclick="removerImportV13(${i.id})">Remover</button></div>`).join('')||'Nenhuma importação.'; }
  window.fecharHistoricoImportsV13=function(){ $('modalIssuesImports')?.classList.remove('active'); }
  window.removerImportV13=async function(id){ if(!confirm('Remover esta importação e seus registros de issues/publicação?')) return; const res=await fetch(`/api/issues/imports/${id}/delete`,{method:'POST',credentials:'same-origin'}); if(!res.ok){alert('Erro ao remover.'); return;} await carregarIssuesV13(); await abrirHistoricoImportsV13(); }
  document.addEventListener('DOMContentLoaded',()=>{
    ['issuesFiltroProjeto','issuesFiltroStatus','issuesFiltroCrit','issuesFiltroBusca'].forEach(id=>$(id)?.addEventListener(id.includes('Busca')?'input':'change',apply));
    $('formIssuesImport')?.addEventListener('submit',async e=>{e.preventDefault(); const fd=new FormData(e.target); const res=await fetch('/api/issues/importar',{method:'POST',body:fd,credentials:'same-origin'}); const data=await res.json().catch(()=>({})); if(!res.ok||!data.ok){alert(data.error||'Erro ao importar planilha.'); return;} fecharModalIssues(); e.target.reset(); await carregarIssuesV13(); alert(`Importado: ${data.issues||0} issues e ${data.publicacoes||0} publicações.`);});
    $('modalIssues')?.addEventListener('click',e=>{if(e.target.id==='modalIssues')fecharModalIssues();}); $('modalIssuesImports')?.addEventListener('click',e=>{if(e.target.id==='modalIssuesImports')fecharHistoricoImportsV13();});
    carregarIssuesV13().catch(()=>{});
  });
})();
