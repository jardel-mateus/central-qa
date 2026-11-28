(function(){
  const $=(s,r=document)=>r.querySelector(s);
  const $$=(s,r=document)=>Array.from(r.querySelectorAll(s));
  const esc=s=>String(s??'').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
  const num=v=>Number(v||0);
  const fmt=v=>(v===null||v===undefined||v==='')?'--':String(v);
  const statusClass=score=>num(score)>=85?'ok':num(score)>=65?'warn':'danger';
  let cache=null, loading=false;

  async function get(url){
    const r=await fetch(url,{credentials:'same-origin'}); let d={};
    try{d=await r.json()}catch(e){}
    if(!r.ok) throw new Error(d.error||d.detail||('Erro '+r.status));
    return d;
  }
  async function post(url){
    const r=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:'{}',credentials:'same-origin'}); let d={};
    try{d=await r.json()}catch(e){}
    if(!r.ok) throw new Error(d.error||d.detail||('Erro '+r.status));
    return d;
  }
  function toast(msg,type='ok'){
    const el=document.createElement('div'); el.className='v41-toast '+(type==='err'?'err':'ok'); el.textContent=msg;
    document.body.appendChild(el); setTimeout(()=>el.remove(),4200);
  }
  function createShell(){
    if($('#v41OpsButton')) return;
    const top=$('.cq-top-actions')||document.body;
    const btn=document.createElement('button');
    btn.id='v41OpsButton'; btn.className='v41-ops-trigger loading'; btn.type='button';
    btn.innerHTML='<span></span><b>Operação</b><small>...</small>';
    top.insertBefore(btn, top.firstChild);
    btn.addEventListener('click',openOpsModal);

    const modal=document.createElement('div');
    modal.id='v41OpsModal'; modal.className='v41-modal hidden'; modal.innerHTML=`
      <div class="v41-modal-backdrop" data-v41-close></div>
      <section class="v41-modal-card" role="dialog" aria-modal="true" aria-label="Central operacional">
        <header class="v41-modal-head">
          <div>
            <span>Central QA</span>
            <h2>Operação e produção</h2>
          </div>
          <button class="v41-icon-btn" type="button" data-v41-close>×</button>
        </header>
        <nav class="v41-modal-tabs">
          <button class="active" data-v41-tab="overview" type="button">Resumo</button>
          <button data-v41-tab="checklist" type="button">Checklist</button>
          <button data-v41-tab="glpi" type="button">GLPI</button>
          <button data-v41-tab="backups" type="button">Backups</button>
          <button data-v41-tab="logs" type="button">Logs</button>
        </nav>
        <div id="v41OpsBody" class="v41-modal-body"></div>
      </section>`;
    document.body.appendChild(modal);
    modal.addEventListener('click',e=>{ if(e.target.matches('[data-v41-close]')) closeOpsModal(); });
    modal.querySelectorAll('[data-v41-tab]').forEach(b=>b.addEventListener('click',()=>setOpsTab(b.dataset.v41Tab)));
  }
  function updateTrigger(data){
    const btn=$('#v41OpsButton'); if(!btn) return;
    const cls=statusClass(data?.score); btn.className='v41-ops-trigger '+cls;
    btn.innerHTML=`<span></span><b>Operação</b><small>${num(data?.score)}%</small>`;
    btn.title=(data?.status||'Resumo operacional')+' · clique para abrir';
  }
  function card(label,value,small,state=''){
    return `<article class="v41-card ${state}"><span>${esc(label)}</span><strong>${esc(value)}</strong><small>${esc(small||'')}</small></article>`;
  }
  function action(href,label,kind=''){
    return `<a class="v41-action ${kind}" href="${esc(href)}">${esc(label)}</a>`;
  }
  function button(id,label,kind=''){
    return `<button id="${esc(id)}" class="v41-action ${kind}" type="button">${esc(label)}</button>`;
  }
  function statusPill(s){
    const c=s==='ok'?'ok':s==='danger'?'danger':'warn';
    const t=s==='ok'?'OK':s==='danger'?'Crítico':'Atenção';
    return `<em class="v41-pill ${c}">${t}</em>`;
  }
  function renderOverview(data){
    const latest=data.latest_backup||{};
    const glpi=data.glpi||{};
    const users=data.users||{};
    const qa=data.qa||{};
    const issues=(data.issues||[]).slice(0,4);
    return `
      <section class="v41-overview">
        <div class="v41-scorebox ${statusClass(data.score)}"><strong>${num(data.score)}%</strong><span>${esc(data.status||'')}</span></div>
        <div class="v41-maincopy"><h3>Resumo da plataforma</h3><p>${issues.length?esc(issues.join(' · ')):'Sem alerta crítico no momento.'}</p></div>
      </section>
      <div class="v41-grid-4">
        ${card('Usuários ativos',fmt(users.active),`${fmt(users.total)} cadastrado(s)`, users.locked?'warn':'ok')}
        ${card('Chamados GLPI',fmt(glpi.tickets),`última carga: ${fmt(glpi.last_import?.imported_at)}`, glpi.tickets?'ok':'warn')}
        ${card('Backup',latest.arquivo?'OK':'Pendente',latest.arquivo||'nenhum backup localizado', latest.arquivo?'ok':'warn')}
        ${card('Base QA',fmt(qa.projects),`${fmt(qa.executions)} execução(ões)`, 'ok')}
      </div>
      <div class="v41-actions-row">
        ${button('v41RefreshOps','Atualizar resumo')}
        ${data.can_backup?button('v41BackupNow','Gerar backup','primary'):''}
        ${action('/dashboard#glpi','Abrir GLPI')}
        ${action('/usuarios','Perfis e Usuários')}
        ${action('/system_logs','Logs')}
      </div>`;
  }
  function renderChecklist(data){
    const groups={}; (data.checklist||[]).forEach(c=>{(groups[c.group||'Geral']=groups[c.group||'Geral']||[]).push(c)});
    const html=Object.entries(groups).map(([g,items])=>`<div class="v41-list-group"><h4>${esc(g)}</h4>${items.map(c=>`<div class="v41-check ${esc(c.status||'warn')}">${statusPill(c.status)}<div><b>${esc(c.label)}</b><small>${esc(c.detail)}</small></div></div>`).join('')}</div>`).join('');
    return html || '<div class="v41-empty">Checklist indisponível.</div>';
  }
  function renderGlpi(data){
    const glpi=data.glpi||{};
    const snaps=glpi.snapshots||[];
    return `
      <div class="v41-grid-3">
        ${card('Base GLPI',glpi.exists?'Criada':'Pendente',`${fmt(glpi.tickets)} chamado(s)`, glpi.exists?'ok':'warn')}
        ${card('Última carga',fmt(glpi.last_import?.imported_at),`${fmt(glpi.last_import?.row_count)} registro(s)`, glpi.last_import?'ok':'warn')}
        ${card('Origem',fmt(glpi.last_import?.source_name),'último arquivo/consulta', glpi.last_import?'ok':'warn')}
      </div>
      <div class="v41-actions-row">${action('/dashboard#glpi','Abrir dashboard GLPI','primary')}</div>
      <div class="v41-table"><table><thead><tr><th>ID</th><th>Origem</th><th>Registros</th><th>Data</th></tr></thead><tbody>${snaps.map(s=>`<tr><td>${esc(s.id)}</td><td>${esc(s.source_name||'')}</td><td>${esc(s.row_count||0)}</td><td>${esc(s.imported_at||'')}</td></tr>`).join('')||'<tr><td colspan="4">Nenhuma carga registrada.</td></tr>'}</tbody></table></div>`;
  }
  function renderBackups(data){
    const rows=(data.backups||[]).map(b=>`<tr><td>${esc(b.arquivo||b.name||'')}</td><td>${esc(b.size_mb||0)} MB</td><td>${esc(b.modified_at||'')}</td></tr>`).join('')||'<tr><td colspan="3">Nenhum backup encontrado.</td></tr>';
    return `<div class="v41-actions-row">${data.can_backup?button('v41BackupNow','Gerar backup agora','primary'):''}${button('v41RefreshOps','Atualizar')}</div><div class="v41-table"><table><thead><tr><th>Arquivo</th><th>Tamanho</th><th>Modificado em</th></tr></thead><tbody>${rows}</tbody></table></div>`;
  }
  function renderLogs(data){
    const rows=(data.last_logs||[]).map(l=>`<div class="v41-log"><b>${esc(l.tipo||'Log')} · ${esc(l.modulo||'')}</b><small>${esc(l.data||'')} · ${esc(l.usuario||'sistema')}</small><p>${esc(l.mensagem||'')}</p></div>`).join('')||'<div class="v41-empty">Nenhum log recente encontrado.</div>';
    return `<div class="v41-actions-row">${action('/system_logs','Abrir tela de logs','primary')}</div><div class="v41-log-list">${rows}</div>`;
  }
  function bindModalActions(){
    $('#v41RefreshOps')?.addEventListener('click',()=>loadSummary(true));
    $('#v41BackupNow')?.addEventListener('click',async(e)=>{
      if(!confirm('Gerar backup dos bancos agora?')) return;
      const btn=e.currentTarget; const old=btn.textContent; btn.disabled=true; btn.textContent='Gerando...';
      try{const d=await post('/api/v41/backup/create'); cache=d.summary||cache; toast('Backup gerado com sucesso.'); updateTrigger(cache); renderOpsBody();}
      catch(err){toast(err.message,'err')}
      finally{btn.disabled=false; btn.textContent=old;}
    });
  }
  function activeTab(){return $('#v41OpsModal .v41-modal-tabs button.active')?.dataset.v41Tab||'overview'}
  function setOpsTab(tab){
    $$('#v41OpsModal [data-v41-tab]').forEach(b=>b.classList.toggle('active',b.dataset.v41Tab===tab));
    renderOpsBody();
  }
  function renderOpsBody(){
    const body=$('#v41OpsBody'); if(!body) return;
    const data=cache||{}; const tab=activeTab();
    body.innerHTML= tab==='checklist'?renderChecklist(data):tab==='glpi'?renderGlpi(data):tab==='backups'?renderBackups(data):tab==='logs'?renderLogs(data):renderOverview(data);
    bindModalActions();
  }
  async function loadSummary(force=false){
    if(loading) return; loading=true;
    try{cache=await get('/api/v41/production/summary'+(force?'?t='+Date.now():'')); updateTrigger(cache); if(!$('#v41OpsModal')?.classList.contains('hidden')) renderOpsBody();}
    catch(e){const btn=$('#v41OpsButton'); if(btn){btn.className='v41-ops-trigger danger';btn.innerHTML='<span></span><b>Operação</b><small>erro</small>';} }
    finally{loading=false;}
  }
  function openOpsModal(){
    $('#v41OpsModal')?.classList.remove('hidden');
    document.body.classList.add('v41-modal-open');
    if(!cache) loadSummary(true); else renderOpsBody();
  }
  function closeOpsModal(){
    $('#v41OpsModal')?.classList.add('hidden');
    document.body.classList.remove('v41-modal-open');
  }

  function commandLinks(){
    const seen=new Set(); const links=[];
    $$('.cq-nav a[href], .cq-submenu a[href]').forEach(a=>{
      const href=a.getAttribute('href'); const label=(a.textContent||'').replace(/\s+/g,' ').trim();
      if(!href||!label||seen.has(href)) return; seen.add(href); links.push({label,href});
    });
    if(!links.length){
      links.push({label:'Dashboard QA',href:'/dashboard#qa'},{label:'Dashboard Projetos',href:'/dashboard#projetos'},{label:'Dashboard GLPI',href:'/dashboard#glpi'},{label:'Planner',href:'/planner'},{label:'QA Center',href:'/qa_center'},{label:'Perfis e Usuários',href:'/usuarios'});
    }
    return links;
  }
  function createCommandPalette(){
    if($('#v41CommandModal')) return;
    const el=document.createElement('div'); el.id='v41CommandModal'; el.className='v41-command hidden';
    el.innerHTML=`<div class="v41-command-backdrop" data-cmd-close></div><div class="v41-command-card"><input id="v41CommandInput" placeholder="Buscar módulo ou tela..." autocomplete="off"><div id="v41CommandResults"></div><small>Enter abre o primeiro resultado · Esc fecha</small></div>`;
    document.body.appendChild(el);
    el.addEventListener('click',e=>{if(e.target.matches('[data-cmd-close]')) closeCommand();});
    $('#v41CommandInput')?.addEventListener('input',renderCommandResults);
  }
  function openCommand(){createCommandPalette(); $('#v41CommandModal')?.classList.remove('hidden'); renderCommandResults(); setTimeout(()=>$('#v41CommandInput')?.focus(),30)}
  function closeCommand(){ $('#v41CommandModal')?.classList.add('hidden'); }
  function renderCommandResults(){
    const q=($('#v41CommandInput')?.value||'').toLowerCase();
    const list=commandLinks().filter(x=>!q||x.label.toLowerCase().includes(q)||x.href.toLowerCase().includes(q)).slice(0,8);
    const box=$('#v41CommandResults'); if(!box) return;
    box.innerHTML=list.map((x,i)=>`<a class="${i===0?'active':''}" href="${esc(x.href)}"><b>${esc(x.label)}</b><small>${esc(x.href)}</small></a>`).join('')||'<div class="v41-empty">Nenhum módulo encontrado.</div>';
  }
  function bindShortcuts(){
    $('#v41CommandBtn')?.addEventListener('click',openCommand);
    document.addEventListener('keydown',e=>{
      if((e.ctrlKey||e.metaKey)&&String(e.key).toLowerCase()==='k'){e.preventDefault(); openCommand();}
      if(e.key==='Escape'){closeOpsModal(); closeCommand();}
      if(e.key==='Enter'&&!$('#v41CommandModal')?.classList.contains('hidden')){const first=$('#v41CommandResults a.active')||$('#v41CommandResults a'); if(first){location.href=first.href;}}
    });
  }
  function applyPolish(){
    $('#v40OpsPanel')?.remove(); $('#v40UsersPanel')?.remove();
    $$('.v21-card-head p:empty,.v21-section-head p:empty').forEach(x=>x.remove());
  }
  document.addEventListener('DOMContentLoaded',()=>{createShell();createCommandPalette();bindShortcuts();applyPolish();loadSummary(false);});
})();
