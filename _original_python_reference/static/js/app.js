// ========== STATE MANAGEMENT (In-Memory) ==========
let currentChatId = null;
let chats = [];
let messages = [];
let uploadedFiles = [];
let currentTheme = 'dark';
let isStreaming = false;

// ========== DOM ELEMENTS ==========
const sidebar = document.getElementById('sidebar');
const chatsList = document.getElementById('chatsList');
const newChatBtn = document.getElementById('newChatBtn');
const themeToggle = document.getElementById('themeToggle');
const themeIcon = document.getElementById('themeIcon');
const mobileMenuBtn = document.getElementById('mobileMenuBtn');
const messagesArea = document.getElementById('messagesArea');
const typingIndicator = document.getElementById('typingIndicator');
const chatForm = document.getElementById('chatForm');
const messageInput = document.getElementById('messageInput');
const sendBtn = document.getElementById('sendBtn');
const uploadBtn = document.getElementById('uploadBtn');
const fileInput = document.getElementById('fileInput');
const filePreviews = document.getElementById('filePreviews');

// ========== INITIALIZATION ==========
function init() {
  setupTheme();
  setupEventListeners();
  loadChats();
  autoResizeTextarea();
}

// ========== THEME MANAGEMENT ==========
function setupTheme() {
  const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
  currentTheme = prefersDark ? 'dark' : 'light';
  applyTheme(currentTheme);
}

function applyTheme(theme) {
  document.documentElement.setAttribute('data-color-scheme', theme);
  currentTheme = theme;
  themeIcon.textContent = theme === 'dark' ? '☀️' : '🌙';
}

function toggleTheme() {
  const newTheme = currentTheme === 'dark' ? 'light' : 'dark';
  applyTheme(newTheme);
}

// ========== EVENT LISTENERS ==========
function setupEventListeners() {
  themeToggle.addEventListener('click', toggleTheme);
  newChatBtn.addEventListener('click', createNewChat);
  chatForm.addEventListener('submit', handleSendMessage);
  uploadBtn.addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', handleFileSelect);
  mobileMenuBtn.addEventListener('click', toggleMobileSidebar);
  
  messageInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      chatForm.dispatchEvent(new Event('submit'));
    }
  });
  
  messageInput.addEventListener('input', autoResizeTextarea);
}

function toggleMobileSidebar() {
  sidebar.classList.toggle('open');
}

function autoResizeTextarea() {
  messageInput.style.height = 'auto';
  messageInput.style.height = messageInput.scrollHeight + 'px';
}

// ========== CHAT MANAGEMENT ==========
async function loadChats() {
  try {
    const res = await fetch('/api/ia/chats');
    if (res.ok) {
      chats = await res.json();
      renderChatsList();
      
      if (chats.length > 0) {
        await selectChat(chats[0].id);
      }
    }
  } catch (err) {
    console.error('Erro ao carregar chats:', err);
  }
}

function renderChatsList() {
  chatsList.innerHTML = '';
  
  chats.forEach(chat => {
    const chatItem = document.createElement('div');
    chatItem.className = 'chat-item';
    if (chat.id === currentChatId) {
      chatItem.classList.add('active');
    }
    
    chatItem.innerHTML = `
      <span class="chat-item-icon">💬</span>
      <span class="chat-item-title">${chat.titulo || 'Novo Chat'}</span>
    `;
    
    chatItem.addEventListener('click', () => selectChat(chat.id));
    chatsList.appendChild(chatItem);
  });
}

async function createNewChat() {
  try {
    const res = await fetch('/api/ia/chats/create', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ titulo: 'Novo Chat' })
    });
    
    if (res.ok) {
      const newChat = await res.json();
      chats.unshift(newChat);
      await selectChat(newChat.id);
      renderChatsList();
    }
  } catch (err) {
    console.error('Erro ao criar chat:', err);
  }
}

async function selectChat(chatId) {
  currentChatId = chatId;
  messages = [];
  uploadedFiles = [];
  messagesArea.innerHTML = '';
  filePreviews.innerHTML = '';
  
  await loadMessages(chatId);
  renderChatsList();
  
  if (window.innerWidth <= 768) {
    sidebar.classList.remove('open');
  }
}

async function loadMessages(chatId) {
  try {
    const res = await fetch(`/api/ia/messages/${chatId}`);
    if (res.ok) {
      messages = await res.json();
      renderMessages();
      scrollToBottom();
    }
  } catch (err) {
    console.error('Erro ao carregar mensagens:', err);
  }
}

