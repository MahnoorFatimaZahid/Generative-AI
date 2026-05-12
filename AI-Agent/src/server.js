import express from 'express';
import "dotenv/config";
import { invokeGrok } from './grokClient.js';
import {
  initializeDatabase,
  createConversation,
  addMessage,
  getConversation,
  getMessages,
  getAllConversations,
  deleteConversation,
  updateConversationTitle,
  cleanupExpiredConversations,
} from './database.js';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const app = express();
const PORT = process.env.PORT || 3000;
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const publicDir = path.join(__dirname, '..', 'public');

app.use(express.json());

app.get('/health', (req, res) => {
  res.json({ status: 'ok' });
});

// Initialize database on startup
initializeDatabase();
cleanupExpiredConversations();
setInterval(cleanupExpiredConversations, 60 * 60 * 1000);

function getSessionId(req) {
  return req.body?.sessionId || req.query?.sessionId || null;
}

// Chat endpoints for conversation history
app.post('/chat/new', (req, res) => {
  try {
    const title = req.body?.title || 'New Chat';
    const sessionId = getSessionId(req);

    if (!sessionId || typeof sessionId !== 'string') {
      return res.status(400).json({ error: 'sessionId is required' });
    }

    const conversationId = createConversation(title, sessionId);
    return res.json({ conversationId });
  } catch (error) {
    return res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to create conversation',
    });
  }
});

app.post('/chat/message', async (req, res) => {
  try {
    const conversationId = req.body?.conversationId;
    const prompt = req.body?.prompt;
    const model = req.body?.model;
    const temperature = req.body?.temperature;
    const topP = req.body?.topP;
    const maxTokens = req.body?.maxTokens;
    const systemPrompt = req.body?.systemPrompt;
    const sessionId = getSessionId(req);

    if (!conversationId || typeof conversationId !== 'number') {
      return res.status(400).json({ error: 'conversationId is required' });
    }

    if (!sessionId || typeof sessionId !== 'string') {
      return res.status(400).json({ error: 'sessionId is required' });
    }

    if (!prompt || typeof prompt !== 'string') {
      return res.status(400).json({ error: 'prompt is required and must be a string' });
    }

    cleanupExpiredConversations();

    const conversation = getConversation(conversationId, sessionId);
    if (!conversation) {
      return res.status(404).json({ error: 'Conversation not found' });
    }

    // Store user message
    addMessage(conversationId, 'user', prompt, sessionId);

    // Parse parameters
    let parsedTemperature;
    let parsedTopP;
    let parsedMaxTokens;

    try {
      parsedTemperature = parseNumber(temperature, 'temperature', 0, 2);
      parsedTopP = parseNumber(topP, 'topP', 0, 1);
      parsedMaxTokens = parseOptionalInteger(maxTokens, 'maxTokens', 1);
    } catch (error) {
      return res.status(400).json({
        error: error instanceof Error ? error.message : 'Invalid parameter value',
      });
    }

    if (systemPrompt !== undefined && typeof systemPrompt !== 'string') {
      return res.status(400).json({ error: 'systemPrompt must be a string if provided' });
    }

    // Get AI response
    const reply = await invokeGrok(prompt, {
      model,
      temperature: parsedTemperature,
      topP: parsedTopP,
      maxTokens: parsedMaxTokens,
      systemPrompt,
    });

    // Store AI response
    addMessage(conversationId, 'assistant', reply, sessionId);

    return res.json({ reply, conversationId });
  } catch (error) {
    return res.status(500).json({
      error: error instanceof Error ? error.message : 'Unexpected server error',
    });
  }
});

app.get('/chat/history/:id', (req, res) => {
  try {
    const conversationId = parseInt(req.params.id);
    const sessionId = getSessionId(req);

    if (!sessionId || typeof sessionId !== 'string') {
      return res.status(400).json({ error: 'sessionId is required' });
    }

    cleanupExpiredConversations();

    const conversation = getConversation(conversationId, sessionId);
    if (!conversation) {
      return res.status(404).json({ error: 'Conversation not found' });
    }

    const messages = getMessages(conversationId);
    return res.json({ conversation, messages });
  } catch (error) {
    return res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to fetch conversation',
    });
  }
});

