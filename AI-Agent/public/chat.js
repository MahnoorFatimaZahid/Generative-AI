let currentConversationId = null;
const SESSION_STORAGE_KEY = 'grok-chat-session-id';

// DOM elements
const newChatBtn = document.getElementById('newChatBtn');
const chatForm = document.getElementById('chatForm');
const messageInput = document.getElementById('messageInput');
const sendBtn = document.getElementById('sendBtn');
const messagesContainer = document.getElementById('messagesContainer');
const conversationsList = document.getElementById('conversationsList');
const chatTitle = document.getElementById('chatTitle');

function getSessionId() {
  let sessionId = sessionStorage.getItem(SESSION_STORAGE_KEY);

  if (!sessionId) {
    sessionId = typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID()
      : `session-${Date.now()}-${Math.random().toString(16).slice(2)}`;
    sessionStorage.setItem(SESSION_STORAGE_KEY, sessionId);
  }

  return sessionId;
}

// Initialize
async function init() {
  newChatBtn.addEventListener('click', createNewConversation);
  chatForm.addEventListener('submit', handleSendMessage);
  messageInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.ctrlKey) {
      chatForm.dispatchEvent(new Event('submit'));
    }
  });

  // Load existing conversations
  await loadConversations(true);
}

async function createNewConversation() {
  try {
    const response = await fetch('/chat/new', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId: getSessionId() }),
    });
    
    const data = await response.json();
    currentConversationId = data.conversationId;

    // Clear messages and show empty state
    messagesContainer.innerHTML = '';
    chatTitle.textContent = 'New Chat';

    // Enable input
    messageInput.disabled = false;
    sendBtn.disabled = false;

    // Reload conversations list
    await loadConversations();
  } catch (error) {
    console.error('Failed to create conversation:', error);
    showError('Failed to create new chat');
  }
}

async function handleSendMessage(e) {
  e.preventDefault();

  const message = messageInput.value.trim();
  if (!message || !currentConversationId) return;

  // Disable input while sending
  messageInput.disabled = true;
  sendBtn.disabled = true;

  // Display user message
  displayMessage(message, 'user');
  messageInput.value = '';

  // Show loading indicator
  const loadingDiv = document.createElement('div');
  loadingDiv.className = 'message assistant';
  loadingDiv.innerHTML = `
    <div class="message-content">
      <div class="loading-indicator">
        <div class="loading-dot"></div>
        <div class="loading-dot"></div>
        <div class="loading-dot"></div>
      </div>
    </div>
  `;
  messagesContainer.appendChild(loadingDiv);
  messagesContainer.scrollTop = messagesContainer.scrollHeight;

  try {
    const response = await fetch('/chat/message', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        conversationId: currentConversationId,
        sessionId: getSessionId(),
        prompt: message,
        model: 'auto',
        temperature: 0.7,
        topP: 1,
      }),
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || 'Failed to send message');
    }

    // Remove loading indicator
    loadingDiv.remove();

    // Display AI response
    displayMessage(data.reply, 'assistant');

    // Update title if it's still "New Chat"
    if (chatTitle.textContent === 'New Chat' && message.length > 0) {
      const shortTitle = message.substring(0, 30) + (message.length > 30 ? '...' : '');
      chatTitle.textContent = shortTitle;
      await updateConversationTitle(currentConversationId, shortTitle);
    }

    // Reload conversations to show updated times
    await loadConversations();
  } catch (error) {
    loadingDiv.remove();
    console.error('Error sending message:', error);
    displayMessage(`Error: ${error.message}`, 'assistant');
  } finally {
    messageInput.disabled = false;
    sendBtn.disabled = false;
    messageInput.focus();
  }
}

