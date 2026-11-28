(function(){
  if(window.__qacenterV9) return; window.__qacenterV9=true;
  function addToolbar(){ const main=document.querySelector('.qc-main,.qa-header-block')?.parentElement||document.querySelector('.qc-module'); if(!main||document.querySelector('.v9-qc-toolbar')) return; const div=document.createElement('div'); div.className='v9-qc-toolbar'; div.innerHTML='<button type="button" data-qc-action="copy">Copiar resumo da página</button><button type="button" data-qc-action="compact">Modo compacto</button><button type="button" data-qc-action="top">Voltar ao topo</button>'; main.insertBefore(div, main.firstChild); }
  document.addEventListener('click',async e=>{ const b=e.target.closest('[data-qc-action]'); if(!b) return; const a=b.dataset.qcAction; if(a==='top') scrollTo({top:0,behavior:'smooth'}); if(a==='compact') document.body.classList.toggle('v9-density-compact'); if(a==='copy'){ const txt=(document.querySelector('.qc-main')||document.body).innerText.replace(/\n{3,}/g,'\n\n').slice(0,3500); try{await navigator.clipboard.writeText(txt);}catch(e){} window.CentralQAV9?.toast?.('Resumo do QA Center copiado.'); }});
  document.addEventListener('DOMContentLoaded',addToolbar);
})();
