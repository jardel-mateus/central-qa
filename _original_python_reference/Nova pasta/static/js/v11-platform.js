(function(){
  document.addEventListener('DOMContentLoaded',()=>{
    document.body.classList.add('centralqa-v11-ready');
    const title = document.querySelector('.cq-page-title');
    if(title && !document.title.includes(title.textContent.trim())) document.title = title.textContent.trim() + ' | Central QA';
    document.querySelectorAll('table').forEach(t=>{ if(!t.parentElement.classList.contains('v11-table-wrap') && !t.parentElement.classList.contains('v8-table-wrap')) t.parentElement.classList.add('cq-table-scroll'); });
  });
})();
