{% extends "base.html" %}
{% block conteudo %}

<style>
  /* Remover padding do main para ocupar tela inteira */
  main { padding: 20 !important; }
  
  .chat-container {
    display: flex;
    height: calc(100vh - 0px);
    background: #343541;
  }
  
  /* SIDEBAR */
  .chat-sidebar {
    width: 260px;
    background: #202123;
    border-right: 1px solid #444654;
    display: flex;
    flex-direction: column;
  }
  
  .sidebar-header {

    border-bottom: 1px solid #444654;
  }
  
  .btn-new-chat {
    width: 100%;
    background: transparent;
    border: 1px solid #565869;
    color: white;
 
    border-radius: 6px;
    cursor: pointer;
    font-size: 14px;
    transition: all 0.2s;
  }
  
  .btn-new-chat:hover {
    background: #40414f;
  }
  
  .chat-list {
    flex: 1;
    overflow-y: auto;
  
  }
  
  .chat-item {
    padding: 12px;
    margin-bottom: 4px;
    border-radius: 6px;
    cursor: pointer;
    color: #ececf1;
    font-size: 14px;
    transition: all 0.2s;
    display: flex;
    align-items: center;
    gap: 8px;
  }
  
  .chat-item:hover {
    background: #2a2b32;
  }
  
  .chat-item.active {
    background: #343541;
  }
  
  /* MAIN CHAT */
  .chat-main {
    flex: 1;
    display: flex;
    flex-direction: column;
    background: #343541;
  }
  
  .chat-header {
    padding: 16px 24px;
    border-bottom: 1px solid #444654;
    display: flex;
    justify-content: space-between;
    align-items: center;
    background: #343541;
  }
  
  .chat-title {
    color: #ececf1;
    font-size: 18px;
    font-weight: 600;
  }
  
  .header-actions {
    display: flex;
    gap: 8px;
  }
  
  .btn-action {
    padding: 8px 16px;
    border-radius: 6px;
    border: none;
    cursor: pointer;
    font-size: 13px;
    transition: all 0.2s;
    color: white;
  }
  
  .btn-rename {
    background: #10a37f;
  }
  
  .btn-rename:hover {
    background: #0e8e6e;
  }
  
  .btn-delete {
    background: #ef4444;
  }
  
  .btn-delete:hover {
    background: #dc2626;
  }
  
  /* MESSAGES */
  .messages-container {
    flex: 1;
    overflow-y: auto;
    background: #343541;
  }
  
  .message {
    padding: 24px;
    border-bottom: 1px solid #444654;
  }
  
  .message.user {
    background: #343541;
  }
  
  .message.assistant {
    background: #444654;
  }
  
  .message-content {
    max-width: 800px;
    margin: 0 auto;
    display: flex;
    gap: 16px;
  }
  
  .message-avatar {
    width: 30px;
    height: 30px;
    border-radius: 4px;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 18px;
    flex-shrink: 0;
  }
  
  .message.user .message-avatar {
    background: #5436da;
  }
  
  .message.assistant .message-avatar {
    background: #10a37f;
  }
  
  .message-text {
    color: #ececf1;
    line-height: 1.7;
    font-size: 15px;
    white-space: pre-wrap;
    word-wrap: break-word;
  }
  
  .empty-state {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    height: 100%;
    color: #8e8ea0;
    gap: 16px;
  }
  
  .empty-icon {
    font-size: 64px;
  }
  
  /* INPUT AREA */
  .input-area {
    padding: 24px;
    background: #343541;
    border-top: 1px solid #444654;
  }
  
  .input-wrapper {
    max-width: 800px;
    margin: 0 auto;
  }
  
  .upload-zone {
    border: 2px dashed #565869;
    border-radius: 8px;
    padding: 20px;
    text-align: center;
    margin-bottom: 16px;
    cursor: pointer;
    transition: all 0.3s;
    color: #8e8ea0;
  }
  
  .upload-zone:hover,
  .upload-zone.drag-over {
    border-color: #10a37f;
    background: #40414f;
  }
  
  .input-form {
    display: flex;
    gap: 12px;
    align-items: flex-end;
  }
  
  .input-field {
    flex: 1;
    background: #40414f;
    border: 1px solid #565869;
    border-radius: 8px;
    padding: 14px 16px;
    color: white;
    font-size: 15px;
    outline: none;
    resize: none;
    max-height: 200px;
    min-height: 52px;
  }
  
  .input-field:focus {
    border-color: #10a37f;
  }
  
  .btn-send {
    background: #10a37f;
    border: none;
    border-radius: 8px;
    padding: 14px 24px;
    color: white;
    font-weight: 600;
    cursor: pointer;
    transition: all 0.2s;
    height: 52px;
  }
  
  .btn-send:hover:not(:disabled) {
    background: #0e8e6e;
  }
  
  .btn-send:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
  
  /* SCROLLBAR */
  ::-webkit-scrollbar {
    width: 8px;
  }
  
  ::-webkit-scrollbar-track {
    background: #202123;
  }
  
  ::-webkit-scrollbar-thumb {
    background: #565869;
    border-radius: 4px;
  }
  
  ::-webkit-scrollbar-thumb:hover {
    background: #6e6f80;
  }
  
  /* ANEXOS */
  .anexos-list {
    max-width: 800px;
    margin: 0 auto 16px auto;
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  
  .anexo-item {
    background: #40414f;
    padding: 8px 12px;
    border-radius: 6px;
    font-size: 13px;
    color: #ececf1;
    display: flex;
    align-items: center;
    gap: 8px;
  }
  
  .anexo-item button {
    background: transparent;
    border: none;
    color: #ef4444;
    cursor: pointer;
    padding: 0;
    font-size: 16px;
  }
</style>

<div class="chat-container">
  
  <!-- SIDEBAR -->
  <div class="chat-sidebar">
    <div class="sidebar-header">
      <button id="btnNovoChat" class="btn-new-chat">
        ➕ Novo Chat
      </button>
    </div>
    
    <div class="chat-list" id="listaChats">
      <!-- Chats aparecem aqui -->
    </div>
  </div>
  
  <!-- MAIN CHAT -->
  <div class="chat-main">
    
    <!-- HEADER -->
    <div class="chat-header">
      <div class="chat-title" id="tituloChat">Selecione um chat</div>
      <div class="header-actions">
        <button id="btnRenomear" class="btn-action btn-rename">✏️ Renomear</button>
        <button id="btnDeletar" class="btn-action btn-delete">🗑️ Deletar</button>
      </div>
    </div>
    
    <!-- MESSAGES -->
    <div class="messages-container" id="messagesContainer">
      <div class="empty-state">
        <div class="empty-icon">💬</div>
        <div>Selecione ou crie um chat para começar</div>
      </div>
    </div>
    
    <!-- INPUT AREA -->
    <div class="input-area">
      <div class="input-wrapper">
        
        <!-- Lista de anexos -->
        <div id="anexosList" class="anexos-list"></div>
        
        <!-- Upload zone -->
        <div id="uploadZone" class="upload-zone">
          <input type="file" id="fileInput" style="display:none;" multiple />
          📎 Arraste arquivos aqui ou clique para selecionar
        </div>
        
        <!-- Form -->
        <form id="formMensagem" class="input-form">
          <textarea 
            id="inputMensagem" 
            class="input-field" 
            placeholder="Digite sua mensagem..."
            rows="1"
          ></textarea>
          <button type="submit" class="btn-send" id="btnSend">Enviar</button>
        </form>
        
      </div>
    </div>
    
  </div>
  
</div>

<script>
let chatAtual = null;
let arquivosAnexados = [];

// ==================== CARREGAR CHATS ====================
async function carregarChats() {
  try {
    const res = await fetch('/api/ia/chats');
    const chats = await res.json();
    
    const lista = document.getElementById('listaChats');
    lista.innerHTML = '';
    
    if (chats.length === 0) {
      lista.innerHTML = '<div style="padding:12px;color:#8e8ea0;font-size:13px;text-align:center;">Nenhum chat ainda</div>';
      return;
    }
    
    chats.forEach(chat => {
      const div = document.createElement('div');
      div.className = 'chat-item' + (chatAtual === chat.id ? ' active' : '');
      div.innerHTML = `💬 ${chat.title}`;
      div.onclick = () => selecionarChat(chat.id, chat.title);
      lista.appendChild(div);
    });
  } catch(e) {
    console.error('Erro ao carregar chats:', e);
  }
}

// ==================== NOVO CHAT ====================
document.getElementById('btnNovoChat').onclick = async () => {
  try {
    await fetch('/api/ia/chats/create', { method: 'POST' });
    await carregarChats();
    
    const res = await fetch('/api/ia/chats');
    const chats = await res.json();
    if (chats.length > 0) {
      selecionarChat(chats[0].id, chats[0].title);
    }
  } catch(e) {
    alert('Erro ao criar chat');
  }
};

// ==================== SELECIONAR CHAT ====================
async function selecionarChat(id, titulo) {
  chatAtual = id;
  document.getElementById('tituloChat').textContent = titulo;
  
  await carregarChats();
  await carregarMensagens(id);
  await carregarAnexos(id);
}

// ==================== CARREGAR MENSAGENS ====================
async function carregarMensagens(chatId) {
  try {
    const res = await fetch(`/api/ia/messages/${chatId}`);
    const msgs = await res.json();
    
    const container = document.getElementById('messagesContainer');
    container.innerHTML = '';
    
    if (msgs.length === 0) {
      container.innerHTML = `
        <div class="empty-state">
          <div class="empty-icon">💬</div>
          <div>Inicie uma conversa</div>
        </div>
      `;
      return;
    }
    
    msgs.forEach(msg => {
      adicionarMensagem(msg.role, msg.text, false);
    });
    
    container.scrollTop = container.scrollHeight;
  } catch(e) {
    console.error('Erro ao carregar mensagens:', e);
  }
}

// ==================== ADICIONAR MENSAGEM ====================
function adicionarMensagem(role, texto, scroll = true) {
  const container = document.getElementById('messagesContainer');
  
  // Remover empty state se existir
  const emptyState = container.querySelector('.empty-state');
  if (emptyState) emptyState.remove();
  
  const div = document.createElement('div');
  div.className = `message ${role}`;
  div.innerHTML = `
    <div class="message-content">
      <div class="message-avatar">${role === 'user' ? '👤' : '🤖'}</div>
      <div class="message-text">${texto}</div>
    </div>
  `;
  
  container.appendChild(div);
  
  if (scroll) {
    container.scrollTop = container.scrollHeight;
  }
  
  return div;
}

// ==================== ENVIAR MENSAGEM ====================
const inputMsg = document.getElementById('inputMensagem');
const btnSend = document.getElementById('btnSend');

// Auto-resize textarea
inputMsg.addEventListener('input', function() {
  this.style.height = 'auto';
  this.style.height = Math.min(this.scrollHeight, 200) + 'px';
});

// Submit com Enter (Shift+Enter = nova linha)
inputMsg.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    document.getElementById('formMensagem').dispatchEvent(new Event('submit'));
  }
});

