(function () {
  if (window.__centralQaModuleAiLoaded) return;
  window.__centralQaModuleAiLoaded = true;

  const state = {
    provider: null,
    prompts: {},
    selectedAction: 'resumo',
    selectedPrompt: ''
  };

  const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[char]));

  function moduleName() {
    const p = location.pathname;
    const hash = (location.hash || '').replace('#', '').toLowerCase();
    if (p.startsWith('/qa-center') || p.startsWith('/qa_center')) return 'QA Center';
    if (p.includes('dashboard') || p === '/') {
      if (hash === 'glpi') return 'Dashboard GLPI';
      if (hash === 'projetos') return 'Dashboard Projetos';
      return 'Dashboard QA';
    }
    if (p.includes('planner_projetos') || p.includes('planner_portfolio')) return 'Planner Projetos';
    if (p.includes('planner')) return 'Planner QA';
    if (p.includes('pipeline')) return 'Indicadores QA';
    if (p.includes('relatorios')) return 'Relatorios';
    if (p.includes('alocacao')) return 'Alocacao';
    if (p.includes('roi')) return 'ROI';
    if (p.includes('ia_center')) return 'IA Center';
    if (p.includes('manuais')) return 'Base de Conhecimento';
    if (p.includes('system_logs') || p.includes('logs')) return 'Suporte';
    if (p.includes('config') || p.includes('usuarios')) return 'Suporte';
    return document.title || 'Central QA';
  }

  function pageText() {
    const clone = document.body.cloneNode(true);
    clone.querySelectorAll('.cqai-panel,.cqai-fab,.pcmd-shell,.pcmd-floating,script,style,nav,aside,.cq-sidebar').forEach(e => e.remove());
    return (clone.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 5200);
  }

  function projectName() {
    const selectors = ['.qa-project-pill', '.qc-project-chip', '.page-title', '.cq-page-title', 'h1', 'h2'];
    for (const sel of selectors) {
      const el = document.querySelector(sel);
      if (el && el.textContent.trim()) return el.textContent.trim().slice(0, 180);
    }
    return '';
  }

  function buildPanel() {
    const fab = document.createElement('button');
    fab.className = 'cqai-fab';
    fab.type = 'button';
    fab.title = 'IA do modulo';
    fab.textContent = 'IA';

    const panel = document.createElement('section');
    panel.className = 'cqai-panel';
    panel.innerHTML = `
      <div class="cqai-head">
        <div>
          <div class="cqai-title">IA da plataforma</div>
          <div class="cqai-sub">Contexto da tela, dados integrados e roteador de IAs.</div>
        </div>
        <button class="cqai-close" type="button" title="Fechar">x</button>
      </div>
      <div class="cqai-body">
        <div class="cqai-status-row">
          <span class="cqai-mini">Modulo: <b data-cqai-module></b></span>
          <span class="cqai-provider" data-cqai-provider>IA: carregando</span>
        </div>
        <div class="cqai-actions" data-cqai-actions>
          <button class="cqai-chip" data-action="diagnostico" data-prompt="Atue como QA Lead senior: diagnostique a tela/projeto atual, diga o risco principal e recomende a proxima acao.">Diagnostico</button>
          <button class="cqai-chip" data-action="decisao" data-prompt="Transforme os dados atuais em uma decisao clara: liberar, liberar com ressalva, bloquear ou pedir nova rodada. Justifique.">Decisao</button>
          <button class="cqai-chip" data-action="riscos" data-prompt="Liste riscos por impacto, urgencia, responsavel sugerido e evidencia necessaria.">Riscos</button>
          <button class="cqai-chip" data-action="status" data-prompt="Crie um status executivo curto para lideranca com saude, progresso, falhas, bloqueios e proxima acao.">Status</button>
        </div>
        <textarea class="cqai-text" placeholder="Ex: gerar casos para esse projeto, explicar status para reuniao, montar roteiro de aceite..."></textarea>
        <div class="cqai-send-row">
          <button class="cqai-send" type="button">Enviar para IA</button>
          <button class="cqai-open-center" type="button">Abrir IA Center</button>
        </div>
        <div class="cqai-result">Escolha um prompt pronto ou escreva sua solicitacao. A IA usa a tela atual e o contexto da plataforma.</div>
        <button class="cqai-copy" type="button">Copiar resposta</button>
      </div>`;
    document.body.appendChild(fab);
    document.body.appendChild(panel);
    return { fab, panel };
  }

  const { fab, panel } = buildPanel();
  const mod = moduleName();
  panel.querySelector('[data-cqai-module]').textContent = mod;
  const close = panel.querySelector('.cqai-close');
  const txt = panel.querySelector('.cqai-text');
  const result = panel.querySelector('.cqai-result');
  const send = panel.querySelector('.cqai-send');
  const openCenter = panel.querySelector('.cqai-open-center');
  const actions = panel.querySelector('[data-cqai-actions]');
  const providerBadge = panel.querySelector('[data-cqai-provider]');

  function providerLabel() {
    const data = state.provider || {};
    const provider = data.configured_provider || 'auto';
    const model = data.model || '';
    const providers = data.providers || [];
    const usableExternal = providers.find(p => p.provider === 'pollinations' && p.available)
      || providers.find(p => !['local', 'auto'].includes(p.provider) && p.available);
    if (provider === 'auto') return usableExternal ? `Rota IA: ${usableExternal.provider}` : 'IA: proteção interna';
    return `IA: ${provider}${model ? ` / ${model}` : ''}`;
  }

  function setResultLoading() {
    result.innerHTML = '<span class="cqai-loading"><span class="cqai-dot"></span><span class="cqai-dot"></span><span class="cqai-dot"></span></span> Gerando com base nesta tela...';
  }

  async function loadProvider() {
    try {
      const response = await fetch('/api/v16/ia/provider_status');
      state.provider = await response.json();
      providerBadge.textContent = providerLabel();
      providerBadge.classList.toggle('warn', providerBadge.textContent.includes('proteção'));
    } catch (error) {
      providerBadge.textContent = 'IA: status indisponivel';
      providerBadge.classList.add('warn');
    }
  }

  async function loadPrompts() {
    try {
      const response = await fetch('/api/v9/ia/prompts');
      const data = await response.json();
      state.prompts = data.prompts || {};
      const list = state.prompts[mod] || state.prompts.Dashboard || [];
      if (list.length) {
        actions.innerHTML = list.map(item => `<button class="cqai-chip" data-action="${esc(item.id)}" data-prompt="${esc(item.prompt)}">${esc(item.label)}</button>`).join('');
      }
    } catch (error) {}
  }

  async function smartContext() {
    const selectProject = document.getElementById('cqaProjectSelect')?.value || '';
    const storedProject = localStorage.getItem('centralqa_active_project') || '';
    const projectId = selectProject || storedProject;
    const suffix = projectId ? `?project_id=${encodeURIComponent(projectId)}` : '';
    const chunks = [];
    if (!location.pathname.startsWith('/qa_center')) return '';
    try {
      const response = await fetch(`/api/centralqa/dashboard${suffix}`);
      const data = await response.json();
      const intel = data.intelligence || {};
      const metrics = intel.metrics || {};
      chunks.push([
        `Cockpit Central QA: ${intel.executiveSummary || 'sem resumo'}`,
        `Saude: ${intel.score || 0}/100 (${intel.level || '-'}) | Etapa: ${intel.stage || '-'}`,
        `Execucao: ${metrics.executionProgress || 0}% | Aprovacao: ${metrics.approvalRate || 0}% | Falhas: ${metrics.failed || 0} | Bloqueios: ${metrics.blocked || 0} | Bugs abertos: ${metrics.bugsOpen || 0}`,
        `Risco principal: ${((intel.risks || [])[0] || {}).title || 'sem risco critico'} - ${((intel.risks || [])[0] || {}).detail || ''}`,
        `Acao recomendada: ${((intel.recommendations || [])[0] || {}).title || 'seguir fluxo'} - ${((intel.recommendations || [])[0] || {}).detail || ''}`
      ].join('\n'));
    } catch (error) {
      return '';
    }
    return chunks.join('\n\n');
  }

  async function requestAi() {
    const prompt = (txt.value || state.selectedPrompt || '').trim();
    if (!prompt) {
      txt.focus();
      return;
    }
    send.disabled = true;
    setResultLoading();
    try {
      const context = await smartContext();
      const response = await fetch('/api/ia/modulo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          module: mod,
          action: state.selectedAction,
          prompt,
          current_url: location.pathname + location.search + location.hash,
          project_id:Number(localStorage.getItem('centralqa_active_project') || 0) || null,
          project_name: projectName(),
          page_text: pageText(),
          smart_context: context
        })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || data.ok === false) throw new Error(data.error || 'Nao foi possivel chamar a IA.');
      result.textContent = data.reply || 'Sem resposta.';
      if (data.provider) {
        providerBadge.textContent = data.local_fallback ? 'IA: proteção interna' : `IA: ${data.provider}${data.model ? ` / ${data.model}` : ''}`;
        providerBadge.classList.toggle('warn', !!data.local_fallback);
      }
      if (data.local_fallback && data.fallback_reason) {
        result.textContent += `\n\n[Status da rota] As opções externas não responderam e a proteção interna concluiu a solicitação. Motivo: ${data.fallback_reason}`;
      }
    } catch (error) {
      result.textContent = 'Nao consegui usar a IA agora. Detalhe: ' + (error.message || error);
    } finally {
      send.disabled = false;
    }
  }

  function openWithPrompt(prompt) {
    panel.classList.add('open');
    txt.value = prompt || '';
    txt.focus();
  }

  fab.addEventListener('click', () => panel.classList.toggle('open'));
  close.addEventListener('click', () => panel.classList.remove('open'));
  actions.addEventListener('click', event => {
    const btn = event.target.closest('[data-action]');
    if (!btn) return;
    state.selectedAction = btn.dataset.action || 'prompt';
    state.selectedPrompt = btn.dataset.prompt || btn.textContent || '';
    txt.value = state.selectedPrompt;
    requestAi();
  });
  send.addEventListener('click', requestAi);
  txt.addEventListener('keydown', event => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      void requestAi();
    }
  });
  openCenter.addEventListener('click', () => {
    const prompt = encodeURIComponent(txt.value || state.selectedPrompt || '');
    window.location.href = prompt ? `/ia_center?prompt=${prompt}` : '/ia_center';
  });
  panel.querySelector('.cqai-copy').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(result.innerText || ''); } catch (error) {}
  });

  window.CentralQAModuleAI = { openWithPrompt, requestAi };
  loadProvider();
  loadPrompts();
})();
