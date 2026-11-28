
(function(){
  document.addEventListener('DOMContentLoaded',()=>{
    document.body.classList.add('v16-polish');
    // Ctrl+K navigation quick open
    const links=[['Dashboard','/dashboard'],['Planner QA','/planner'],['Planner Projetos','/planner_projetos'],['Indicadores QA','/pipeline'],['QA Center','/qa_center'],['Relatórios','/relatorios'],['STARA IA','/ia_center'],['Perfis e Usuários','/usuarios'],['Logs','/system_logs'],['Configurações','/config']];
    let palette=null;
    function close(){palette?.remove(); palette=null;}
    function open(){ if(palette) return; palette=document.createElement('div'); palette.innerHTML=`<div class="v16-palette-backdrop"></div><div class="v16-palette"><input placeholder="Ir para..." autofocus><div>${links.map(l=>`<a href="${l[1]}">${l[0]}<small>${l[1]}</small></a>`).join('')}</div></div>`; document.body.appendChild(palette); const input=palette.querySelector('input'); const as=[...palette.querySelectorAll('a')]; input.focus(); input.addEventListener('input',()=>{ const q=input.value.toLowerCase(); as.forEach(a=>a.style.display=a.textContent.toLowerCase().includes(q)?'flex':'none'); }); palette.querySelector('.v16-palette-backdrop').onclick=close; }
    document.addEventListener('keydown',e=>{ if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();open();} if(e.key==='Escape') close(); });
  });
})();
