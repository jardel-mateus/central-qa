(function(){
  if (window.__centralQaModuleAiLoaded) return;
  window.__centralQaModuleAiLoaded = true;
  const esc = (v)=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  function moduleName(){
    const p = location.pathname;
    if(p.startsWith('/qa-center') || p.startsWith('/qa_center')) return 'QA Center';
    if(p.includes('planner_projetos') || p.includes('planner_portfolio')) return 'Planner Projetos';
    if(p.includes('planner')) return 'Planner QA';
    if(p.includes('pipeline')) return 'Indicadores QA';
    if(p.includes('relatorios')) return 'Relatórios';
    if(p.includes('alocacao')) return 'Alocação';
    if(p.includes('roi')) return 'ROI';
    if(p.includes('ia_center')) return 'STARA IA';
    if(p.includes('system_logs') || p.includes('logs')) return 'Suporte';
    if(p.includes('config') || p.includes('usuarios')) return 'Suporte';
    if(p.includes('dashboard') || p === '/') return 'Dashboard';
    return document.title || 'Central QA';
  }
  function pageText(){
    const clone = document.body.cloneNode(true);
    clone.querySelectorAll('.cqai-panel,.cqai-fab,script,style,nav,aside,.cq-sidebar').forEach(e=>e.remove());
    return (clone.innerText || '').replace(/\s+/g,' ').trim().slice(0,5200);
  }
  function projectName(){
    const selectors = ['.qa-project-pill','.qc-project-chip','.page-title','.cq-page-title','h1','h2'];
    for(const sel of selectors){ const el=document.querySelector(sel); if(el && el.textContent.trim()) return el.textContent.trim().slice(0,180); }
    return '';
  }
  const fab = document.createElement('button');
  fab.className='cqai-fab'; fab.type='button'; fab.title='IA do módulo'; fab.textContent='🤖';
  const panel = document.createElement('section');
  panel.className='cqai-panel';
  panel.innerHTML = `
    <div class="cqai-head">
      <div><div class="cqai-title">IA do módulo</div><div class="cqai-sub">Prompts prontos + contexto da tela + dados da plataforma.</div></div>
      <button class="cqai-close" type="button" title="Fechar">×</button>
    </div>
    <div class="cqai-body">
      <div class="cqai-mini">Módulo detectado: <b data-cqai-module></b></div>
      <div class="cqai-actions" data-cqai-actions>
        <button class="cqai-chip" data-action="resumo" data-prompt="Faça um resumo objetivo do módulo atual, com status, riscos e próximos passos.">Resumo</button>
        <button class="cqai-chip" data-action="riscos" data-prompt="Liste os principais riscos, pendências e cuidados do módulo atual.">Riscos</button>
        <button class="cqai-chip" data-action="memorial" data-prompt="Gere um memorial de testes profissional com base na tela atual.">Memorial</button>
      </div>
      <textarea class="cqai-text" placeholder="Escreva algo específico. Ex: gerar casos para esse projeto, explicar status para reunião, montar roteiro de aceite..."></textarea>
      <button class="cqai-send" type="button">Enviar para IA</button>
      <div class="cqai-result">Escolha um prompt pronto ou escreva sua solicitação. A IA considera o módulo atual e os dados integrados disponíveis.</div>
      <button class="cqai-copy" type="button">Copiar resposta</button>
    </div>`;
  document.body.appendChild(fab); document.body.appendChild(panel);
  const mod = moduleName(); panel.querySelector('[data-cqai-module]').textContent = mod;
  const close = panel.querySelector('.cqai-close'); const txt = panel.querySelector('.cqai-text'); const result = panel.querySelector('.cqai-result'); const send = panel.querySelector('.cqai-send'); const actions = panel.querySelector('[data-cqai-actions]');
  let selectedAction = 'resumo'; let selectedPrompt = '';
  fab.addEventListener('click',()=>panel.classList.toggle('open')); close.addEventListener('click',()=>panel.classList.remove('open'));
  panel.addEventListener('click',(e)=>{ const btn=e.target.closest('[data-action]'); if(!btn)return; selectedAction=btn.dataset.action; selectedPrompt=btn.dataset.prompt||btn.textContent; txt.value = selectedPrompt; requestAi(); });
  send.addEventListener('click',()=>requestAi()); panel.querySelector('.cqai-copy').addEventListener('click', async()=>{ try{ await navigator.clipboard.writeText(result.innerText || ''); }catch(e){} });
  async function loadPrompts(){
    try{ const r=await fetch('/api/v9/ia/prompts').catch(()=>fetch('/api/v8/ia/prompts')); const d=await r.json(); const list=(d.prompts||{})[mod] || (d.prompts||{})['Dashboard'] || []; if(list.length){ actions.innerHTML=list.map(p=>`<button class="cqai-chip" data-action="${esc(p.id)}" data-prompt="${esc(p.prompt)}">${esc(p.label)}</button>`).join(''); } }catch(e){}
  }
  async function requestAi(){
    send.disabled = true;
    result.innerHTML = '<span class="cqai-loading"><span class="cqai-dot"></span><span class="cqai-dot"></span><span class="cqai-dot"></span></span> Gerando com base no módulo atual...';
    try{
      const prompt = (txt.value || selectedPrompt || '').trim();
      const resp = await fetch('/api/ia/modulo', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ module: mod, action: selectedAction, prompt, current_url: location.pathname, project_name: projectName(), page_text: pageText() }) });
      const data = await resp.json().catch(()=>({})); if(!resp.ok) throw new Error(data.error || 'Não foi possível chamar a IA.'); result.textContent = data.reply || 'Sem resposta.';
    }catch(err){ result.textContent = 'Não consegui usar a IA agora. Detalhe: ' + (err.message || err); }
    finally{ send.disabled = false; }
  }
  loadPrompts();
})();
