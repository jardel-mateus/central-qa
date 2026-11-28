(function () {
  const $ = id => document.getElementById(id);
  const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char => ({
    '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'
  }[char]));
  const projectId = Number(new URLSearchParams(window.location.search).get('project_id') || localStorage.getItem('centralqa_active_project') || 0);

  function icons() {
    if (window.lucide && typeof window.lucide.createIcons === 'function') window.lucide.createIcons();
  }

  function empty(message, url, action) {
    return `<div class="home-empty"><span>${escapeHtml(message)}</span>${url ? `<a href="${url}">${escapeHtml(action || 'Começar')}</a>` : ''}</div>`;
  }

  function progress(value) {
    const amount = Math.max(0, Math.min(100, Number(value || 0)));
    return `<div class="home-progress"><span style="width:${amount}%"></span></div>`;
  }

  function render(data) {
    if (!data.project) {
      $('homeProjectName').textContent = 'Nenhum projeto ativo';
      $('homeProjectDescription').textContent = 'Crie um projeto para organizar trabalho, entregas e testes.';
      $('homeReleases').innerHTML = empty('Nenhum projeto cadastrado.', '/qa_center/projects', 'Criar projeto');
      return;
    }

    const work = data.work || {};
    const quality = data.quality || {};
    $('homeProjectName').textContent = data.project.name;
    $('homeProjectDescription').textContent = data.project.announcement || data.project.description || 'Visão integrada de trabalho, entregas e qualidade.';
    $('homeWorkTotal').textContent = work.total || 0;
    $('homeBacklog').textContent = work.backlog || 0;
    $('homeCoverage').textContent = `${quality.coverage || 0}%`;
    $('homeRuns').textContent = quality.runsOpen || 0;
    $('homeApproval').textContent = `${quality.approval || 0}%`;
    $('homeDefects').textContent = quality.defectsOpen || 0;

    const gate = $('homeGate');
    gate.className = `home-gate ${escapeHtml((data.gate && data.gate.tone) || 'neutral')}`;
    gate.querySelector('strong').textContent = (data.gate && data.gate.status) || 'Não iniciado';

    $('homeReleases').innerHTML = (data.releases || []).length ? data.releases.map(release => {
      const overdue = release.due_on && !release.is_completed && new Date(`${release.due_on}T23:59:59`) < new Date();
      const tone = Number(release.risks || 0) ? 'critical' : overdue ? 'warning' : release.is_completed ? 'success' : 'neutral';
      return `<a class="home-release ${tone}" href="/qa_center/milestones">
        <span class="home-release-state"></span>
        <span class="home-release-main">
          <strong>${escapeHtml(release.name)}</strong>
          <small>${escapeHtml(release.due_on ? `Prazo ${release.due_on}` : 'Sem prazo')} · ${Number(release.plans_count || 0)} plano(s) · ${Number(release.runs_count || 0)} execução(ões)</small>
        </span>
        <span class="home-release-progress"><b>${Number(release.progress || 0)}%</b>${progress(release.progress)}</span>
        <span class="home-release-risk">${Number(release.risks || 0) ? `${release.risks} risco(s)` : release.is_completed ? 'Concluída' : 'Em curso'}</span>
      </a>`;
    }).join('') : empty('Nenhuma entrega criada para este projeto.', '/qa_center/milestones', 'Criar entrega');

    $('homeRunList').innerHTML = (data.runs || []).length ? data.runs.map(run => `<a class="home-compact-row" href="/qa_center/runs/${run.id}">
      <span><strong>${escapeHtml(run.name)}</strong><small>${escapeHtml(run.milestone_name || 'Sem entrega')} · ${escapeHtml(run.config || 'Configuração padrão')}</small></span>
      <span class="home-row-metric"><b>${Number(run.progress || 0)}%</b><small>${Number(run.risks || 0)} risco(s)</small></span>
    </a>`).join('') : empty('Nenhuma execução registrada.', '/qa_center/runs', 'Criar execução');

    $('homeWorkList').innerHTML = (work.recent || []).length ? work.recent.map(item => `<a class="home-compact-row" href="/trabalho">
      <span><strong>${escapeHtml(item.issue_key)} · ${escapeHtml(item.title)}</strong><small>${escapeHtml(item.assignee || 'Sem responsável')}</small></span>
      <span class="home-status">${escapeHtml(item.status || 'Backlog')}</span>
    </a>`).join('') : empty('Nenhum item de trabalho neste projeto.', '/trabalho', 'Criar item');

    $('homeActions').innerHTML = (data.actions || []).map(action => `<a class="home-attention ${escapeHtml(action.tone || 'neutral')}" href="${escapeHtml(action.url)}">
      <span class="home-attention-bar"></span>
      <span><strong>${escapeHtml(action.title)}</strong><small>${escapeHtml(action.detail)}</small></span>
      <span data-lucide="chevron-right"></span>
    </a>`).join('');
    icons();
  }

  async function load() {
    try {
      const query = projectId ? `?project_id=${projectId}` : '';
      const response = await fetch(`/api/home/project${query}`, { credentials:'same-origin' });
      const data = await response.json();
      if (!response.ok || data.ok === false) throw new Error(data.error || 'Falha ao carregar o projeto.');
      if (data.project) localStorage.setItem('centralqa_active_project', String(data.project.id));
      render(data);
    } catch (error) {
      $('homeProjectName').textContent = 'Não foi possível carregar o projeto';
      $('homeProjectDescription').textContent = error.message;
      $('homeReleases').innerHTML = empty(error.message);
    }
  }

  load();
})();
