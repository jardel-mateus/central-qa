/* Central QA V7 — melhorias de UX seguras, sem alterar regras dos módulos */
(function(){
  if(window.__centralQaV7Loaded) return;
  window.__centralQaV7Loaded = true;

  function endpointFromPath(){
    const p = location.pathname.replace(/^\//,'') || 'dashboard';
    if(p.startsWith('qa_center')) return 'qa_center';
    if(p.startsWith('planner_projetos')) return 'planner_projetos';
    if(p.startsWith('planner')) return 'planner';
    if(p.startsWith('pipeline')) return 'indicadores';
    return p.split('/')[0] || 'dashboard';
  }

  function updateTopbarTitle(){
    const current = document.querySelector('.cq-page-title');
    if(!current) return;
    const isDefault = !current.textContent.trim() || current.textContent.trim() === 'Painel de Qualidade';
    if(!isDefault) return;
    const h = document.querySelector('.cq-content h1, .tituloPrincipal, .secTitle');
    if(h && h.textContent.trim()) current.textContent = h.textContent.trim().replace(/\s+/g,' ').slice(0,80);
  }

  function markPage(){
    document.body.dataset.v7Page = endpointFromPath();
  }

  function enhanceWideTables(){
    document.querySelectorAll('table').forEach(tbl => {
      tbl.classList.add('v7-table');
      const parent = tbl.parentElement;
      if(parent && !parent.classList.contains('v7-table-safe') && !parent.classList.contains('overflow-x-auto') && !parent.classList.contains('table-wrap') && !parent.classList.contains('tabelaWrapper') && !parent.classList.contains('qa-table-wrap')){
        parent.classList.add('v7-table-safe');
      }
    });
  }

  function addLoadingStateToForms(){
    document.querySelectorAll('form').forEach(form => {
      if(form.dataset.v7FormReady) return;
      form.dataset.v7FormReady = '1';
      form.addEventListener('submit', () => {
        const btn = form.querySelector('button[type="submit"]');
        if(btn && !btn.dataset.originalText){
          btn.dataset.originalText = btn.textContent;
          btn.classList.add('v7-is-loading');
          setTimeout(() => { if(btn.classList.contains('v7-is-loading')) btn.textContent = 'Processando...'; }, 80);
        }
      });
    });
  }

  function closeModalsWithEsc(){
    document.addEventListener('keydown', (ev) => {
      if(ev.key !== 'Escape') return;
      // Somente tenta fechar padrões visuais; não remove dados nem salva nada.
      document.querySelectorAll('.modal:not(.hidden)').forEach(m => m.classList.add('hidden'));
      document.querySelectorAll('.fixed.inset-0.flex').forEach(m => { m.classList.add('hidden'); m.classList.remove('flex'); });
      document.querySelectorAll('.cqai-panel.open').forEach(m => m.classList.remove('open'));
    });
  }

  function observeDynamicContent(){
    const root = document.querySelector('.cq-content') || document.body;
    let timer = null;
    const obs = new MutationObserver(() => {
      clearTimeout(timer);
      timer = setTimeout(() => { enhanceWideTables(); addLoadingStateToForms(); }, 150);
    });
    obs.observe(root, {childList:true, subtree:true});
  }

  document.addEventListener('DOMContentLoaded', () => {
    markPage();
    updateTopbarTitle();
    enhanceWideTables();
    addLoadingStateToForms();
    closeModalsWithEsc();
    observeDynamicContent();
  });
})();