document.getElementById('formMensagem').onsubmit = async (e) => {
  e.preventDefault();
  
  if (!chatAtual) {
    alert('Selecione um chat primeiro!');
    return;
  }
  
  const mensagem = inputMsg.value.trim();
  if (!mensagem) return;
  
  // Adicionar mensagem do usuário
  adicionarMensagem('user', mensagem);
  inputMsg.value = '';
  inputMsg.style.height = 'auto';
  
  // Desabilitar input
  btnSend.disabled = true;
  inputMsg.disabled = true;
  
  // Criar mensagem da IA (vazia inicialmente)
  const divIA = adicionarMensagem('assistant', '');
  const textElement = divIA.querySelector('.message-text');
  
  try {
    // Fazer streaming
    const res = await fetch('/api/ia/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatAtual, prompt: mensagem })
    });
    
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    const container = document.getElementById('messagesContainer');
    
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      
      const chunk = decoder.decode(value);
      textElement.textContent += chunk;
      container.scrollTop = container.scrollHeight;
    }
  } catch(e) {
    textElement.textContent = '❌ Erro ao comunicar com a IA. Verifique se o servidor está rodando.';
  } finally {
    btnSend.disabled = false;
    inputMsg.disabled = false;
    inputMsg.focus();
  }
};

// ==================== RENOMEAR CHAT ====================
document.getElementById('btnRenomear').onclick = async () => {
  if (!chatAtual) {
    alert('Selecione um chat primeiro!');
    return;
  }
  
  const novoNome = prompt('Novo nome do chat:');
  if (!novoNome) return;
  
  try {
    await fetch('/api/ia/chats/rename', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: chatAtual, title: novoNome })
    });
    
    document.getElementById('tituloChat').textContent = novoNome;
    carregarChats();
  } catch(e) {
    alert('Erro ao renomear chat');
  }
};

