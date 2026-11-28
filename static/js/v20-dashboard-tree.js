
(function(){
  const $=id=>document.getElementById(id);
  const esc=s=>String(s??'').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
  const num=v=>Number(v||0);
  let state={access:{tabs:{qa:true,projetos:true,glpi:true,glpi_config:false}},qa:null,projetos:null,glpi:null,glpiConfig:null,tab:(location.hash||'#qa').replace('#','')||'qa'};
  async function get(url){const r=await fetch(url,{credentials:'same-origin'});let d={};try{d=await r.json()}catch(e){}if(!r.ok)throw new Error(d.error||d.detail||url+' '+r.status);return d}
  async function postJSON(url,body){const r=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body||{}),credentials:'same-origin'});let d={};try{d=await r.json()}catch(e){}if(!r.ok)throw new Error(d.error||d.detail||'Erro');return d}
  async function postForm(url,body){const r=await fetch(url,{method:'POST',body,credentials:'same-origin'});let d={};try{d=await r.json()}catch(e){}if(!r.ok)throw new Error(d.error||d.detail||'Erro');return d}
  function toast(msg,type='info'){let t=document.createElement('div');t.className='v17-toast '+type;t.textContent=msg;document.body.appendChild(t);setTimeout(()=>t.remove(),3600)}
  function kpi(label,value,small,cls=''){return `<article class="v19-kpi ${cls}"><span>${esc(label)}</span><strong>${esc(value)}</strong><small>${esc(small||'')}</small></article>`}
  function row(label,total,max,sub=''){const p=max?Math.round((num(total)/max)*100):0;return `<div class="v19-row"><div class="v19-row-top"><strong title="${esc(label)}">${esc(label)}</strong><span class="v19-badge">${esc(total)}</span></div>${sub?`<p>${esc(sub)}</p>`:''}<div class="v19-bar"><i style="width:${Math.max(3,p)}%"></i></div></div>`}
  function statusLabel(k){return ({pass:'Aprovados',fail:'Falhas',blocked:'Bloqueados',retest:'Reteste',exec:'Em execução',untested:'Não iniciados',pending:'Pendentes',novo:'Novo',andamento:'Em atendimento',pendente:'Pendente',resolvido:'Resolvido',fechado:'Fechado',outros:'Outros'})[k]||k}

  function normalizeTab(tab){return ['qa','projetos','glpi'].includes(tab)?tab:'qa'}
  function setupTabs(){
    const allowed=state.access.tabs||{};
    document.querySelectorAll('#v19Tabs button').forEach(btn=>{const tab=btn.dataset.tab;if(allowed[tab]===false){btn.remove();return;}btn.addEventListener('click',()=>setTab(tab,true));});
    const first=document.querySelector('#v19Tabs button');
    if(!first){document.querySelector('.v20-dashboard').innerHTML='<div class="v19-empty">Você não tem acesso às abas do dashboard. Solicite liberação em Perfis e Usuários.</div>';return;}
    if(allowed[state.tab]===false) state.tab=first.dataset.tab;
    setTab(state.tab,false);
  }
  function setTab(tab,push=true){
    tab=normalizeTab(tab); state.tab=tab;
    document.querySelectorAll('#v19Tabs button').forEach(b=>b.classList.toggle('active',b.dataset.tab===tab));
    document.querySelectorAll('.v19-tab').forEach(s=>s.classList.toggle('active',s.id==='tab-'+tab));
    document.querySelectorAll('[data-dashboard-tab]').forEach(a=>a.classList.toggle('is-active',a.dataset.dashboardTab===tab));
    if(push && location.hash.replace('#','')!==tab) history.replaceState(null,'','#'+tab);
    loadTab(tab);
  }
  window.addEventListener('hashchange',()=>setTab((location.hash||'#qa').replace('#',''),false));
  async function loadTab(tab){try{if(tab==='qa'&&!state.qa){state.qa=await get('/api/v19/dashboard/qa');renderQA()}if(tab==='projetos'&&!state.projetos){state.projetos=await get('/api/v19/dashboard/projetos');renderProjetos()}if(tab==='glpi'&&!state.glpi){await loadGlpi()}}catch(e){toast(e.message,'error')}}

  function renderQA(){const d=state.qa||{},c=d.cards||{};$('qaKpis').innerHTML=[kpi('Casos QA',c.qa_total||0,'base de execução'),kpi('Execução',(c.execution||0)+'%','testes executados','ok'),kpi('Qualidade',(c.quality||0)+'%','aprovação','ok'),kpi('Riscos QA',c.risk_total||0,'falha/bloqueio/reteste','danger'),kpi('Issues abertas',c.issues_open||0,'issues vinculadas','warn'),kpi('QA Center',c.qacenter_cases||0,'casos cadastrados')].join('');const st=d.status_counts||{};const max=Math.max(1,...Object.values(st).map(num));$('qaStatus').innerHTML=Object.entries(st).filter(([,v])=>num(v)>0).map(([k,v])=>row(statusLabel(k),v,max)).join('')||'<div class="v19-empty">Sem status de teste.</div>';const mods=d.module_progress||[];const mm=d.module_progress_meta||{};let html=mm.sem_modulo_total?`<div class="v19-row v20-warning-row"><strong>Itens sem módulo informado</strong><p>${mm.sem_modulo_total} item(ns) ficam fora do ranking para não distorcer o indicador.</p></div>`:'';const mmax=Math.max(1,...mods.map(m=>num(m.total||m.count)));html+=mods.map(m=>row(m.modulo||m.module||'Módulo',m.total||m.count||0,mmax,((m.pass||m.aprovado||0)+' aprovado(s)'))).join('');$('qaModules').innerHTML=html||'<div class="v19-empty">Sem módulos informados.</div>';const crit=d.critical||[];$('qaCritical').innerHTML=crit.slice(0,12).map(x=>`<div class="v19-row"><strong>${esc(x.titulo||x.item||'Item crítico')}</strong><p>${esc(x.status||'')} · ${esc(x.projeto||'')} · ${esc(x.modulo||'')}</p></div>`).join('')||'<div class="v19-empty">Nenhum risco crítico carregado.</div>'}

  function renderProjetos(){const d=state.projetos||{},c=d.cards||{};$('projetosKpis').innerHTML=[kpi('Total no Planner',c.total||0,'demandas/projetos'),kpi('Ativos',c.ativos||0,'critério da alocação','ok'),kpi('Atrasados',c.atrasados||0,'ativos com data vencida','danger'),kpi('Sem responsável',c.sem_responsavel||0,'pendência de cadastro','warn'),kpi('Responsáveis',c.responsaveis||0,'pessoas no planner')].join('');renderTree();const owners=d.responsaveis||[];const omax=Math.max(1,...owners.map(o=>num(o.total)));$('projectOwners').innerHTML=owners.map(o=>row(o.nome,o.total,omax)).join('')||'<div class="v19-empty">Sem responsáveis.</div>';const sts=d.status_counts||[];const smax=Math.max(1,...sts.map(s=>num(s.total)));$('projectStatus').innerHTML=sts.map(s=>row(s.status,s.total,smax)).join('')||'<div class="v19-empty">Sem status.</div>'}
  function renderTree(){const d=state.projetos||{},q=($('treeSearch')?.value||'').toLowerCase();let html='';(d.tree||[]).forEach(st=>{let owners='';(st.responsaveis||[]).forEach(o=>{let projects=(o.projetos||[]).filter(p=>!q||JSON.stringify(p).toLowerCase().includes(q)||String(st.status).toLowerCase().includes(q)||String(o.responsavel).toLowerCase().includes(q));if(!projects.length)return;owners+=`<details class="owner" open><summary><span>👤 ${esc(o.responsavel)}</span><b>${projects.length}</b></summary>${projects.map(p=>`<div class="v19-project"><b>${esc(p.nome)}</b><p>${esc(p.status)} · ${esc(p.data_final||'sem previsão')} · ${esc(p.tipo||'')}</p></div>`).join('')}</details>`});if(owners)html+=`<details open><summary><span>📌 ${esc(st.status)}</span><b>${esc(st.total)}</b></summary>${owners}</details>`});$('plannerTree').innerHTML=html||'<div class="v19-empty">Nenhum projeto encontrado na árvore.</div>'}

  function fillGlpiConfig(){const c=state.glpiConfig||{};$('glpiUrl')&&( $('glpiUrl').value=c.glpi_url||'' );$('glpiSourceUrl')&&( $('glpiSourceUrl').value=c.source_query_url||'' );$('glpiUsername')&&( $('glpiUsername').value=c.username||'' );$('glpiPassword')&&( $('glpiPassword').placeholder=c.has_password?'senha salva; deixe vazio para manter':'senha do GLPI' );updateGlpiConfigStatus(c)}
  function updateGlpiConfigStatus(c){const el=$('glpiConfigStatus');if(!el)return;let txt='Sem sincronização ainda.';if(c?.last_sync_at)txt=`Última sincronização: ${c.last_sync_at} · ${c.last_sync_status||''} · ${c.last_sync_message||''}`;else if(c?.has_password||c?.username)txt='Configuração salva. Pronto para sincronizar.';el.textContent=txt}
  async function loadGlpiConfig(){if(!state.access.tabs?.glpi_config)return;try{const d=await get('/api/v20/glpi/config');state.glpiConfig=d.config||{};fillGlpiConfig();$('glpiConfigPanel')?.classList.remove('hidden');$('glpiImportForm')?.classList.remove('hidden')}catch(e){console.warn(e)}}
  async function saveGlpiConfig(){try{const body={glpi_url:$('glpiUrl')?.value||'',source_query_url:$('glpiSourceUrl')?.value||'',username:$('glpiUsername')?.value||'',password:$('glpiPassword')?.value||''};const d=await postJSON('/api/v20/glpi/config',body);state.glpiConfig=d.config||{};if($('glpiPassword'))$('glpiPassword').value='';fillGlpiConfig();toast('Configuração GLPI salva.')}catch(e){toast(e.message,'error')}}
  async function syncGlpi(){try{const btn=$('syncGlpi');if(btn){btn.disabled=true;btn.textContent='Sincronizando...'}await saveGlpiConfig();const d=await postJSON('/api/v20/glpi/sync',{});state.glpiConfig=d.config||state.glpiConfig;updateGlpiConfigStatus(state.glpiConfig);toast(d.result?.message||'Chamados atualizados.');state.glpi=null;await loadGlpi()}catch(e){toast(e.message,'error')}finally{const btn=$('syncGlpi');if(btn){btn.disabled=false;btn.textContent='🔄 Buscar chamados no GLPI'}}}

  async function loadGlpi(){const p=new URLSearchParams();p.set('days',$('glpiDays')?.value||'30');if($('glpiOnlyOpen')?.checked)p.set('only_open','1');if($('glpiSearch')?.value)p.set('search',$('glpiSearch').value);state.glpi=await get('/api/v19/dashboard/glpi?'+p.toString());renderGlpi()}
  function renderGlpi(){const d=state.glpi||{},c=d.cards||{};$('glpiKpis').innerHTML=[kpi('Chamados',c.total||0,'período filtrado'),kpi('Abertos',c.abertos||0,'não resolvidos','warn'),kpi('Em atendimento',c.em_atendimento||0,'andamento'),kpi('Pendentes',c.pendentes||0,'aguardando','danger'),kpi('Resolvidos',c.resolvidos||0,'fechados/solucionados','ok'),kpi('Lead mediano',c.lead_medio?c.lead_medio+'h':'--','resolução')].join('');const st=d.status_buckets||[],sys=d.systems||[],tech=d.top_technicians||[];const sm=Math.max(1,...st.map(x=>num(x.total))),ym=Math.max(1,...sys.map(x=>num(x.total))),tm=Math.max(1,...tech.map(x=>num(x.total)));$('glpiStatus').innerHTML=st.map(x=>row(statusLabel(x.status_bucket),x.total,sm)).join('')||'<div class="v19-empty">Sem chamados importados.</div>';$('glpiSystems').innerHTML=sys.map(x=>row(x.system_name,x.total,ym)).join('')||'<div class="v19-empty">Sem sistemas.</div>';$('glpiTechs').innerHTML=tech.map(x=>row(x.technician_clean,x.total,tm)).join('')||'<div class="v19-empty">Sem técnicos.</div>';$('glpiRows').innerHTML=(d.recent||[]).map(r=>`<tr><td>${esc(r.ticket_id)}</td><td><b>${esc(r.title_short||r.title||'')}</b><br><small>${esc(r.category_short||'')}</small></td><td>${esc(statusLabel(r.status_bucket||r.status))}</td><td>${esc(r.system_name||'')}</td><td>${esc(r.technician||'Sem técnico')}</td><td>${esc(r.opening_date||r.opened_at||'')}</td></tr>`).join('')||'<tr><td colspan="6">Nenhum chamado encontrado. Sincronize pelo login GLPI ou importe CSV/XLSX.</td></tr>'}
  function copyResumo(){let txt='Central QA - Dashboard\n';if(state.qa){txt+=`QA: ${state.qa.cards?.qa_total||0} casos, ${state.qa.cards?.execution||0}% execução, ${state.qa.cards?.risk_total||0} riscos\n`}if(state.projetos){txt+=`Projetos: ${state.projetos.cards?.total||0} total, ${state.projetos.cards?.ativos||0} ativos, ${state.projetos.cards?.atrasados||0} atrasados\n`}if(state.glpi){txt+=`GLPI: ${state.glpi.cards?.total||0} chamados, ${state.glpi.cards?.abertos||0} abertos\n`}navigator.clipboard?.writeText(txt).then(()=>toast('Resumo copiado.')).catch(()=>toast(txt))}

  document.addEventListener('DOMContentLoaded',async()=>{
    try{state.access=await get('/api/v20/dashboard/access')}catch(e){try{state.access=await get('/api/v19/dashboard/access')}catch(_){}}
    setupTabs();
    await loadGlpiConfig();
    $('v19Refresh')?.addEventListener('click',()=>{state.qa=state.projetos=state.glpi=null;loadTab(state.tab)});
    $('v19Copy')?.addEventListener('click',copyResumo);
    $('treeSearch')?.addEventListener('input',renderTree);
    ['glpiDays','glpiOnlyOpen','glpiSearch'].forEach(id=>$(id)?.addEventListener(id==='glpiSearch'?'input':'change',()=>{clearTimeout(window.__glpiT);window.__glpiT=setTimeout(loadGlpi,350)}));
    $('glpiImportForm')?.addEventListener('submit',async(e)=>{e.preventDefault();const fd=new FormData(e.currentTarget);try{const d=await postForm('/api/v19/glpi/import',fd);toast((d.imported||0)+' chamado(s) importado(s).');state.glpi=null;loadGlpi()}catch(err){toast(err.message,'error')}});
    $('saveGlpiConfig')?.addEventListener('click',saveGlpiConfig);
    $('syncGlpi')?.addEventListener('click',syncGlpi);
    $('toggleGlpiConfig')?.addEventListener('click',()=>$('glpiConfigBody')?.classList.toggle('hidden'));
  });
})();
