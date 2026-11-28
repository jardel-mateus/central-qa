(function () {
  const select = document.getElementById('platformProjectSelect');
  if (!select) return;

  const storageKey = 'centralqa_active_project';
  const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char => ({
    '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'
  }[char]));

  function selectedFromLocation() {
    const query = new URLSearchParams(window.location.search);
    return Number(query.get('project_id') || localStorage.getItem(storageKey) || 0);
  }

  function broadcast(projectId, project) {
    window.dispatchEvent(new CustomEvent('centralqa:project-change', {
      detail:{ projectId:Number(projectId), project:project || null }
    }));
  }

  async function load() {
    try {
      const response = await fetch('/api/platform/projects', { credentials:'same-origin' });
      const data = await response.json();
      if (!response.ok || data.ok === false) throw new Error(data.error || 'Falha ao carregar projetos.');
      const projects = data.rows || [];
      if (!projects.length) {
        select.innerHTML = '<option value="">Nenhum projeto</option>';
        select.disabled = true;
        return;
      }

      const requested = selectedFromLocation();
      const active = projects.find(project => Number(project.id) === requested) || projects[0];
      select.innerHTML = projects.map(project => `<option value="${project.id}" ${Number(project.id) === Number(active.id) ? 'selected' : ''}>${escapeHtml(project.project_key ? `${project.project_key} - ${project.name}` : project.name)}</option>`).join('');
      localStorage.setItem(storageKey, String(active.id));
      document.documentElement.dataset.activeProject = String(active.id);
      broadcast(active.id, active);
    } catch (error) {
      select.innerHTML = '<option value="">Projetos indisponiveis</option>';
      select.disabled = true;
    }
  }

  select.addEventListener('change', () => {
    const projectId = Number(select.value);
    if (!projectId) return;
    localStorage.setItem(storageKey, String(projectId));
    document.documentElement.dataset.activeProject = String(projectId);
    const project = { id:projectId, name:select.options[select.selectedIndex]?.textContent || '' };
    broadcast(projectId, project);

    if (window.location.pathname === '/inicio' || window.location.pathname === '/trabalho') {
      const url = new URL(window.location.href);
      url.searchParams.set('project_id', String(projectId));
      window.location.assign(`${url.pathname}${url.search}${url.hash}`);
    }
  });

  load();
})();
