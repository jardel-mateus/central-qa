(function(){
  const $ = (s,root=document)=>root.querySelector(s);
  const fmt = v => (v===null||v===undefined||v==='') ? '--' : String(v);
  const num = v => Number(v||0);
  function cls(score){return score>=85?'ok':score>=65?'warn':'danger'}
  function toast(msg,type='ok'){
    const el=document.createElement('div'); el.className='v40-toast '+(type==='err'?'err':'ok'); el.textContent=msg;
    document.body.appendChild(el); setTimeout(()=>el.remove(),3800);
  }
  async function get(url){const r=await fetch(url,{credentials:'same-origin'});let d={};try{d=await r.json()}catch(e){}if(!r.ok)throw new Error(d.error||d.detail||('Erro '+r.status));return d}
  async function post(url){const r=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:'{}',credentials:'same-origin'});let d={};try{d=await r.json()}catch(e){}if(!r.ok)throw new Error(d.error||d.detail||('Erro '+r.status));return d}
  function addTopChip(data){
    const box=$('.cq-top-actions'); if(!box || $('#v40TopChip')) return;
    const chip=document.createElement('span'); chip.id='v40TopChip'; chip.className='v40-status-chip '+cls(num(data.score));
    chip.textContent=`${data.version||'V40'} · ${num(data.score)}%`;
    box.insertBefore(chip, box.firstChild);
  }
  function card(label,value,small,state=''){
    return `<div class="v40-ops-card ${state}"><span>${label}</span><strong>${value}</strong><small>${small||''}</small></div>`;
  }
  function renderDashboardPanel(data){
    const page=$('.v21-dashboard'); if(!page) return;
    let panel=$('#v40OpsPanel');
    if(!panel){panel=document.createElement('section');panel.id='v40OpsPanel';panel.className='v40-ops-panel';page.insertBefore(panel,page.firstElementChild);} 
    const score=num(data.score); const scoreCls=cls(score);
    const lastBackup=data.latest_backup?.arquivo||data.latest_backup?.name||'não gerado';
    const lastGlpi=data.glpi?.last_import?.imported_at||'sem carga';
    const glpiRows=data.glpi?.last_import?.row_count||data.glpi?.tickets||0;
    const issues=(data.issues||[]).slice(0,3).join(' · ') || 'sem alerta crítico';
    panel.innerHTML=`
      <div class="v40-ops-head">
        <div class="v40-ops-title"><div class="v40-score ${scoreCls}">${score}%</div><div><b>Resumo operacional</b><small>${data.status||''} · ${issues}</small></div></div>
        <div class="v40-ops-actions">
          ${data.can_backup?'<button class="v40-btn primary" id="v40BackupBtn" type="button">Gerar backup</button>':''}
          <button class="v40-btn" id="v40RefreshBtn" type="button">Atualizar</button>
          <a class="v40-btn" href="/system_logs">Logs</a>
        </div>
      </div>
      <div class="v40-ops-grid">
        ${card('Usuários ativos',fmt(data.users?.active),`${fmt(data.users?.total)} cadastrado(s)`, data.users?.locked?'warn':'ok')}
        ${card('GLPI',fmt(glpiRows),`última carga: ${lastGlpi}`, glpiRows?'ok':'warn')}
        ${card('Backup',lastBackup==='não gerado'?'Pendente':'OK',lastBackup,lastBackup==='não gerado'?'warn':'ok')}
        ${card('Base QA',fmt(data.qa?.projects),`${fmt(data.qa?.executions)} execução(ões)`, 'ok')}
      </div>`;
    $('#v40RefreshBtn',panel)?.addEventListener('click',()=>load(true));
    $('#v40BackupBtn',panel)?.addEventListener('click',async(e)=>{
      const btn=e.currentTarget; btn.disabled=true; btn.textContent='Gerando...';
      try{await post('/api/v40/backup/create'); toast('Backup gerado com sucesso.'); await load(true);}catch(err){toast(err.message,'err')}
      finally{btn.disabled=false; btn.textContent='Gerar backup';}
    });
  }
  function renderUsersPanel(data){
    const page=$('.v12-access-page'); if(!page || $('#v40UsersPanel')) return;
    const panel=document.createElement('section'); panel.id='v40UsersPanel'; panel.className='v40-ops-panel';
    const locked=num(data.users?.locked); const backup=data.latest_backup?.arquivo||'sem backup recente';
    panel.innerHTML=`<div class="v40-ops-head"><div class="v40-ops-title"><div class="v40-score ${cls(data.score)}">${num(data.score)}%</div><div><b>Segurança e acesso</b><small>${locked?locked+' usuário(s) bloqueado(s)':'sem bloqueios'} · backup: ${backup}</small></div></div></div>
    <div class="v40-ops-grid">
      ${card('Usuários ativos',fmt(data.users?.active),`${fmt(data.users?.total)} cadastrado(s)`, locked?'warn':'ok')}
      ${card('Bloqueios',fmt(locked),'tentativas inválidas / bloqueio temporário', locked?'warn':'ok')}
      ${card('Backup',data.latest_backup?'OK':'Pendente',backup,data.latest_backup?'ok':'warn')}
      ${card('Status',data.status||'--',`${num(data.score)}% de prontidão`,cls(data.score))}
    </div>`;
    const summary=$('#accessSummary'); page.insertBefore(panel, summary||page.children[1]);
  }
  async function load(force=false){
    try{
      const data=await get('/api/v40/production/summary'+(force?'?t='+Date.now():''));
      addTopChip(data); renderDashboardPanel(data); renderUsersPanel(data);
    }catch(e){ /* não bloqueia a plataforma */ }
  }
  document.addEventListener('DOMContentLoaded',()=>load(false));
})();