function renderMessages() {
  messagesArea.innerHTML = '';
  
  messages.forEach(msg => {
    const messageEl = createMessageElement(msg);
    messagesArea.appendChild(messageEl);
  });
}

function createMessageElement(msg) {
  const messageDiv = document.createElement('div');
  messageDiv.className = `message ${msg.role}`;
  
  const avatar = document.createElement('div');
  avatar.className = 'message-avatar';
  avatar.textContent = msg.role === 'user' ? '👤' : '🤖';
  
  const content = document.createElement('div');
  content.className = 'message-content';
  content.textContent = msg.content;
  
  messageDiv.appendChild(avatar);
  messageDiv.appendChild(content);
  
  return messageDiv;
}

// ========== SEND MESSAGE WITH STREAMING ==========
async function handleSendMessage(e) {
  e.preventDefault();
  
  if (isStreaming) return;
  
  const content = messageInput.value.trim();
  if (!content && uploadedFiles.length === 0) return;
  
  if (!currentChatId) {
    await createNewChat();
  }
  
  // Add user message
  if (content) {
    const userMsg = { role: 'user', content };
    messages.push(userMsg);
    const msgEl = createMessageElement(userMsg);
    messagesArea.appendChild(msgEl);
    messageInput.value = '';
    autoResizeTextarea();
    scrollToBottom();
  }
  
  // Show typing indicator
  typingIndicator.classList.remove('hidden');
  scrollToBottom();
  isStreaming = true;
  sendBtn.disabled = true;
  
  try {
    const formData = new FormData();
    formData.append('chat_id', currentChatId);
    formData.append('mensagem', content);
    
    uploadedFiles.forEach(file => {
      formData.append('files', file);
    });
    
    const res = await fetch('/api/ia/chat', {
      method: 'POST',
      body: formData
    });
    
    if (!res.ok) {
      throw new Error('Erro ao enviar mensagem');
    }
    
    // Stream response
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    
    const aiMsg = { role: 'assistant', content: '' };
    messages.push(aiMsg);
    
    const aiMsgEl = createMessageElement(aiMsg);
    messagesArea.appendChild(aiMsgEl);
    typingIndicator.classList.add('hidden');
    
    const contentEl = aiMsgEl.querySelector('.message-content');
    
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      
      const chunk = decoder.decode(value, { stream: true });
      aiMsg.content += chunk;
      contentEl.textContent = aiMsg.content;
      scrollToBottom();
    }
    
    // Clear uploaded files
    uploadedFiles = [];
    filePreviews.innerHTML = '';
    
  } catch (err) {
    console.error('Erro ao enviar mensagem:', err);
    typingIndicator.classList.add('hidden');
    
    // Show error message
    const errorMsg = { role: 'assistant', content: 'Desculpe, ocorreu um erro ao processar sua mensagem.' };
    messages.push(errorMsg);
    const errorEl = createMessageElement(errorMsg);
    messagesArea.appendChild(errorEl);
  }
  
  isStreaming = false;
  sendBtn.disabled = false;
}

// ========== FILE UPLOAD ==========
function handleFileSelect(e) {
  const files = Array.from(e.target.files);
  files.forEach(file => {
    uploadedFiles.push(file);
    renderFilePreview(file);
  });
  fileInput.value = '';
}

function renderFilePreview(file) {
  const preview = document.createElement('div');
  preview.className = 'file-preview';
  
  const type = file.type.split('/')[0];
  
  if (type === 'image') {
    const img = document.createElement('img');
    img.src = URL.createObjectURL(file);
    preview.appendChild(img);
  } else {
    const icon = document.createElement('div');
    icon.className = 'file-preview-icon';
    
    if (type === 'audio') {
      icon.textContent = '🎵';
    } else if (type === 'video') {
      icon.textContent = '🎬';
    } else if (file.type === 'application/pdf') {
      icon.textContent = '📄';
    } else {
      icon.textContent = '📎';
    }
    
    preview.appendChild(icon);
  }
  
  const removeBtn = document.createElement('button');
  removeBtn.className = 'file-remove';
  removeBtn.textContent = '×';
  removeBtn.addEventListener('click', () => {
    const index = uploadedFiles.indexOf(file);
    if (index > -1) {
      uploadedFiles.splice(index, 1);
    }
    preview.remove();
  });
  
  preview.appendChild(removeBtn);
  filePreviews.appendChild(preview);
}

// ========== UTILITIES ==========
function scrollToBottom() {
  setTimeout(() => {
    messagesArea.scrollTop = messagesArea.scrollHeight;
  }, 100);
}

// ========== START APP ==========
init();