// ==================== DELETAR CHAT ====================
document.getElementById('btnDeletar').onclick = async () => {
  if (!chatAtual) {
    alert('Selecione um chat primeiro!');
    return;
  }
  
  if (!confirm('Deseja realmente deletar este chat?')) return;
  
  try {
    await fetch('/api/ia/chats/delete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: chatAtual })
    });
    
    chatAtual = null;
    document.getElementById('tituloChat').textContent = 'Selecione um chat';
    document.getElementById('messagesContainer').innerHTML = `
      <div class="empty-state">
        <div class="empty-icon">✅</div>
        <div>Chat deletado com sucesso</div>
      </div>
    `;
    carregarChats();
  } catch(e) {
    alert('Erro ao deletar chat');
  }
};

// ==================== UPLOAD DE ARQUIVOS ====================
const uploadZone = document.getElementById('uploadZone');
const fileInput = document.getElementById('fileInput');
const anexosList = document.getElementById('anexosList');

uploadZone.onclick = () => fileInput.click();

uploadZone.ondragover = (e) => {
  e.preventDefault();
  uploadZone.classList.add('drag-over');
};

uploadZone.ondragleave = () => {
  uploadZone.classList.remove('drag-over');
};

uploadZone.ondrop = async (e) => {
  e.preventDefault();
  uploadZone.classList.remove('drag-over');
  
  if (!chatAtual) {
    alert('Selecione um chat primeiro!');
    return;
  }
  
  const files = Array.from(e.dataTransfer.files);
  for (const file of files) {
    await enviarArquivo(file);
  }
};

