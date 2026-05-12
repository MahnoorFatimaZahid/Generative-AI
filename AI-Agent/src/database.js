import Database from 'better-sqlite3';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dbPath = path.join(__dirname, '..', 'chat.db');

const db = new Database(dbPath);

// Enable foreign keys
db.pragma('foreign_keys = ON');

function columnExists(tableName, columnName) {
  const columns = db.prepare(`PRAGMA table_info(${tableName})`).all();
  return columns.some((column) => column.name === columnName);
}

// Initialize database tables
function initializeDatabase() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS conversations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT,
      sessionId TEXT,
      createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
      updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      conversationId INTEGER NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('user', 'assistant')),
      content TEXT NOT NULL,
      createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (conversationId) REFERENCES conversations(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_messages_conversation 
    ON messages(conversationId, createdAt);
  `);

  if (!columnExists('conversations', 'sessionId')) {
    db.exec(`ALTER TABLE conversations ADD COLUMN sessionId TEXT`);
  }

  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_conversations_session_updated 
    ON conversations(sessionId, updatedAt DESC);
  `);
}

// Create a new conversation
function createConversation(title = 'New Chat', sessionId) {
  const stmt = db.prepare('INSERT INTO conversations (title, sessionId) VALUES (?, ?)');
  const result = stmt.run(title, sessionId);
  return result.lastInsertRowid;
}

// Add a message to a conversation
function addMessage(conversationId, role, content, sessionId) {
  const stmt = db.prepare(`
    INSERT INTO messages (conversationId, role, content)
    VALUES (?, ?, ?)
  `);
  const result = stmt.run(conversationId, role, content);
  
  // Update conversation updatedAt
  const updateStmt = db.prepare('UPDATE conversations SET updatedAt = CURRENT_TIMESTAMP WHERE id = ? AND sessionId = ?');
  updateStmt.run(conversationId, sessionId);
  
  return result.lastInsertRowid;
}

// Get conversation history
function getConversation(conversationId, sessionId) {
  const stmt = db.prepare(`
    SELECT id, title, sessionId, createdAt, updatedAt
    FROM conversations
    WHERE id = ? AND sessionId = ?
  `);
  return stmt.get(conversationId, sessionId);
}

// Get all messages in a conversation
function getMessages(conversationId) {
  const stmt = db.prepare(`
    SELECT id, role, content, createdAt
    FROM messages
    WHERE conversationId = ?
    ORDER BY createdAt ASC
  `);
  return stmt.all(conversationId);
}

// Get all conversations
function getAllConversations(sessionId) {
  const stmt = db.prepare(`
    SELECT id, title, sessionId, createdAt, updatedAt
    FROM conversations
    WHERE sessionId = ?
    ORDER BY updatedAt DESC
  `);
  return stmt.all(sessionId);
}

// Delete a conversation
function deleteConversation(conversationId, sessionId) {
  const stmt = db.prepare('DELETE FROM conversations WHERE id = ? AND sessionId = ?');
  return stmt.run(conversationId, sessionId).changes > 0;
}

// Update conversation title
function updateConversationTitle(conversationId, title, sessionId) {
  const stmt = db.prepare('UPDATE conversations SET title = ?, updatedAt = CURRENT_TIMESTAMP WHERE id = ? AND sessionId = ?');
  return stmt.run(title, conversationId, sessionId).changes > 0;
}

function cleanupExpiredConversations() {
  const stmt = db.prepare(`
    DELETE FROM conversations
    WHERE datetime(updatedAt) < datetime('now', '-24 hours')
  `);
  return stmt.run().changes;
}

// Export database functions
export {
  db,
  initializeDatabase,
  createConversation,
  addMessage,
  getConversation,
  getMessages,
  getAllConversations,
  deleteConversation,
  updateConversationTitle,
  cleanupExpiredConversations,
};