function displayMessage(content, role) {
  // Remove welcome message if this is first message
  const welcomeMsg = messagesContainer.querySelector('.welcome-message');
  if (welcomeMsg) {
    welcomeMsg.remove();
  }

  const messageDiv = document.createElement('div');
  messageDiv.className = `message ${role}`;

  const contentDiv = document.createElement('div');
  contentDiv.className = 'message-content';
  contentDiv.textContent = content;

  messageDiv.appendChild(contentDiv);
  messagesContainer.appendChild(messageDiv);

  // Scroll to bottom
  messagesContainer.scrollTop = messagesContainer.scrollHeight;
}

async function loadConversations(shouldAutoOpenLatest = false) {
  try {
    const response = await fetch(`/chat/conversations?sessionId=${encodeURIComponent(getSessionId())}`);
    const data = await response.json();

    conversationsList.innerHTML = '';

    data.conversations.forEach((conv) => {
      const item = document.createElement('div');
      item.className = `conversation-item ${conv.id === currentConversationId ? 'active' : ''}`;

      const textSpan = document.createElement('span');
      textSpan.textContent = conv.title;
      textSpan.style.flex = '1';
      textSpan.style.cursor = 'pointer';
      textSpan.addEventListener('click', () => loadConversation(conv.id));

      const deleteBtn = document.createElement('button');
      deleteBtn.className = 'delete-chat-btn';
      deleteBtn.textContent = '✕';
      deleteBtn.type = 'button';
      deleteBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        deleteConversation(conv.id);
      });

      item.appendChild(textSpan);
      item.appendChild(deleteBtn);
      conversationsList.appendChild(item);
    });

    if (shouldAutoOpenLatest && data.conversations.length > 0 && !currentConversationId) {
      await loadConversation(data.conversations[0].id);
    }
  } catch (error) {
    console.error('Failed to load conversations:', error);
  }
}

async function loadConversation(conversationId) {
  try {
    const response = await fetch(`/chat/history/${conversationId}?sessionId=${encodeURIComponent(getSessionId())}`);
    const data = await response.json();

    currentConversationId = conversationId;
    chatTitle.textContent = data.conversation.title;

    // Clear and display messages
    messagesContainer.innerHTML = '';
    data.messages.forEach((msg) => {
      displayMessage(msg.content, msg.role);
    });

    // Enable input
    messageInput.disabled = false;
    sendBtn.disabled = false;
    messageInput.focus();

    // Update active state in sidebar
    await loadConversations();
  } catch (error) {
    console.error('Failed to load conversation:', error);
    showError('Failed to load conversation');
  }
}

async function updateConversationTitle(conversationId, title) {
  try {
    await fetch(`/chat/${conversationId}/title`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title, sessionId: getSessionId() }),
    });
  } catch (error) {
    console.error('Failed to update title:', error);
  }
}

async function deleteConversation(conversationId) {
  if (!confirm('Delete this conversation?')) return;

  try {
    await fetch(`/chat/${conversationId}`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId: getSessionId() }),
    });

    if (currentConversationId === conversationId) {
      currentConversationId = null;
      messagesContainer.innerHTML = `
        <div class="welcome-message">
          <h3>Welcome to Grok Chat</h3>
          <p>Start a new conversation or select one from the sidebar to begin.</p>
        </div>
      `;
      chatTitle.textContent = 'Start a new conversation';
      messageInput.disabled = true;
      sendBtn.disabled = true;
    }

    await loadConversations();
  } catch (error) {
    console.error('Failed to delete conversation:', error);
    showError('Failed to delete conversation');
  }
}

function showError(message) {
  const errorDiv = document.createElement('div');
  errorDiv.style.cssText = 'position: fixed; top: 20px; right: 20px; background: #b63b3b; color: white; padding: 16px 20px; border-radius: 8px; box-shadow: 0 4px 12px rgba(0,0,0,0.15); z-index: 9999;';
  errorDiv.textContent = message;
  document.body.appendChild(errorDiv);

  setTimeout(() => errorDiv.remove(), 4000);
}

// Start the app
init();