app.get('/chat/conversations', (req, res) => {
  try {
    const sessionId = getSessionId(req);

    if (!sessionId || typeof sessionId !== 'string') {
      return res.status(400).json({ error: 'sessionId is required' });
    }

    cleanupExpiredConversations();

    const conversations = getAllConversations(sessionId);
    return res.json({ conversations });
  } catch (error) {
    return res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to fetch conversations',
    });
  }
});

app.delete('/chat/:id', (req, res) => {
  try {
    const conversationId = parseInt(req.params.id);
    const sessionId = getSessionId(req);

    if (!sessionId || typeof sessionId !== 'string') {
      return res.status(400).json({ error: 'sessionId is required' });
    }

    const deleted = deleteConversation(conversationId, sessionId);
    if (!deleted) {
      return res.status(404).json({ error: 'Conversation not found' });
    }
    return res.json({ success: true });
  } catch (error) {
    return res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to delete conversation',
    });
  }
});

app.put('/chat/:id/title', (req, res) => {
  try {
    const conversationId = parseInt(req.params.id);
    const title = req.body?.title;
    const sessionId = getSessionId(req);

    if (!sessionId || typeof sessionId !== 'string') {
      return res.status(400).json({ error: 'sessionId is required' });
    }

    if (!title) {
      return res.status(400).json({ error: 'title is required' });
    }
    const updated = updateConversationTitle(conversationId, title, sessionId);
    if (!updated) {
      return res.status(404).json({ error: 'Conversation not found' });
    }
    return res.json({ success: true });
  } catch (error) {
    return res.status(500).json({
      error: error instanceof Error ? error.message : 'Failed to update title',
    });
  }
});


app.post('/grok', async (req, res) => {
  try {
    const prompt = req.body?.prompt;
    const model = req.body?.model;
    const temperature = req.body?.temperature;
    const topP = req.body?.topP;
    const maxTokens = req.body?.maxTokens;
    const systemPrompt = req.body?.systemPrompt;

    if (!prompt || typeof prompt !== 'string') {
      return res.status(400).json({ error: 'prompt is required and must be a string' });
    }

    let parsedTemperature;
    let parsedTopP;
    let parsedMaxTokens;

    try {
      parsedTemperature = parseNumber(temperature, 'temperature', 0, 2);
      parsedTopP = parseNumber(topP, 'topP', 0, 1);
      parsedMaxTokens = parseOptionalInteger(maxTokens, 'maxTokens', 1);
    } catch (error) {
      return res.status(400).json({
        error: error instanceof Error ? error.message : 'Invalid parameter value',
      });
    }

    if (systemPrompt !== undefined && typeof systemPrompt !== 'string') {
      return res.status(400).json({ error: 'systemPrompt must be a string if provided' });
    }

    const reply = await invokeGrok(prompt, {
      model,
      temperature: parsedTemperature,
      topP: parsedTopP,
      maxTokens: parsedMaxTokens,
      systemPrompt,
    });
    return res.json({ reply });
  } catch (error) {
    return res.status(500).json({
      error: error instanceof Error ? error.message : 'Unexpected server error',
    });
  }
});

function parseNumber(value, label, min, max) {
  if (value === undefined || value === null || value === '') {
    return undefined;
  }

  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < min || parsed > max) {
    throw new Error(`${label} must be a number between ${min} and ${max}`);
  }

  return parsed;
}

function parseOptionalInteger(value, label, min) {
  if (value === undefined || value === null || value === '') {
    return undefined;
  }

  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < min) {
    throw new Error(`${label} must be an integer greater than or equal to ${min}`);
  }

  return parsed;
}

// Serve static files after all API routes
app.use(express.static(publicDir));

app.get('/', (req, res) => {
  res.sendFile(path.join(publicDir, 'index.html'));
});

app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});
