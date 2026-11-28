(function(){
  if(window.__centralQaV9Premium) return; window.__centralQaV9Premium=true;
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  function toast(msg){ const el=document.createElement('div'); el.className='v9-toast'; el.textContent=msg; document.body.appendChild(el); setTimeout(()=>el.remove(),3200); }
  const tools=document.createElement('div'); tools.className='v9-floating-tools'; tools.innerHTML='<button class="v9-tool" title="Modo compacto">↕</button><button class="v9-tool" title="Copiar link">🔗</button>';
  document.body.appendChild(tools);
  tools.children[0].addEventListener('click',()=>{document.body.classList.toggle('v9-density-compact'); toast(document.body.classList.contains('v9-density-compact')?'Modo compacto ativado':'Modo compacto desativado');});
  tools.children[1].addEventListener('click',async()=>{try{await navigator.clipboard.writeText(location.href);toast('Link copiado.');}catch(e){toast('Não consegui copiar o link.');}});
  window.CentralQAV9={toast,esc};
})();
