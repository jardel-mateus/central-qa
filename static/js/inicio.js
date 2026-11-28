(function () {
  const $ = id => document.getElementById(id);
  const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({
    '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'
  }[char]));
  const number = value => Number(value || 0).toLocaleString('pt-BR');
  const firstName = value => String(value || '').trim().split(/\s+/)[0] || '';

  function metric(label, value, tone='') {
    return `<div class="home-metric ${tone}"><span>${esc(label)}</span><strong>${esc(value)}</strong></div>`;
  }

  function closeTips(except) {
    document.querySelectorAll('.home-tip-popover').forEach(tip => {
      if (tip !== except) tip.remove();
    });
    document.querySelectorAll('.home-info[aria-expanded="true"]').forEach(button => {
      if (!except || button.nextElementSibling !== except) button.setAttribute('aria-expanded', 'false');
    });
  }

  function setupInfoTips() {
    document.querySelectorAll('[data-home-tip]').forEach(button => {
      button.setAttribute('aria-expanded', 'false');
      button.addEventListener('click', event => {
        event.preventDefault();
        event.stopPropagation();
        const current = button.nextElementSibling?.classList?.contains('home-tip-popover') ? button.nextElementSibling : null;
        if (current) {
          current.remove();
          button.setAttribute('aria-expanded', 'false');
          return;
        }
        const tip = document.createElement('span');
        tip.className = 'home-tip-popover';
        tip.setAttribute('role', 'note');
        tip.textContent = button.dataset.homeTip || '';
        button.insertAdjacentElement('afterend', tip);
        button.setAttribute('aria-expanded', 'true');
        closeTips(tip);
      });
    });
    document.addEventListener('click', event => {
      if (!event.target.closest('.home-info') && !event.target.closest('.home-tip-popover')) closeTips();
    });
    document.addEventListener('keydown', event => {
      if (event.key === 'Escape') closeTips();
    });
  }

  function render(data) {
    const operation = data.operation || {};
    const portfolio = operation.portfolio || {};
    const glpi = operation.glpi || {};
    const readiness = data.readiness || {};
    const stats = data.stats || {};
    const name = firstName(data.greeting && data.greeting.name);

    $('homeGreeting').textContent = name ? `Olá, ${name}. Aqui está a operação hoje.` : 'Visão geral da plataforma';
    $('homeProjects').textContent = number(portfolio.active);
    $('homeBacklog').textContent = number(stats.plannerBacklog);
    $('homeGlpiOpen').textContent = number(glpi.open);
    $('homeRisks').textContent = number(Number(glpi.slaRisk || 0) + Number(stats.plannerBacklog || 0));

    const gate = $('homeReadiness');
    gate.querySelector('strong').textContent = `${number(readiness.score)}%`;
    gate.className = `home-gate ${readiness.score >= 80 ? 'success' : readiness.score >= 60 ? 'warning' : 'critical'}`;

    const projects = portfolio.priority || [];
    $('homeProjectRows').innerHTML = projects.length ? projects.map(project => `<tr>
      <td><strong>${esc(project.name || 'Sem nome')}</strong></td>
      <td>${esc(project.status || 'Não informado')}</td>
      <td>${esc(project.stage || '-')}</td>
      <td>${esc(project.manager || 'Sem gestor')}</td>
      <td><span class="home-criticality">${esc(project.criticality || '-')}</span></td>
      <td><b>${number(Math.round(Number(project.progress || 0) * (Number(project.progress || 0) <= 1 ? 100 : 1)))}%</b></td>
    </tr>`).join('') : '<tr><td colspan="6">Nenhum projeto aberto encontrado.</td></tr>';

    $('homeWorkSummary').innerHTML = [
      metric('Projetos ativos', number(portfolio.active), 'success'),
      metric('Demandas no backlog', number(stats.plannerBacklog), stats.plannerBacklog ? 'warning' : 'success'),
      metric('Portfólio total', number(portfolio.total))
    ].join('');
    $('homeGlpiSummary').innerHTML = [
      metric('Abertos', number(glpi.open)),
      metric('Em risco de SLA', number(glpi.slaRisk), 'critical'),
      metric('Sem técnico', number(glpi.unassigned), 'warning'),
      metric('Última importação', glpi.lastImport || 'Não informada')
    ].join('');

    $('homeActions').innerHTML = (data.attention || []).slice(0, 7).map(action => `<a class="home-attention ${esc(action.severity)}" href="${esc(action.url || '#')}">
      <span class="home-attention-bar"></span>
      <span><strong>${esc(action.title)}</strong><small>${esc(action.detail)}</small></span>
      <span data-lucide="chevron-right"></span>
    </a>`).join('') || '<div class="home-empty">Nenhuma pendência crítica encontrada.</div>';
    window.lucide?.createIcons?.();
  }

  async function load() {
    try {
      const response = await fetch('/api/home/overview', { credentials:'same-origin' });
      const data = await response.json();
      if (!response.ok || data.ok === false) throw new Error(data.error || 'Falha ao carregar o resumo.');
      render(data);
    } catch (error) {
      $('homeGreeting').textContent = 'Não foi possível carregar o resumo';
      $('homeActions').innerHTML = `<div class="home-empty">${esc(error.message)}</div>`;
    }
  }
  setupInfoTips();
  load();
})();
