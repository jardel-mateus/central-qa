(function(){
  const V10 = window.CentralQAV10 = window.CentralQAV10 || {};
  V10.toast = function(msg, type=''){
    const old = document.querySelector('.v10-toast');
    if(old) old.remove();
    const el = document.createElement('div');
    el.className = 'v10-toast ' + type;
    el.textContent = msg;
    document.body.appendChild(el);
    setTimeout(()=>el.remove(), 4300);
  };
  V10.copyText = async function(text, ok='Copiado'){
    try { await navigator.clipboard.writeText(text || ''); V10.toast(ok); }
    catch(e) { V10.toast('Nao consegui copiar automaticamente.', 'warn'); }
  };
  V10.fetchJson = async function(url){
    const r = await fetch(url);
    if(!r.ok) throw new Error('HTTP ' + r.status);
    return await r.json();
  };

  const commands = [
    ['Dashboard','/dashboard','Visao executiva'],
    ['Planner QA','/planner','Demandas'],
    ['Planner Projetos','/planner_projetos','Projetos'],
    ['QA Center','/qa_center','Kiwi TCMS interno'],
    ['Relatorios','/relatorios','Memoriais'],
    ['Indicadores','/historico','Indicadores'],
    ['Alocacao','/alocacao','Capacidade'],
    ['Administracao','/config','Configuracao'],
    ['Logs','/logs','Suporte']
  ];

  function openPalette(){
    let p = document.querySelector('.v10-command-palette');
    if(!p){
      p = document.createElement('div');
      p.className = 'v10-command-palette';
      p.innerHTML = '<div class="v10-command-box"><input id="v10CommandInput" placeholder="Buscar tela ou acao... (ESC fecha)"><div class="v10-command-results" id="v10CommandResults"></div></div>';
      document.body.appendChild(p);
      p.addEventListener('click', e => { if(e.target === p) closePalette(); });
      p.querySelector('input').addEventListener('input', renderCommands);
    }
    p.classList.add('show');
    p.querySelector('input').value = '';
    renderCommands();
    setTimeout(()=>p.querySelector('input').focus(), 50);
  }
  function closePalette(){ document.querySelector('.v10-command-palette')?.classList.remove('show'); }
  function renderCommands(){
    const q = (document.getElementById('v10CommandInput')?.value || '').toLowerCase();
    const results = document.getElementById('v10CommandResults');
    if(!results) return;
    const rows = commands.filter(c => !q || (c[0] + ' ' + c[2]).toLowerCase().includes(q));
    results.innerHTML = rows.map(c => `<a class="v10-command-item" href="${c[1]}"><span><b>${c[0]}</b><br><small>${c[2]}</small></span><small>abrir -></small></a>`).join('') || '<div class="v10-command-item"><span>Nada encontrado</span></div>';
  }
  document.addEventListener('keydown', e => {
    if((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k'){ e.preventDefault(); openPalette(); }
    if(e.key === 'Escape') closePalette();
  });
  window.addEventListener('DOMContentLoaded', () => {
    const top = document.querySelector('.cq-top-actions');
    if(top && !document.getElementById('v10CmdBtn')){
      const b = document.createElement('button');
      b.id = 'v10CmdBtn';
      b.className = 'v10-mini-btn cq-desktop-only';
      b.type = 'button';
      b.textContent = 'Ctrl+K';
      b.title = 'Comandos rapidos';
      b.onclick = openPalette;
      top.prepend(b);
    }
  });
})();
