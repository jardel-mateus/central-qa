(function(){
  // Pequenas melhorias seguras de usabilidade, sem alterar regras dos módulos.
  document.addEventListener('keydown', (e)=>{
    if(e.key === 'Escape') document.querySelectorAll('.modal-overlay.open,.cqai-panel.open').forEach(el=>el.classList.remove('open'));
  });
  document.querySelectorAll('table').forEach(t=>{
    if(!t.closest('.v8-table-wrap,.qa-table-wrap,.table-wrap')){
      const wrap=document.createElement('div'); wrap.className='v8-table-wrap'; t.parentNode.insertBefore(wrap,t); wrap.appendChild(t);
    }
  });
})();
