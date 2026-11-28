(function () {
  const apiBase = '/api/work';
  const $ = id => document.getElementById(id);
  const initialQuery = new URLSearchParams(window.location.search);
  const initialProjectId = Number(initialQuery.get('project_id') || localStorage.getItem('centralqa_active_project') || 0);
  const initialMilestoneId = Number(initialQuery.get('milestone_id') || 0);
  const initialItemId = Number(initialQuery.get('item_id') || 0);
  const state = { bootstrap:null, items:[], view:'list', selected:null, page:1, pagination:null, summary:null, projectId:initialProjectId, initialItemId };
  const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[char]));

  function icons() {
    if (window.lucide && typeof window.lucide.createIcons === 'function') window.lucide.createIcons();
  }

  async function api(path, options={}) {
    const init = Object.assign({ headers:{} }, options);
    if (init.body && !(init.body instanceof FormData)) {
      init.headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(init.body);
    }
    const response = await fetch(`${apiBase}${path}`, init);
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data.ok === false) throw new Error(data.error || `Erro ${response.status}`);
    return data;
  }

  function toast(message) {
    const box = $('workToast');
    box.textContent = message;
    box.classList.add('show');
    window.setTimeout(() => box.classList.remove('show'), 2200);
  }

  function priorityKey(priority) {
    const value = String(priority || 'medium').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    if (value === 'critica' || value === 'critical') return 'critical';
    if (value === 'alta' || value === 'high') return 'high';
    if (value === 'baixa' || value === 'low') return 'low';
    return 'medium';
  }

  function priorityDot(priority) {
    return `<span class="work-priority ${priorityKey(priority)}"></span>`;
  }

  function statusClass(status) {
    const normalized = String(status || '').toLowerCase();
    return normalized.includes('concl') ? 'done' : normalized.includes('bloq') ? 'blocked' : '';
  }

  function filters() {
    return {
      project_id:state.projectId || '',
      q:$('workSearch').value.trim(),
      status:$('workStatusFilter').value === '__open' ? '' : $('workStatusFilter').value,
      open:$('workStatusFilter').value === '__open' ? '1' : '',
      assignee:$('workAssigneeFilter').value,
      priority:$('workPriorityFilter').value,
      sprint_id:$('workSprintFilter').value === 'backlog' ? '' : $('workSprintFilter').value,
      milestone_id:$('workMilestoneFilter').value,
      backlog:$('workSprintFilter').value === 'backlog' ? '1' : ''
    };
  }

  async function loadItems() {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(filters())) if (value) query.set(key, value);
    query.set('page', String(state.page));
    query.set('page_size', '100');
    const data = await api(`/items?${query}`);
    state.items = data.rows || [];
    state.pagination = data.pagination || null;
    state.summary = data.summary || null;
    renderKpis();
    renderContent();
  }

  function renderKpis() {
    const items = state.items;
    const total = Number(state.summary && state.summary.total || items.length);
    const blocked = items.filter(item => String(item.status).toLowerCase().includes('bloq')).length;
    const done = items.filter(item => String(item.status).toLowerCase().includes('concl')).length;
    const critical = items.filter(item => ['critical','high'].includes(priorityKey(item.priority))).length;
    const points = items.reduce((sum, item) => sum + Number(item.story_points || 0), 0);
    $('workKpis').innerHTML = [
      ['Itens no filtro', total, 'demandas encontradas'],
      ['Risco alto', critical, 'critical ou high'],
      ['Bloqueados', blocked, 'precisam de ação'],
      ['Concluídos', done, 'no filtro atual'],
      ['Story points', points, 'esforço estimado']
    ].map(item => `<article class="work-kpi"><span>${item[0]}</span><strong>${item[1]}</strong><small>${item[2]}</small></article>`).join('');
  }

  function card(item) {
    return `<button class="work-card" type="button" draggable="true" data-work-id="${item.id}">
      <span class="work-card-top"><span class="work-card-key">${escapeHtml(item.issue_key)}</span><span class="work-card-type">${escapeHtml(item.type)}</span></span>
      <h3>${escapeHtml(item.title)}</h3>
      ${item.milestone_name ? `<span class="work-card-release">${escapeHtml(item.milestone_name)}</span>` : ''}
      <span class="work-card-foot"><span>${priorityDot(item.priority)} ${escapeHtml(item.priority || 'Medium')}</span><span>${escapeHtml(item.assignee || 'Sem responsável')}</span></span>
    </button>`;
  }

  function renderBoard() {
    const statuses = state.bootstrap.statuses || [];
    $('workContent').innerHTML = `<div class="work-scroll-top" aria-label="Rolagem horizontal do quadro"><div></div></div><div class="work-board">${statuses.map(status => {
      const rows = state.items.filter(item => String(item.status || 'Backlog') === status);
      return `<section class="work-column" data-status="${escapeHtml(status)}"><header class="work-column-head"><strong>${escapeHtml(status)}</strong><span>${rows.length}</span></header><div class="work-column-body" data-drop-status="${escapeHtml(status)}">${rows.map(card).join('')}</div></section>`;
    }).join('')}</div>`;
    bindBoardScroll();
    bindCards();
  }

  function bindBoardScroll() {
    const board = document.querySelector('.work-board');
    const top = document.querySelector('.work-scroll-top');
    const track = top && top.firstElementChild;
    if (!board || !top || !track) return;
    let syncing = false;
    const measure = () => {
      track.style.width = `${board.scrollWidth}px`;
      top.hidden = board.scrollWidth <= board.clientWidth + 1;
      top.scrollLeft = board.scrollLeft;
    };
    top.addEventListener('scroll', () => {
      if (syncing) return;
      syncing = true;
      board.scrollLeft = top.scrollLeft;
      requestAnimationFrame(() => { syncing = false; });
    });
    board.addEventListener('scroll', () => {
      if (syncing) return;
      syncing = true;
      top.scrollLeft = board.scrollLeft;
      requestAnimationFrame(() => { syncing = false; });
    });
    if (window.__workBoardResizeObserver) window.__workBoardResizeObserver.disconnect();
    if (window.ResizeObserver) {
      window.__workBoardResizeObserver = new ResizeObserver(measure);
      window.__workBoardResizeObserver.observe(board);
    }
    window.addEventListener('resize', measure, { once:true });
    requestAnimationFrame(measure);
  }

  function renderList() {
    $('workContent').innerHTML = state.items.length ? `<div class="work-table-wrap"><table class="work-table"><thead><tr><th>Chave</th><th>Tipo</th><th>Título</th><th>Status</th><th>Prioridade</th><th>Responsável</th><th>Sprint</th><th>Entrega</th><th>Prazo</th></tr></thead><tbody>
      ${state.items.map(item => `<tr data-open-work="${item.id}"><td><strong>${escapeHtml(item.issue_key)}</strong></td><td>${escapeHtml(item.type)}</td><td>${escapeHtml(item.title)}</td><td><span class="work-status ${statusClass(item.status)}">${escapeHtml(item.status)}</span></td><td>${priorityDot(item.priority)} ${escapeHtml(item.priority)}</td><td>${escapeHtml(item.assignee || '-')}</td><td>${escapeHtml(item.sprint_name || 'Backlog')}</td><td>${escapeHtml(item.milestone_name || '-')}</td><td>${escapeHtml(item.due_date || '-')}</td></tr>`).join('')}
    </tbody></table></div>` : '<div class="work-empty">Nenhum item encontrado.</div>';
    bindOpenRows();
  }

  function renderBacklog() {
    const groups = [
      ['Sem sprint', state.items.filter(item => !item.sprint_id)],
      ...(state.bootstrap.sprints || []).map(sprint => [sprint.name, state.items.filter(item => Number(item.sprint_id) === Number(sprint.id))])
    ].filter(([, rows]) => rows.length);
    $('workContent').innerHTML = groups.length ? `<div class="work-backlog-groups">${groups.map(([name, rows]) => `<section class="work-backlog-group"><header class="work-backlog-head"><h2>${escapeHtml(name)}</h2><span>${rows.length} item(ns)</span></header>${rows.map(item => `<div class="work-backlog-row" data-open-work="${item.id}"><strong>${escapeHtml(item.issue_key)}</strong><span>${escapeHtml(item.type)}</span><span>${escapeHtml(item.title)}</span><span>${escapeHtml(item.assignee || 'Sem responsável')}</span><span class="work-status ${statusClass(item.status)}">${escapeHtml(item.status)}</span></div>`).join('')}</section>`).join('')}</div>` : '<div class="work-empty">Nenhum item no backlog.</div>';
    bindOpenRows();
  }

  function renderContent() {
    if (state.view === 'list') renderList();
    else if (state.view === 'backlog') renderBacklog();
    else renderBoard();
    renderPager();
    icons();
  }

  function renderPager() {
    const pagination = state.pagination;
    if (!pagination || pagination.pages <= 1) return;
    $('workContent').insertAdjacentHTML('beforeend', `<nav class="work-pager" aria-label="Paginacao">
      <button class="work-button secondary" type="button" data-work-page="${pagination.page - 1}" ${pagination.page <= 1 ? 'disabled' : ''}><span data-lucide="chevron-left"></span> Anterior</button>
      <span>Pagina ${pagination.page} de ${pagination.pages} · ${pagination.total} item(ns)</span>
      <button class="work-button secondary" type="button" data-work-page="${pagination.page + 1}" ${pagination.page >= pagination.pages ? 'disabled' : ''}>Proxima <span data-lucide="chevron-right"></span></button>
    </nav>`);
    document.querySelectorAll('[data-work-page]').forEach(button => button.addEventListener('click', async () => {
      state.page = Number(button.dataset.workPage || 1);
      await loadItems();
    }));
  }

  function bindOpenRows() {
    document.querySelectorAll('[data-open-work]').forEach(row => row.addEventListener('click', () => openDetail(row.dataset.openWork)));
  }

  function bindCards() {
    document.querySelectorAll('[data-work-id]').forEach(item => {
      item.addEventListener('click', () => openDetail(item.dataset.workId));
      item.addEventListener('dragstart', event => event.dataTransfer.setData('text/plain', item.dataset.workId));
    });
    document.querySelectorAll('[data-drop-status]').forEach(column => {
      column.addEventListener('dragover', event => { event.preventDefault(); column.classList.add('is-over'); });
      column.addEventListener('dragleave', () => column.classList.remove('is-over'));
      column.addEventListener('drop', async event => {
        event.preventDefault();
        column.classList.remove('is-over');
        const id = event.dataTransfer.getData('text/plain');
        if (!id) return;
        await api(`/items/${id}/transition`, { method:'POST', body:{ status:column.dataset.dropStatus } });
        toast('Status atualizado.');
        await loadItems();
      });
    });
  }

  function userOptions(selected='') {
    const values = new Set((state.bootstrap.assignees || []).filter(value => value !== 'Sem responsavel'));
    (state.bootstrap.users || []).forEach(user => values.add(user.name || user.username));
    return `<option value="">Sem responsável</option>${[...values].sort().map(value => `<option ${String(value) === String(selected) ? 'selected' : ''}>${escapeHtml(value)}</option>`).join('')}`;
  }

  function sprintOptions(selected='') {
    return `<option value="">Backlog</option>${(state.bootstrap.sprints || []).map(sprint => `<option value="${sprint.id}" ${Number(sprint.id) === Number(selected) ? 'selected' : ''}>${escapeHtml(sprint.name)} (${escapeHtml(sprint.status)})</option>`).join('')}`;
  }

  function milestoneOptions(selected='') {
    return `<option value="">Sem entrega</option>${(state.bootstrap.milestones || []).map(milestone => `<option value="${milestone.id}" ${Number(milestone.id) === Number(selected) ? 'selected' : ''}>${escapeHtml(milestone.name)}${milestone.is_completed ? ' (concluída)' : ''}</option>`).join('')}`;
  }

  function parentOptions(selected='', currentId='') {
    return `<option value="">Sem item pai</option>${state.items.filter(item => Number(item.id) !== Number(currentId)).map(item => `<option value="${item.id}" ${Number(item.id) === Number(selected) ? 'selected' : ''}>${escapeHtml(item.issue_key)} - ${escapeHtml(item.title)}</option>`).join('')}`;
  }

  function openForm(item={}) {
    const dialog = $('workDialog');
    $('workDialogBody').innerHTML = `<div class="work-dialog-body">
      <div class="work-dialog-title"><span>${item.id ? escapeHtml(item.issue_key) : 'Novo item'}</span><h2>${item.id ? 'Editar item de trabalho' : 'Criar item de trabalho'}</h2><p>Centralize escopo, prioridade, responsável, sprint e prazo.</p></div>
      <form class="work-form" id="workItemForm" data-id="${item.id || ''}">
        <label class="full">Título<input name="title" value="${escapeHtml(item.title || '')}" required></label>
        <label>Tipo<select name="type">${['Epic','Story','Task','Bug','Subtask'].map(value => `<option ${item.type === value ? 'selected' : ''}>${value}</option>`).join('')}</select></label>
        <label>Prioridade<select name="priority">${['Critical','High','Medium','Low'].map(value => `<option ${item.priority === value ? 'selected' : ''}>${value}</option>`).join('')}</select></label>
        <label>Status<select name="status">${(state.bootstrap.statuses || []).map(value => `<option ${item.status === value ? 'selected' : ''}>${escapeHtml(value)}</option>`).join('')}</select></label>
        <label>Responsável<select name="assignee">${userOptions(item.assignee)}</select></label>
        <label>Sprint<select name="sprint_id">${sprintOptions(item.sprint_id)}</select></label>
        <label>Entrega<select name="milestone_id">${milestoneOptions(item.milestone_id)}</select></label>
        <label>Item pai<select name="parent_id">${parentOptions(item.parent_id, item.id)}</select></label>
        <label>Componente<input name="component" value="${escapeHtml(item.component || '')}"></label>
        <label>Story points<input name="story_points" type="number" min="0" step="0.5" value="${escapeHtml(item.story_points || '')}"></label>
        <label>Prazo<input name="due_date" type="date" value="${escapeHtml(item.due_date || '')}"></label>
        <label>Épico<input name="epic" value="${escapeHtml(item.epic || '')}"></label>
        <label class="full">Labels<input name="labels" value="${escapeHtml((item.labels || []).join(', '))}" placeholder="qa, release, produção"></label>
        <label class="full">Descrição<textarea name="description">${escapeHtml(item.description || '')}</textarea></label>
        <div class="work-form-actions"><button class="work-button secondary" type="button" data-work-close>Cancelar</button><button class="work-button primary" type="submit">Salvar item</button></div>
      </form>
    </div>`;
    bindDialogClose();
    $('workItemForm').addEventListener('submit', saveItem);
    if (!dialog.open) dialog.showModal();
    icons();
  }

  async function saveItem(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const body = Object.fromEntries(new FormData(form).entries());
    body.project_id = state.projectId || null;
    body.labels = String(body.labels || '').split(',').map(value => value.trim()).filter(Boolean);
    const id = form.dataset.id;
    await api(id ? `/items/${id}` : '/items', { method:id ? 'PUT' : 'POST', body });
    $('workDialog').close();
    toast(id ? 'Item atualizado.' : 'Item criado.');
    await loadBootstrap();
    await loadItems();
  }

  async function openDetail(id) {
    const data = await api(`/items/${id}`);
    state.selected = data.item;
    const item = data.item;
    $('workDialogBody').innerHTML = `<div class="work-detail">
      <main class="work-detail-main">
        <header class="work-detail-title"><small>${escapeHtml(item.issue_key)} · ${escapeHtml(item.type)}</small><h2>${escapeHtml(item.title)}</h2></header>
        <div class="work-actions"><button class="work-button secondary" type="button" id="workEditItem"><span data-lucide="pencil"></span> Editar</button><button class="work-button secondary" type="button" id="workAddSubtask"><span data-lucide="git-branch-plus"></span> Subtarefa</button><button class="work-button primary" type="button" id="workCreateCase"><span data-lucide="flask-conical"></span> Criar caso de teste</button><button class="work-icon-button" type="button" id="workArchiveItem" title="Arquivar"><span data-lucide="archive"></span></button></div>
        <section class="work-detail-section"><h3>Descrição</h3><div class="work-detail-description">${escapeHtml(item.description || 'Sem descrição.')}</div></section>
        <section class="work-detail-section"><h3>Rastreabilidade QA</h3><div class="work-trace-grid"><a href="/qa_center/cases"><strong>${data.traceability.cases}</strong><span>casos vinculados</span></a><a href="/qa_center/runs"><strong>${data.traceability.results}</strong><span>resultados</span></a><a href="/qa_center/defects"><strong>${data.traceability.defects}</strong><span>defeitos</span></a></div></section>
        <section class="work-detail-section"><h3>Subtarefas</h3><div>${data.subtasks.length ? data.subtasks.map(subtask => `<div class="work-subtask" data-open-work="${subtask.id}"><span><strong>${escapeHtml(subtask.issue_key)}</strong> ${escapeHtml(subtask.title)}</span><span class="work-status ${statusClass(subtask.status)}">${escapeHtml(subtask.status)}</span></div>`).join('') : '<div class="work-empty">Nenhuma subtarefa.</div>'}</div></section>
        <section class="work-detail-section"><h3>Comentários</h3><form class="work-comment-form" id="workCommentForm"><textarea name="body" placeholder="Registre decisão, impedimento ou atualização" required></textarea><button class="work-button primary" type="submit">Comentar</button></form><div>${data.comments.map(comment => `<article class="work-comment"><strong>${escapeHtml(comment.author_name)}</strong><time>${escapeHtml(String(comment.created_at || '').slice(0,16).replace('T',' '))}</time><p>${escapeHtml(comment.body)}</p></article>`).join('')}</div></section>
      </main>
      <aside class="work-detail-side">
        <h3>Detalhes</h3><dl class="work-detail-meta"><dt>Status</dt><dd><span class="work-status ${statusClass(item.status)}">${escapeHtml(item.status)}</span></dd><dt>Prioridade</dt><dd>${priorityDot(item.priority)} ${escapeHtml(item.priority)}</dd><dt>Responsável</dt><dd>${escapeHtml(item.assignee || '-')}</dd><dt>Sprint</dt><dd>${escapeHtml(item.sprint_name || 'Backlog')}</dd><dt>Entrega</dt><dd>${escapeHtml(item.milestone_name || '-')}</dd><dt>Story points</dt><dd>${escapeHtml(item.story_points || '0')}</dd><dt>Componente</dt><dd>${escapeHtml(item.component || '-')}</dd><dt>Prazo</dt><dd>${escapeHtml(item.due_date || '-')}</dd><dt>Pai</dt><dd>${escapeHtml(item.parent_key || '-')}</dd></dl>
        <section class="work-detail-section"><h3>Vínculos</h3><form class="work-link-form" id="workLinkForm"><select name="relationship"><option>relates to</option><option>blocks</option><option>is blocked by</option><option>duplicates</option><option>tests</option></select><input name="target_ref" placeholder="CQA-123 ou URL" required><button class="work-icon-button" title="Adicionar"><span data-lucide="plus"></span></button></form><div class="work-link-list">${data.links.map(link => `<div class="work-link"><span>${escapeHtml(link.relationship)} <strong>${escapeHtml(link.target_ref || link.target_url)}</strong></span><button class="work-icon-button" data-delete-link="${link.id}" title="Remover"><span data-lucide="trash-2"></span></button></div>`).join('')}</div></section>
        <section class="work-detail-section"><h3>Histórico</h3><div>${data.events.slice(0,12).map(event => `<div class="work-comment"><strong>${escapeHtml(event.actor_name)}</strong><time>${escapeHtml(String(event.created_at || '').slice(0,16).replace('T',' '))}</time><p>${escapeHtml(event.action)} ${escapeHtml(event.field || '')}${event.new_value ? `: ${escapeHtml(event.new_value)}` : ''}</p></div>`).join('')}</div></section>
      </aside>
    </div>`;
    bindDialogClose();
    $('workEditItem').addEventListener('click', () => openForm(item));
    $('workAddSubtask').addEventListener('click', () => openForm({ type:'Subtask', parent_id:item.id, status:'Backlog' }));
    $('workCreateCase').addEventListener('click', async () => {
      const result = await api(`/items/${item.id}/test-case`, { method:'POST', body:{} });
      toast(result.created ? 'Caso criado e vinculado.' : 'Esta demanda já possui um caso vinculado.');
      window.location.href = `/qa_center/cases/${result.id}`;
    });
    $('workArchiveItem').addEventListener('click', async () => {
      if (!confirm('Arquivar este item? Ele deixará de aparecer nos planners ativos.')) return;
      await api(`/items/${item.id}`, { method:'DELETE' });
      $('workDialog').close();
      toast('Item arquivado.');
      await loadItems();
    });
    $('workCommentForm').addEventListener('submit', async event => {
      event.preventDefault();
      await api(`/items/${item.id}/comments`, { method:'POST', body:Object.fromEntries(new FormData(event.currentTarget).entries()) });
      await openDetail(item.id);
    });
    $('workLinkForm').addEventListener('submit', async event => {
      event.preventDefault();
      const body = Object.fromEntries(new FormData(event.currentTarget).entries());
      body.target_type = String(body.target_ref).startsWith('http') ? 'url' : 'issue';
      if (body.target_type === 'url') body.target_url = body.target_ref;
      await api(`/items/${item.id}/links`, { method:'POST', body });
      await openDetail(item.id);
    });
    document.querySelectorAll('[data-delete-link]').forEach(button => button.addEventListener('click', async () => {
      await api(`/links/${button.dataset.deleteLink}`, { method:'DELETE' });
      await openDetail(item.id);
    }));
    bindOpenRows();
    if (!$('workDialog').open) $('workDialog').showModal();
    icons();
  }

  function openSprintForm() {
    $('workDialogBody').innerHTML = `<div class="work-dialog-body"><div class="work-dialog-title"><span>Planejamento</span><h2>Nova sprint</h2><p>A sprint organiza o conjunto de itens que o time pretende concluir no período.</p></div><form class="work-form" id="workSprintForm"><label class="full">Nome<input name="name" required></label><label>Início<input type="date" name="start_on"></label><label>Fim<input type="date" name="end_on"></label><label>Status<select name="status"><option>Planned</option><option>Active</option><option>Closed</option></select></label><label>Entrega<select name="milestone_id">${milestoneOptions()}</select></label><label class="full">Objetivo<textarea name="goal"></textarea></label><div class="work-form-actions"><button class="work-button secondary" type="button" data-work-close>Cancelar</button><button class="work-button primary" type="submit">Criar sprint</button></div></form></div>`;
    bindDialogClose();
    $('workSprintForm').addEventListener('submit', async event => {
      event.preventDefault();
      const body = Object.fromEntries(new FormData(event.currentTarget).entries());
      body.project_id = state.projectId || null;
      await api('/sprints', { method:'POST', body });
      $('workDialog').close();
      toast('Sprint criada.');
      await loadBootstrap();
      await loadItems();
    });
    if (!$('workDialog').open) $('workDialog').showModal();
  }

  function bindDialogClose() {
    document.querySelectorAll('[data-work-close]').forEach(button => button.addEventListener('click', () => $('workDialog').close()));
  }

  async function loadBootstrap() {
    state.bootstrap = await api(`/bootstrap${state.projectId ? `?project_id=${state.projectId}` : ''}`);
    if (!state.projectId && state.bootstrap.activeProjectId) {
      state.projectId = Number(state.bootstrap.activeProjectId);
      localStorage.setItem('centralqa_active_project', String(state.projectId));
    }
    const project = (state.bootstrap.projects || []).find(item => Number(item.id) === Number(state.projectId));
    if ($('workProjectPill')) $('workProjectPill').textContent = project ? `Base: ${project.name}` : 'Todas as bases';
    const currentStatus = $('workStatusFilter').value || '__open';
    $('workStatusFilter').innerHTML = `<option value="__open">Somente em aberto</option><option value="">Todos os status</option>${state.bootstrap.statuses.map(status => `<option>${escapeHtml(status)}</option>`).join('')}`;
    $('workStatusFilter').value = currentStatus;
    $('workAssigneeFilter').innerHTML = `<option value="">Todos os responsáveis</option>${state.bootstrap.assignees.map(value => `<option>${escapeHtml(value)}</option>`).join('')}`;
    $('workSprintFilter').innerHTML = `<option value="">Todas as sprints</option><option value="backlog">Backlog sem sprint</option>${state.bootstrap.sprints.map(sprint => `<option value="${sprint.id}">${escapeHtml(sprint.name)}</option>`).join('')}`;
    $('workMilestoneFilter').innerHTML = `<option value="">Todas as entregas</option>${(state.bootstrap.milestones || []).map(milestone => `<option value="${milestone.id}">${escapeHtml(milestone.name)}</option>`).join('')}`;
    if (initialMilestoneId && !state.__initialMilestoneApplied) {
      $('workMilestoneFilter').value = String(initialMilestoneId);
      state.__initialMilestoneApplied = true;
    }
  }

  async function applyFilters() {
    state.page = 1;
    await loadItems();
  }

  let searchTimer = null;
  $('workSearch').addEventListener('input', () => { clearTimeout(searchTimer); searchTimer = setTimeout(applyFilters, 250); });
  ['workStatusFilter','workAssigneeFilter','workPriorityFilter','workSprintFilter','workMilestoneFilter'].forEach(id => $(id).addEventListener('change', applyFilters));
  document.querySelectorAll('[data-work-view]').forEach(button => button.addEventListener('click', () => {
    document.querySelectorAll('[data-work-view]').forEach(item => item.classList.remove('active'));
    button.classList.add('active');
    state.view = button.dataset.workView;
    renderContent();
  }));
  $('workNewItem').addEventListener('click', () => openForm());
  $('workNewSprint').addEventListener('click', openSprintForm);
  $('workRefresh').addEventListener('click', async () => { await loadBootstrap(); await loadItems(); toast('Dados atualizados.'); });
  $('workDialog').addEventListener('click', event => {
    if (event.target === $('workDialog')) $('workDialog').close();
  });
  window.addEventListener('centralqa:project-change', async event => {
    const projectId = Number(event.detail && event.detail.projectId || 0);
    if (!projectId || projectId === state.projectId) return;
    state.projectId = projectId;
    state.page = 1;
    await loadBootstrap();
    await loadItems();
  });

  (async function start() {
    try {
      await loadBootstrap();
      await loadItems();
      if (state.initialItemId) {
        const id = state.initialItemId;
        state.initialItemId = 0;
        await openDetail(id);
      }
      icons();
    } catch (error) {
      $('workContent').innerHTML = `<div class="work-empty">${escapeHtml(error.message)}</div>`;
    }
  })();
})();
