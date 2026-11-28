(() => {
  const state = { users: [], catalog: null, selectedUserId: null, selectedDetail: null, permissionStates: {}, featureStates: {}, roleMatrix: {} };
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>'"]/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[ch]));
  const notify = (el, msg, ok=true) => { if(!el) return; el.textContent = msg; el.className = 'v12-feedback ' + (ok ? 'ok':'err'); };
  async function api(url, opts={}){
    const res = await fetch(url, { headers:{'Content-Type':'application/json'}, ...opts });
    let data = null; try { data = await res.json(); } catch(e){ data = {}; }
    if(!res.ok) throw new Error(data.error || 'Erro na requisição');
    return data;
  }
  function setTab(name){
    document.querySelectorAll('#accessTabs button').forEach(b => b.classList.toggle('active', b.dataset.tab === name));
    document.querySelectorAll('.v12-tab').forEach(t => t.classList.toggle('active', t.id === 'tab-' + name));
  }
  function summarize(){
    const total = state.users.length;
    const ativos = state.users.filter(u => u.is_active).length;
    const bloqueados = state.users.filter(u => u.locked_until).length;
    const pendentes = state.users.filter(u => u.must_change_password).length;
    const box = $('accessSummary');
    if(box) box.innerHTML = `<div><b>${total}</b><span>usuários</span></div><div><b>${ativos}</b><span>ativos</span></div><div><b>${bloqueados}</b><span>bloqueados</span></div><div><b>${pendentes}</b><span>com senha pendente</span></div>`;
  }
  function userBadge(u){
    if(!u.is_active) return '<span class="v12-badge danger">inativo</span>';
    if(u.locked_until) return '<span class="v12-badge warn">bloqueado</span>';
    if(u.must_change_password) return '<span class="v12-badge warn">trocar senha</span>';
    return '<span class="v12-badge ok">ativo</span>';
  }
  function renderUsers(){
    const q = ($('userSearch')?.value || '').toLowerCase();
    const list = $('usersList'); if(!list) return;
    const filtered = state.users.filter(u => `${u.name} ${u.username} ${u.email} ${u.role}`.toLowerCase().includes(q));
    list.innerHTML = filtered.map(u => `<div class="v12-user-row ${u.id === state.selectedUserId ? 'active':''}" data-user-id="${u.id}"><div><strong>${esc(u.name)}</strong><small>${esc(u.username)} · ${esc(String(u.role||'').toUpperCase())}</small><small>${esc(u.email || '')}</small></div><div class="v12-user-tags">${userBadge(u)}${u.overrides_count ? `<span class="v12-badge muted">${u.overrides_count} exceções</span>` : ''}</div></div>`).join('') || '<div class="v12-empty">Nenhum usuário encontrado.</div>';
    list.querySelectorAll('[data-user-id]').forEach(row => row.addEventListener('click', () => selectUser(Number(row.dataset.userId))));
  }
  function fillEditor(u){
    const isNew = !u;
    $('editorTitle').textContent = isNew ? 'Novo usuário' : 'Editar usuário';
    $('editorSubtitle').textContent = isNew ? 'Crie um acesso novo para a plataforma.' : `Último login: ${u.last_login_at || 'sem registro'}`;
    $('editorBadge').textContent = isNew ? 'novo' : (u.is_active ? 'ativo' : 'inativo');
    $('editorBadge').className = 'v12-badge ' + (isNew ? 'muted' : (u.is_active ? 'ok' : 'danger'));
    $('editUserId').value = u?.id || '';
    $('name').value = u?.name || '';
    $('username').value = u?.username || '';
    $('email').value = u?.email || '';
    $('role').value = u?.role || 'viewer';
    $('password').value = '';
    $('newPasswordWrap').style.display = isNew ? '' : 'none';
    $('is_active').value = String(u?.is_active ?? 1);
    $('must_change_password').value = String(u?.must_change_password ? 1 : 0);
    $('access_notes').value = u?.access_notes || '';
    $('btnResetPassword').style.display = isNew ? 'none' : '';
    $('btnUnlockUser').style.display = isNew ? 'none' : '';
    $('btnDisableUser').style.display = isNew ? 'none' : '';
  }
  async function selectUser(id){
    state.selectedUserId = id;
    const detail = await api(`/api/users/${id}`);
    state.selectedDetail = detail;
    fillEditor(detail);
    renderUsers();
    const sel = $('permissionUserSelect'); if(sel) sel.value = String(id);
    renderSelectedUserInfo();
    renderPermissions(detail);
  }
  async function loadUsers(){ state.users = await api('/api/users'); summarize(); renderUsers(); renderPermissionUserSelect(); if(state.selectedUserId && state.users.some(u => u.id === state.selectedUserId)) await selectUser(state.selectedUserId); }
  async function loadCatalog(){ state.catalog = await api('/api/access/catalog'); state.roleMatrix = JSON.parse(JSON.stringify(state.catalog.role_permissions || {})); renderRoleMatrix(); }
  function renderPermissionUserSelect(){
    const sel = $('permissionUserSelect'); if(!sel) return;
    sel.innerHTML = state.users.map(u => `<option value="${u.id}">${esc(u.name)} (${esc(u.username)})</option>`).join('');
    if(state.selectedUserId) sel.value = String(state.selectedUserId);
  }
  function renderSelectedUserInfo(){
    const box = $('selectedUserInfo'); if(!box) return;
    const u = state.selectedDetail || state.users.find(x => x.id === state.selectedUserId);
    if(!u){ box.innerHTML = '<div class="v12-empty">Selecione um usuário.</div>'; return; }
    box.innerHTML = `<b>${esc(u.name)}</b><br><span>${esc(u.username)} · ${esc(String(u.role||'').toUpperCase())}</span><br>${userBadge(u)}<p class="mt-2 text-slate-400">Admin sempre mantém acesso total para evitar bloqueio acidental.</p>`;
  }
  function renderPermissions(detail){
    if(!state.catalog || !detail) return;
    state.permissionStates = {};
    const grid = $('permissionsGrid');
    grid.innerHTML = (state.catalog.modules || []).map(m => {
      const p = detail.permissions?.[m.key] || {state:'inherit', inherited:false, effective:false};
      state.permissionStates[m.key] = p.state || 'inherit';
      const inherited = p.inherited ? 'herda: liberado' : 'herda: bloqueado';
      const effective = p.effective ? '<span class="v12-badge ok">acessa</span>' : '<span class="v12-badge danger">sem acesso</span>';
      const disabled = p.state === 'admin' ? 'disabled' : '';
      return `<div class="v12-permission-item" data-permission="${esc(m.key)}"><header><div><strong>${esc(m.icon || '')} ${esc(m.label)}</strong><small>${esc(m.key)} · ${inherited}</small></div>${effective}</header><div class="v12-state-buttons"><button ${disabled} data-state="inherit" class="${p.state==='inherit'||p.state==='admin'?'active':''}">Herdar</button><button ${disabled} data-state="allow" class="${p.state==='allow'?'active':''}">Permitir</button><button ${disabled} data-state="deny" class="${p.state==='deny'?'active':''}">Bloquear</button></div></div>`;
    }).join('');
    grid.querySelectorAll('.v12-state-buttons button').forEach(btn => btn.addEventListener('click', () => {
      const item = btn.closest('[data-permission]'); const key = item.dataset.permission;
      state.permissionStates[key] = btn.dataset.state;
      item.querySelectorAll('button').forEach(b => b.classList.toggle('active', b === btn));
    }));
    state.featureStates = {...(detail.features || {})};
    const fgrid = $('featureGrid');
    fgrid.innerHTML = (state.catalog.feature_flags || []).map(f => `<div class="v12-feature-item"><header><div><strong>${esc(f.label)}</strong><small>${esc(f.group)} · ${esc(f.key)}</small></div></header><label><input type="checkbox" data-feature="${esc(f.key)}" ${state.featureStates[f.key] ? 'checked':''}> habilitar flag</label></div>`).join('');
    fgrid.querySelectorAll('[data-feature]').forEach(ch => ch.addEventListener('change', () => { state.featureStates[ch.dataset.feature] = ch.checked; }));
  }
  function renderRoleMatrix(){
    const box = $('roleMatrix'); if(!box || !state.catalog) return;
    const roles = state.catalog.roles || [];
    const mods = state.catalog.modules || [];
    box.innerHTML = `<table class="v12-table"><thead><tr><th>Tela</th>${roles.map(r => `<th>${esc(r.toUpperCase())}</th>`).join('')}</tr></thead><tbody>${mods.map(m => `<tr><td><b>${esc(m.icon||'')} ${esc(m.label)}</b><br><small>${esc(m.key)}</small></td>${roles.map(r => `<td><label class="v12-toggle"><input type="checkbox" data-role="${esc(r)}" data-perm="${esc(m.key)}" ${state.roleMatrix?.[r]?.[m.key] ? 'checked':''} ${r==='admin'?'disabled':''}> liberar</label></td>`).join('')}</tr>`).join('')}</tbody></table>`;
    box.querySelectorAll('input[data-role]').forEach(ch => ch.addEventListener('change', () => { const r=ch.dataset.role,p=ch.dataset.perm; state.roleMatrix[r] = state.roleMatrix[r] || {}; state.roleMatrix[r][p] = ch.checked; }));
  }
  async function saveRoleMatrix(){
    const roles = Object.keys(state.roleMatrix || {}).filter(r => r !== 'admin');
    for(const role of roles){
      const permissions = Object.entries(state.roleMatrix[role] || {}).filter(([,v]) => !!v).map(([k]) => k);
      await api('/api/roles/modules', {method:'POST', body:JSON.stringify({role, permissions})});
    }
    notify($('roleFeedback'), 'Matriz de perfis salva. Usuários sem exceção herdam essas regras.', true);
    await loadCatalog();
    if(state.selectedUserId) await selectUser(state.selectedUserId);
  }
  async function saveUser(){
    const id = $('editUserId').value;
    const payload = {name:$('name').value, username:$('username').value, email:$('email').value, role:$('role').value, is_active:$('is_active').value==='1', must_change_password:$('must_change_password').value==='1', access_notes:$('access_notes').value};
    try{
      if(id){ await api(`/api/users/${id}`, {method:'PUT', body:JSON.stringify(payload)}); notify($('userFeedback'), 'Usuário atualizado.', true); }
      else { payload.password = $('password').value; await api('/api/users', {method:'POST', body:JSON.stringify(payload)}); notify($('userFeedback'), 'Usuário criado.', true); fillEditor(null); }
      await loadUsers();
    }catch(e){ notify($('userFeedback'), e.message, false); }
  }
  async function resetPassword(){
    const id = $('editUserId').value; if(!id) return;
    const manual = prompt('Digite uma nova senha ou deixe em branco para gerar automaticamente:');
    if(manual === null) return;
    try{
      const data = await api(`/api/users/${id}/reset-password`, {method:'POST', body:JSON.stringify({password:manual, must_change_password:true})});
      if(data.temporary_password){ alert('Senha temporária gerada: ' + data.temporary_password + '\nCopie e envie ao usuário com segurança.'); }
      notify($('userFeedback'), 'Senha resetada e usuário desbloqueado.', true); await loadUsers();
    }catch(e){ notify($('userFeedback'), e.message, false); }
  }
  async function unlockUser(){ const id=$('editUserId').value; if(!id) return; try{ await api(`/api/users/${id}/unlock`, {method:'POST', body:'{}'}); notify($('userFeedback'), 'Usuário desbloqueado.', true); await loadUsers(); }catch(e){ notify($('userFeedback'), e.message, false); } }
  async function disableUser(){ const id=$('editUserId').value; if(!id) return; if(!confirm('Desativar este usuário? Ele não conseguirá acessar a plataforma.')) return; try{ await api(`/api/users/${id}`, {method:'PUT', body:JSON.stringify({is_active:false})}); notify($('userFeedback'), 'Usuário desativado.', true); await loadUsers(); }catch(e){ notify($('userFeedback'), e.message, false); } }
  async function savePermissions(){
    const id = $('permissionUserSelect').value || state.selectedUserId; if(!id) return;
    try{
      const permissions = {}; Object.entries(state.permissionStates).forEach(([k,v]) => permissions[k] = v);
      await api(`/api/users/${id}/permissions`, {method:'POST', body:JSON.stringify({permissions, features:state.featureStates})});
      notify($('permFeedback'), 'Permissões salvas.', true); await loadUsers(); await selectUser(Number(id));
    }catch(e){ notify($('permFeedback'), e.message, false); }
  }
  async function clearOverrides(){
    Object.keys(state.permissionStates).forEach(k => state.permissionStates[k] = 'inherit');
    Object.keys(state.featureStates).forEach(k => state.featureStates[k] = false);
    await savePermissions();
  }
  async function loadAudits(){
    try{
      const logins = await api('/api/login-audit?limit=80');
      $('loginAudit').innerHTML = logins.map(a => `<div class="v12-audit-item"><strong>${a.success ? '✅' : '❌'} ${esc(a.username || 'sem usuário')}</strong><small>${esc(a.created_at || '')} · ${esc(a.ip || '')}</small><small>${esc(a.reason || '')}</small></div>`).join('') || '<div class="v12-empty">Sem auditoria de login.</div>';
    }catch(e){ $('loginAudit').innerHTML = `<div class="v12-empty">${esc(e.message)}</div>`; }
    try{
      const access = await api('/api/access-audit?limit=80');
      $('accessAudit').innerHTML = access.map(a => `<div class="v12-audit-item"><strong>${esc(a.action || '')}</strong><small>${esc(a.created_at || '')} · por ${esc(a.actor || '')} → ${esc(a.target_user || '')}</small><small>${esc(a.detail || '')}</small></div>`).join('') || '<div class="v12-empty">Sem alterações registradas.</div>';
    }catch(e){ $('accessAudit').innerHTML = `<div class="v12-empty">${esc(e.message)}</div>`; }
  }
  function bind(){
    document.querySelectorAll('#accessTabs button').forEach(b => b.addEventListener('click', () => { setTab(b.dataset.tab); if(b.dataset.tab === 'audit') loadAudits(); }));
    $('btnReloadAll')?.addEventListener('click', init);
    $('btnNewUser')?.addEventListener('click', () => { state.selectedUserId = null; state.selectedDetail = null; fillEditor(null); renderUsers(); setTab('users'); });
    $('userSearch')?.addEventListener('input', renderUsers);
    $('btnSaveUser')?.addEventListener('click', saveUser);
    $('btnResetPassword')?.addEventListener('click', resetPassword);
    $('btnUnlockUser')?.addEventListener('click', unlockUser);
    $('btnDisableUser')?.addEventListener('click', disableUser);
    $('permissionUserSelect')?.addEventListener('change', e => selectUser(Number(e.target.value)));
    $('btnSavePermissions')?.addEventListener('click', savePermissions);
    $('btnClearOverrides')?.addEventListener('click', clearOverrides);
    $('btnSaveRoleMatrix')?.addEventListener('click', saveRoleMatrix);
    $('btnRefreshLoginAudit')?.addEventListener('click', loadAudits);
    $('btnRefreshAccessAudit')?.addEventListener('click', loadAudits);
  }
  async function init(){
    try{
      await loadCatalog();
      await loadUsers();
      if(state.users.length && !state.selectedUserId) await selectUser(state.users[0].id); else fillEditor(null);
      await loadAudits();
    }catch(e){ console.error(e); notify($('userFeedback'), e.message, false); }
  }
  bind(); init();
})();
