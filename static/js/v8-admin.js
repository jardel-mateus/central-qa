(function () {
  const $ = id => document.getElementById(id);
  const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[char]));

  const providerDefaults = {
    auto: { model: 'openai-fast', endpoint: '' },
    pollinations: { model: 'openai-fast', endpoint: 'https://text.pollinations.ai' },
    ollama: { model: 'llama3.1', endpoint: 'http://127.0.0.1:11434' },
    lmstudio: { model: 'local-model', endpoint: 'http://127.0.0.1:1234/v1' },
    openai_compatible: { model: 'local-model', endpoint: 'http://127.0.0.1:1234/v1' },
    openrouter: { model: 'openai/gpt-4o-mini', endpoint: 'https://openrouter.ai/api/v1' },
    groq: { model: 'llama-3.1-8b-instant', endpoint: 'https://api.groq.com/openai/v1' },
    together: { model: 'meta-llama/Meta-Llama-3.1-8B-Instruct-Turbo', endpoint: 'https://api.together.xyz/v1' },
    deepinfra: { model: 'meta-llama/Meta-Llama-3.1-8B-Instruct', endpoint: 'https://api.deepinfra.com/v1/openai' },
    gemini: { model: 'gemini-1.5-flash', endpoint: '' },
    huggingface: { model: 'mistralai/Mistral-7B-Instruct-v0.3', endpoint: '' },
    openai: { model: 'gpt-4o-mini', endpoint: 'https://api.openai.com/v1' },
    local: { model: 'centralqa-local', endpoint: '' }
  };

  function msg(text, ok = true) {
    const el = $('adminIaMsg');
    if (!el) return;
    el.textContent = text;
    el.style.borderColor = ok ? 'rgba(34,197,94,.28)' : 'rgba(239,68,68,.32)';
  }

  document.getElementById('adminTabs')?.addEventListener('click', event => {
    const button = event.target.closest('button[data-tab]');
    if (!button) return;
    document.querySelectorAll('#adminTabs button').forEach(item => item.classList.remove('active'));
    button.classList.add('active');
    document.querySelectorAll('.v8-tab').forEach(item => item.classList.remove('active'));
    $(`tab-${button.dataset.tab}`)?.classList.add('active');
  });

  async function loadIa() {
    try {
      const response = await fetch('/api/config/get');
      const config = await response.json();
      const provider = config.provider || 'auto';
      const defaults = providerDefaults[provider] || providerDefaults.auto;
      $('provider').value = provider;
      $('model').value = config.model || defaults.model || 'openai-fast';
      $('model').dataset.autofill = config.model ? '0' : '1';
      $('temp').value = config.temp ?? 0.35;
      $('endpoint').value = config.api_base || config.endpoint || defaults.endpoint || '';
      $('api_key').value = '';
      $('api_key').placeholder = config.has_api_key ? 'Chave configurada; deixe vazio para manter' : 'Opcional';
      if ($('adminIaMode')) $('adminIaMode').textContent = provider === 'auto' ? 'automático' : provider;
      msg(provider === 'auto' ? 'Modo automático ativo. Verificando as rotas disponíveis...' : `Provedor fixo ativo: ${provider}.`);
      await loadIaProviders();
    } catch (error) {
      msg('Erro ao carregar IA: ' + error.message, false);
    }
  }

  async function loadIaProviders() {
    const target = $('adminIaProviders');
    if (!target) return;
    target.innerHTML = '<div class="v8-empty">Testando provedores disponíveis...</div>';
    try {
      const response = await fetch('/api/ia/auto-diagnose');
      const data = await response.json();
      if (!response.ok || data.ok === false) throw new Error(data.error || 'Falha no diagnóstico');
      const rows = data.results || [];
      target.innerHTML = rows.map(item => {
        const state = item.ok ? 'ok' : (item.status === 'missing_key' || item.status === 'not_configured' ? '' : 'warn');
        const label = item.ok ? 'disponível' : (item.status === 'missing_key' ? 'sem chave' : item.status === 'not_configured' ? 'não configurado' : 'indisponível');
        return `<div class="ia-provider-row"><div><strong>${esc(item.provider)}</strong><small>${esc(item.detail || '')}</small></div><span class="ia-provider-state ${state}">${label}</span></div>`;
      }).join('') || '<div class="v8-empty">Nenhuma rota de IA encontrada.</div>';
    } catch (error) {
      target.innerHTML = `<div class="v8-empty">Não foi possível concluir o diagnóstico: ${esc(error.message)}</div>`;
    }
  }

  async function saveIa() {
    const payload = {
      provider: $('provider').value,
      model: $('model').value.trim(),
      temp: parseFloat($('temp').value || 0.35),
      api_base: $('endpoint').value.trim(),
      fallback_provider: 'local',
      fallback_model: 'centralqa-local'
    };
    if ($('api_key').value.trim()) payload.api_key = $('api_key').value.trim();
    if (!payload.model) {
      msg('Modelo nao pode ficar vazio.', false);
      return;
    }
    try {
      const response = await fetch('/api/config/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (!response.ok) throw new Error('Falha ao salvar');
      msg('Configuração salva.');
      await loadIa();
    } catch (error) {
      msg('Erro ao salvar: ' + error.message, false);
    }
  }

  async function testIa() {
    msg('Testando IA...');
    const payload = {
      provider: $('provider').value,
      model: $('model').value.trim(),
      api_base: $('endpoint').value.trim(),
      api_key: $('api_key').value.trim(),
      prompt: 'Responda em uma frase: Central QA IA funcionando.'
    };
    try {
      const response = await fetch('/api/config/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await response.json().catch(() => ({}));
      msg(response.ok ? `IA respondeu via ${data.provider || payload.provider}: ${data.preview || 'ok'}` : `Falha no teste: ${data.error || response.status}`, response.ok);
      if (response.ok) await loadIaProviders();
    } catch (error) {
      msg('Erro no teste: ' + error.message, false);
    }
  }

  async function autoIa() {
    msg('Ativando modo automatico...');
    try {
      const response = await fetch('/api/ia/auto-configure', { method: 'POST' });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || data.ok === false) throw new Error(data.error || 'Falha ao ativar auto');
      await loadIa();
      msg('Modo automático ativado. A plataforma testa e troca de rota sozinha.');
    } catch (error) {
      msg('Erro ao ativar auto: ' + error.message, false);
    }
  }

  async function loadHealth() {
    try {
      const response = await fetch('/api/v8/admin/health');
      renderHealth(await response.json());
    } catch (error) {
      console.error(error);
    }
  }

  function renderHealth(data) {
    const tables = data.tables || {};
    $('adminHealthCards').innerHTML = Object.entries(tables).map(([key, value]) => `<article class="v8-kpi"><span>${esc(key)}</span><strong>${value}</strong><small>registros</small></article>`).join('');
    const backups = (data.backups || []).map(item => `<a class="v8-list-row" href="${esc(item.url)}"><div><strong>${esc(item.arquivo)}</strong><small>${esc(item.criado_em || '')}</small></div><span class="v8-pill pass">${esc(item.tamanho_mb)} MB</span></a>`).join('');
    $('adminDbs').innerHTML = (data.database || []).map(item => `<div class="v8-list-row"><div><strong>${esc(item.nome)}</strong><small>${esc(item.caminho)}</small></div><span class="v8-pill ${item.existe ? 'pass' : 'fail'}">${item.existe ? item.tamanho_mb + ' MB' : 'nao existe'}</span></div>`).join('') + `<div class="v8-note"><strong>Backups recentes</strong></div>${backups || '<div class="v8-empty">Nenhum backup criado.</div>'}`;
    $('adminErrors').innerHTML = (data.recent_errors || []).length ? (data.recent_errors || []).map(item => `<div class="v8-critical-item"><strong>${esc(item.tipo)} - ${esc(item.modulo)}</strong><small>${esc(item.mensagem)}</small><br><span>${esc(item.usuario)} - ${esc(item.data)}</span></div>`).join('') : '<div class="v8-empty">Nenhum erro recente encontrado.</div>';
    $('adminLoginAudit').innerHTML = (data.login_audit || []).map(item => `<div class="v8-list-row"><div><strong>${esc(item.username || '')}</strong><small>${esc(item.ip || '')} - ${esc(item.reason || '')}</small></div><span class="v8-pill ${item.success ? 'pass' : 'fail'}">${item.success ? 'ok' : 'falhou'}</span></div>`).join('') || '<div class="v8-empty">Sem auditoria.</div>';
    $('adminUsers').innerHTML = (data.users || []).map(user => `<div class="v8-list-row"><div><strong>${esc(user.name || user.username)}</strong><small>${esc(user.username)} - ${esc(user.role)} - ultimo login ${esc(user.last_login_at || '-')}</small></div><span class="v8-pill ${user.is_active ? 'pass' : 'fail'}">${user.is_active ? 'ativo' : 'inativo'}</span></div>`).join('') || '<div class="v8-empty">Sem usuarios.</div>';
  }

  async function loadPrompts() {
    try {
      const response = await fetch('/api/v8/ia/prompts');
      const data = await response.json();
      const prompts = data.prompts || {};
      $('adminPrompts').innerHTML = Object.entries(prompts).map(([moduleName, items]) => `<div class="v8-prompt-card"><h3>${esc(moduleName)}</h3>${items.map(item => `<button class="v8-btn ghost" title="${esc(item.prompt)}">${esc(item.label)}</button>`).join('')}</div>`).join('');
    } catch (error) {}
  }

  async function loadPerms() {
    try {
      const response = await fetch('/api/roles/modules');
      const data = await response.json();
      const matrix = data.matrix || data || {};
      const roles = Object.keys(matrix);
      const permissions = [...new Set(roles.flatMap(role => Object.keys(matrix[role] || {})))];
      $('adminPerms').innerHTML = `<table class="v8-table"><thead><tr><th>Perfil</th>${permissions.map(permission => `<th>${esc(permission)}</th>`).join('')}</tr></thead><tbody>${roles.map(role => `<tr><td><b>${esc(role)}</b></td>${permissions.map(permission => `<td>${matrix[role][permission] ? '<span class="v8-pill pass">sim</span>' : '<span class="v8-pill fail">nao</span>'}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
    } catch (error) {
      $('adminPerms').textContent = 'Nao foi possivel carregar permissoes.';
    }
  }

  $('provider')?.addEventListener('change', () => {
    const defaults = providerDefaults[$('provider').value] || providerDefaults.auto;
    if (!$('model').value.trim() || $('model').dataset.autofill === '1') {
      $('model').value = defaults.model || '';
      $('model').dataset.autofill = '1';
    }
    if (!$('endpoint').value.trim()) $('endpoint').value = defaults.endpoint || '';
  });
  $('model')?.addEventListener('input', () => { $('model').dataset.autofill = '0'; });
  $('btnLoadIa')?.addEventListener('click', loadIa);
  $('btnSaveIa')?.addEventListener('click', saveIa);
  $('btnTestIa')?.addEventListener('click', testIa);
  $('btnAutoIa')?.addEventListener('click', autoIa);
  $('btnAdminRefresh')?.addEventListener('click', async () => {
    await Promise.all([loadHealth(), loadIa()]);
  });
  $('btnCreateBackup')?.addEventListener('click', async () => {
    const button = $('btnCreateBackup');
    button.disabled = true;
    button.textContent = 'Criando backup...';
    try {
      const response = await fetch('/api/v8/admin/backup', { method:'POST' });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || data.ok === false) throw new Error(data.error || 'Falha ao criar backup');
      await loadHealth();
      button.textContent = 'Backup criado';
    } catch (error) {
      button.textContent = 'Falha no backup';
    } finally {
      window.setTimeout(() => {
        button.disabled = false;
        button.textContent = 'Criar backup agora';
      }, 1800);
    }
  });
  $('btnShowKey')?.addEventListener('click', () => {
    const input = $('api_key');
    input.type = input.type === 'password' ? 'text' : 'password';
    $('btnShowKey').textContent = input.type === 'password' ? 'Mostrar' : 'Esconder';
  });

  document.addEventListener('DOMContentLoaded', () => {
    loadIa();
    loadHealth();
    loadPrompts();
    loadPerms();
  });
})();