fileInput.onchange = async () => {
  if (!chatAtual) {
    alert('Selecione um chat primeiro!');
    return;
  }
  
  const files = Array.from(fileInput.files);
  for (const file of files) {
    await enviarArquivo(file);
  }
  fileInput.value = '';
};

async function enviarArquivo(arquivo) {
  const formData = new FormData();
  formData.append('file', arquivo);
  formData.append('chat_id', chatAtual);
  
  // Mostrar loading
  adicionarMensagem('user', `📎 Enviando: ${arquivo.name}...`);
  
  try {
    const res = await fetch('/api/ia/upload', {
      method: 'POST',
      body: formData
    });
    
    const data = await res.json();
    
    if (data.resumo) {
      adicionarMensagem('assistant', `✅ Arquivo processado: ${arquivo.name}\n\n📄 Resumo:\n${data.resumo}`);
    } else {
      adicionarMensagem('assistant', `✅ Arquivo enviado: ${arquivo.name}`);
    }
    
    await carregarAnexos(chatAtual);
  } catch(e) {
    adicionarMensagem('assistant', `❌ Erro ao enviar: ${arquivo.name}`);
  }
}

// ==================== CARREGAR ANEXOS ====================
async function carregarAnexos(chatId) {
  try {
    const res = await fetch(`/api/ia/anexos/${chatId}`);
    const anexos = await res.json();
    
    anexosList.innerHTML = '';
    
    anexos.forEach(anexo => {
      const div = document.createElement('div');
      div.className = 'anexo-item';
      div.innerHTML = `
        📎 ${anexo.filename}
        <button onclick="removerAnexo(${anexo.id})">×</button>
      `;
      anexosList.appendChild(div);
    });
  } catch(e) {
    console.error('Erro ao carregar anexos:', e);
  }
}

// ==================== INICIALIZAR ====================
carregarChats();
</script>

{% endblock %}