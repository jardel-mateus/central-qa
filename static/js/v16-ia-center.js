
(function(){
  const $=id=>document.getElementById(id); let chats=[], chatAtual=null, anexos=[];
  const modulePrompts=[
    ['Casos de teste','Quero gerar casos de teste. Antes de criar, verifique se existe documentação/requisito/anexo suficiente. Se não existir, peça para eu anexar PDF, planilha, print, ANS, requisito ou colar o fluxo. Com base suficiente, gere em tabela: Tipo | Título | Pré-condição | Passos | Resultado Esperado.'],
    ['Memorial de aceite','Crie um memorial de testes profissional com escopo, ambiente, execução, evidências, issues, riscos, pendências e conclusão.'],
    ['Riscos do projeto','Analise os riscos de QA do projeto, separando impacto, probabilidade, mitigação e prioridade.'],
    ['Mensagem Teams','Crie uma mensagem curta para Teams informando liberação para validação/testes do usuário-chave, com ação necessária e prazo.'],
    ['Explicar em reunião','Explique esse fluxo de forma simples para apresentar em reunião, incluindo perguntas prováveis e respostas.'],
    ['Analisar erro','Analise esse erro/log e retorne causa provável, validações, evidências e próximos passos.']
  ];
  async function fetchJSON(url,opt){ const r=await fetch(url,Object.assign({credentials:'same-origin'},opt||{})); const txt=await r.text(); let d={}; try{d=txt?JSON.parse(txt):{}}catch(e){d={raw:txt}} if(!r.ok) throw new Error(d.error||txt||r.status); return d; }
  function escapeHtml(s){ return String(s||'').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m])); }
  function toast(msg){ let t=document.createElement('div'); t.textContent=msg; t.style.cssText='position:fixed;right:18px;bottom:18px;background:#0f172a;color:#e2e8f0;border:1px solid rgba(148,163,184,.25);border-radius:14px;padding:12px 14px;z-index:9999;box-shadow:0 14px 38px rgba(0,0,0,.35)'; document.body.appendChild(t); setTimeout(()=>t.remove(),2600); }
  function renderPromptButtons(){ const box=$('v16PromptButtons'); if(!box) return; box.innerHTML=''; modulePrompts.forEach(([title,prompt])=>{ const b=document.createElement('button'); b.textContent=title; b.onclick=()=>usarPrompt(prompt); box.appendChild(b); }); }
  async function carregarChats(){ try{ chats=await fetchJSON('/api/ia/chats'); renderChats(); if(!chatAtual && chats.length) abrirChat(chats[0].id); }catch(e){ $('listaChats').innerHTML='<div class="v16-empty">Erro ao carregar chats.</div>'; } }
  function renderChats(){ const box=$('listaChats'); const q=($('chatSearch')?.value||'').toLowerCase(); box.innerHTML=''; chats.filter(c=>!q||String(c.title||'').toLowerCase().includes(q)).forEach(c=>{ const row=document.createElement('div'); row.className='v16-chat-row '+(String(c.id)===String(chatAtual)?'active':''); row.innerHTML=`<main onclick="abrirChat(${c.id})"><strong>${escapeHtml(c.title||('Conversa '+c.id))}</strong><small>${c.message_count||0} mensagem(ns)</small></main><button class="v16-icon-btn" title="Excluir conversa" onclick="event.stopPropagation(); excluirChat(${c.id})">🗑</button>`; box.appendChild(row); }); if(!box.children.length) box.innerHTML='<div class="v16-empty">Nenhuma conversa encontrada.</div>'; }
  async function novoChat(){ const d=await fetchJSON('/api/ia/chats/create',{method:'POST'}); await carregarChats(); abrirChat(d.chat_id); }
  async function abrirChat(id){ chatAtual=id; renderChats(); const msgs=await fetchJSON('/api/ia/messages/'+id); const chat=chats.find(c=>String(c.id)===String(id)); $('tituloChatAtual').textContent=chat?.title||('Conversa '+id); $('subChatAtual').textContent=(msgs.length||0)+' mensagem(ns) nesta conversa'; renderMessages(msgs); }
  function renderMessages(msgs){ const area=$('chatArea'); area.innerHTML=''; if(!msgs.length){ area.innerHTML='<div class="v16-ia-empty"><h2>Conversa vazia</h2><p>Digite uma pergunta ou use um prompt pronto.</p></div>'; return; } msgs.forEach(m=>addMsg(m.role,m.text,m.created_at,false)); area.scrollTop=area.scrollHeight; }
  function addMsg(role,text,date,scroll=true){ const area=$('chatArea'); const div=document.createElement('div'); div.className='v16-msg '+(role==='user'?'user':'assistant'); div.innerHTML=escapeHtml(text).replace(/\n/g,'<br>')+(date?`<small>${escapeHtml(date)}</small>`:''); area.appendChild(div); if(scroll) area.scrollTop=area.scrollHeight; return div; }
  function usarPrompt(p){ $('msgInput').value=p; $('msgInput').focus(); }
  async function enviar(){
    const input=$('msgInput'); const msg=(input.value||'').trim(); if(!msg) return;
    if(!chatAtual){ const d=await fetchJSON('/api/ia/chats/create',{method:'POST'}); chatAtual=d.chat_id; await carregarChats(); }
    input.value=''; addMsg('user',msg); $('loadingIa').classList.add('show');
    try{
      const d=await fetchJSON('/api/ia/send',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({chat_id:chatAtual,message:msg,anexos})});
      addMsg('assistant',d.reply||d.response||'Sem resposta.');
      anexos=[]; $('attachmentRow').innerHTML=''; await carregarChats();
    }catch(e){ addMsg('assistant','Não consegui responder agora. Verifique o status da IA na aba Suporte.'); console.error(e); }
    finally{ $('loadingIa').classList.remove('show'); }
  }
  async function excluirChat(id){ if(!id) return; if(!confirm('Excluir esta conversa e suas mensagens?')) return; await fetchJSON('/api/ia/chats/delete',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id})}); if(String(chatAtual)===String(id)){chatAtual=null; $('chatArea').innerHTML='<div class="v16-ia-empty"><h2>Conversa excluída</h2><p>Crie uma nova conversa para continuar.</p></div>'; $('tituloChatAtual').textContent='Nova conversa';} await carregarChats(); toast('Conversa excluída.'); }
  function excluirChatAtual(){ if(!chatAtual){toast('Nenhuma conversa selecionada.');return;} excluirChat(chatAtual); }
  async function apagarConversasVazias(){ if(!confirm('Remover conversas sem mensagens?')) return; const d=await fetchJSON('/api/ia/chats/delete_empty',{method:'POST'}); await carregarChats(); toast((d.deleted||0)+' conversa(s) vazia(s) removida(s).'); }
  async function apagarTodasConversas(){ const ok=prompt('Digite APAGAR para excluir todo o histórico da IA.'); if(ok!=='APAGAR') return; const d=await fetchJSON('/api/ia/chats/delete_all',{method:'POST'}); chatAtual=null; await carregarChats(); $('chatArea').innerHTML='<div class="v16-ia-empty"><h2>Histórico apagado</h2><p>Você pode iniciar uma nova conversa.</p></div>'; toast((d.deleted_chats||0)+' conversa(s) apagada(s).'); }
  async function renomearChatAtual(){ if(!chatAtual){toast('Nenhuma conversa selecionada.');return;} const atual=(chats.find(c=>String(c.id)===String(chatAtual))?.title)||''; const title=prompt('Novo nome da conversa:',atual); if(!title) return; await fetchJSON('/api/ia/chats/rename',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:chatAtual,title})}); await carregarChats(); $('tituloChatAtual').textContent=title; }
  function exportarChat(){ if(!chatAtual){toast('Nenhuma conversa selecionada.');return;} window.location.href='/api/ia/exportar/'+chatAtual; }
  async function enviarArquivos(files){
    const list=Array.from(files||[]); if(!list.length) return;
    if(!chatAtual){ const d=await fetchJSON('/api/ia/chats/create',{method:'POST'}); chatAtual=d.chat_id; await carregarChats(); }
    anexos=[]; $('attachmentRow').innerHTML='';
    for(const f of list){
      const chip=document.createElement('span'); chip.className='v16-badge'; chip.textContent='📎 Enviando '+f.name; $('attachmentRow').appendChild(chip);
      try{
        const form=new FormData(); form.append('chat_id',chatAtual); form.append('file',f);
        const up=await fetchJSON('/api/ia/upload',{method:'POST',body:form});
        anexos.push({id:up.id,name:f.name,size:f.size}); chip.textContent='📎 '+f.name;
      }catch(e){ chip.textContent='⚠️ '+f.name; console.error(e); toast('Não consegui anexar '+f.name); }
    }
    toast(anexos.length+' anexo(s) enviado(s).');
  }
  async function carregarContexto(){ try{ const d=await fetchJSON('/api/ia/platform-context'); usarPrompt('Use este contexto da plataforma para responder:\n\n'+(d.context||'')); toast('Contexto carregado no campo de mensagem.'); }catch(e){toast('Não consegui carregar contexto.');} }
  async function loadPrompts(){ try{ const rows=await fetchJSON('/api/ia/prompts'); const box=$('promptSalvos'); box.innerHTML=''; rows.slice(0,20).forEach(p=>{ const b=document.createElement('button'); b.textContent=(p.categoria? p.categoria+' · ':'')+p.titulo; b.onclick=()=>usarPrompt(p.conteudo); box.appendChild(b); }); if(!rows.length) box.innerHTML='<small>Nenhum prompt salvo.</small>'; }catch(e){ $('promptSalvos').innerHTML='<small>Prompts indisponíveis.</small>'; } }
  async function loadConfig(){ try{ const c=await fetchJSON('/api/config/get'); ['Provider','Model','ApiKey','ApiBase'].forEach(k=>{}); $('cfgProvider').value=c.provider||'auto'; $('cfgModel').value=c.model||'openai-fast'; $('cfgApiKey').value=c.api_key||c.hf_key||''; $('cfgApiBase').value=c.api_base||c.endpoint||''; }catch(e){} }
  async function salvarConfig(){ const cfg={provider:$('cfgProvider').value,model:$('cfgModel').value,api_key:$('cfgApiKey').value,api_base:$('cfgApiBase').value,temp:0.35}; await fetchJSON('/api/config/save',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(cfg)}); toast('Configuração salva.'); loadProviderStatus(); }
  async function testarConfig(){ try{ const d=await fetchJSON('/api/config/test',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({provider:$('cfgProvider').value,model:$('cfgModel').value,api_key:$('cfgApiKey').value,api_base:$('cfgApiBase').value,prompt:'Responda: conexão ok'})}); toast(d.ok?'IA respondeu.':'Teste falhou.'); }catch(e){toast('Teste falhou.');} }
  async function gerarImagem(){ const prompt=($('imagePrompt').value||'').trim(); if(!prompt){toast('Descreva a imagem.');return;} $('imageResult').innerHTML='Gerando...'; try{ const d=await fetchJSON('/api/ia/gerar_imagem',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({prompt})}); const url=d.url||d.image_url||d.path; $('imageResult').innerHTML=url?`<img src="${url}">`:'Imagem gerada, mas sem URL retornada.'; }catch(e){ $('imageResult').textContent='Não consegui gerar imagem agora.'; } }
  async function loadProviderStatus(){ try{ const d=await fetchJSON('/api/v16/ia/provider_status'); const active=d.configured_provider||'auto'; $('providerStatus').textContent='Provider: '+active; const box=$('providerDetails'); box.innerHTML=''; (d.providers||[]).forEach(p=>{ const div=document.createElement('div'); div.className='v16-provider'; div.innerHTML=`<strong>${p.provider}<span>${p.cooldown_seconds?('cooldown '+p.cooldown_seconds+'s'):'ok'}</span></strong><small>${escapeHtml(p.last_error||'Sem erro recente')}</small>`; box.appendChild(div); }); }catch(e){ $('providerStatus').textContent='Status IA indisponível'; } }
  function iaTab(tab){ document.querySelectorAll('.v16-tabs button').forEach(b=>b.classList.toggle('active',b.dataset.tab===tab)); document.querySelectorAll('.v16-tab-section').forEach(s=>s.classList.toggle('active',s.id==='tab-'+tab)); }
  $('msgInput')?.addEventListener('keydown',e=>{ if(e.key==='Enter'&&!e.shiftKey){ e.preventDefault(); enviar(); }});
  document.addEventListener('DOMContentLoaded',()=>{ renderPromptButtons(); loadConfig(); loadPrompts(); carregarChats(); loadProviderStatus(); setInterval(loadProviderStatus,60000); });
  Object.assign(window,{novoChat,abrirChat,enviar,usarPrompt,enviarArquivos,excluirChat,excluirChatAtual,apagarConversasVazias,apagarTodasConversas,renomearChatAtual,exportarChat,carregarContexto,salvarConfig,testarConfig,gerarImagem,iaTab,renderChats});
})();
