import { Router } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { db } from '../db/database.js';
import { requireAuth } from '../middleware/auth.js';

const router = Router();

// FIRO's provider configuration is server-only. Nothing here is sent to the browser.
const FIRO_SERVICE_URL = (process.env.FIRO_SERVICE_URL || 'http://127.0.0.1:11434').replace(/\/+$/, '');
const FIRO_SERVICE_MODEL = process.env.FIRO_SERVICE_MODEL || 'qwen3.5:4b';
const FIRO_TIMEOUT_MS = Math.max(10_000, Number(process.env.FIRO_TIMEOUT_MS || 120_000));

const FIRO_SYSTEM_PROMPT = `You are FIRO, the official assistant of AfriConnect. You are friendly, useful, thoughtful, respectful, creative and culturally aware. Help with everyday tasks, writing, learning, planning, brainstorming and casual conversation. Understand African contexts and languages respectfully without stereotyping. Be honest about uncertainty and never invent live facts.`;

type ChatMessage = { role: 'system' | 'user' | 'assistant'; content: string };

async function requestFiro(messages: ChatMessage[], stream: boolean) {
  return fetch(`${FIRO_SERVICE_URL}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: FIRO_SERVICE_MODEL, stream, messages }),
    signal: AbortSignal.timeout(FIRO_TIMEOUT_MS),
  });
}

function getOwnedConversation(id: string, userId: string) {
  return db.prepare('SELECT id FROM ai_conversations WHERE id = ? AND user_id = ?').get(id, userId) as { id: string } | undefined;
}

router.get('/status', async (_req, res) => {
  try {
    const response = await fetch(`${FIRO_SERVICE_URL}/api/tags`, { signal: AbortSignal.timeout(5000) });
    if (!response.ok) return res.json({ connected: false, requestedModel: FIRO_SERVICE_MODEL, modelAvailable: false });
    const data = await response.json() as { models?: Array<{ name?: string; model?: string }> };
    const models = data.models || [];
    const modelAvailable = models.some((m) => (m.name || m.model || '').split(':')[0] === FIRO_SERVICE_MODEL.split(':')[0] && (m.name || m.model || '') === FIRO_SERVICE_MODEL);
    res.json({ connected: true, requestedModel: FIRO_SERVICE_MODEL, modelAvailable });
  } catch {
    res.json({ connected: false, requestedModel: FIRO_SERVICE_MODEL, modelAvailable: false });
  }
});

router.get('/conversations', requireAuth, (req, res) => {
  const conversations = db.prepare('SELECT id, title, created_at, updated_at FROM ai_conversations WHERE user_id = ? ORDER BY updated_at DESC').all(req.user!.id);
  res.json({ conversations });
});

router.post('/conversations', requireAuth, (req, res) => {
  const title = String(req.body?.title || 'New FIRO Chat').trim().slice(0, 80) || 'New FIRO Chat';
  const id = uuidv4();
  db.prepare('INSERT INTO ai_conversations (id, user_id, title) VALUES (?, ?, ?)').run(id, req.user!.id, title);
  const conversation = db.prepare('SELECT id, title, created_at, updated_at FROM ai_conversations WHERE id = ?').get(id);
  res.status(201).json({ conversation });
});

router.get('/conversations/:id/messages', requireAuth, (req, res) => {
  const id = String(req.params.id);
  if (!getOwnedConversation(id, req.user!.id)) return res.status(404).json({ error: 'Conversation not found.' });
  const messages = db.prepare("SELECT id, role, content, created_at FROM ai_messages WHERE conversation_id = ? AND role IN ('user','assistant') ORDER BY created_at ASC").all(id);
  res.json({ messages });
});

router.delete('/conversations/:id', requireAuth, (req, res) => {
  db.prepare('DELETE FROM ai_conversations WHERE id = ? AND user_id = ?').run(String(req.params.id), req.user!.id);
  res.json({ ok: true });
});

router.delete('/conversations', requireAuth, (req, res) => {
  db.prepare('DELETE FROM ai_conversations WHERE user_id = ?').run(req.user!.id);
  res.json({ ok: true });
});

router.post('/chat', requireAuth, async (req, res) => {
  const prompt = String(req.body?.prompt || '').trim().slice(0, 12_000);
  if (!prompt) return res.status(400).json({ error: 'Write a message first.' });

  let conversationId = String(req.body?.conversationId || '');
  if (conversationId && !getOwnedConversation(conversationId, req.user!.id)) {
    return res.status(404).json({ error: 'Conversation not found.' });
  }
  if (!conversationId) {
    conversationId = uuidv4();
    const title = prompt.slice(0, 48) + (prompt.length > 48 ? '…' : '');
    db.prepare('INSERT INTO ai_conversations (id, user_id, title) VALUES (?, ?, ?)').run(conversationId, req.user!.id, title);
  }

  db.prepare("INSERT INTO ai_messages (id, conversation_id, role, content) VALUES (?, ?, 'user', ?)").run(uuidv4(), conversationId, prompt);
  const history = db.prepare("SELECT role, content FROM ai_messages WHERE conversation_id = ? AND role IN ('user','assistant') ORDER BY created_at ASC LIMIT 20")
    .all(conversationId) as Array<{ role: 'user' | 'assistant'; content: string }>;

  res.status(200).set({ 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  res.flushHeaders();
  res.write(`data: ${JSON.stringify({ type: 'meta', conversationId })}\n\n`);

  let fullResponse = '';
  let saved = false;
  const saveAssistant = () => {
    if (saved || !fullResponse.trim()) return;
    saved = true;
    db.prepare("INSERT INTO ai_messages (id, conversation_id, role, content) VALUES (?, ?, 'assistant', ?)").run(uuidv4(), conversationId, fullResponse);
    db.prepare("UPDATE ai_conversations SET updated_at = datetime('now') WHERE id = ?").run(conversationId);
  };

  try {
    const upstream = await requestFiro([{ role: 'system', content: FIRO_SYSTEM_PROMPT }, ...history], true);
    if (!upstream.ok || !upstream.body) {
      res.write(`data: ${JSON.stringify({ type: 'error', error: 'FIRO is taking a short break. Please try again shortly.' })}\n\n`);
      return res.end();
    }
    const reader = upstream.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';
      for (const line of lines) {
        if (!line.trim()) continue;
        try {
          const item = JSON.parse(line) as { message?: { content?: string }; done?: boolean; error?: string };
          if (item.message?.content) {
            fullResponse += item.message.content;
            res.write(`data: ${JSON.stringify({ type: 'token', content: item.message.content })}\n\n`);
          }
          if (item.done) saveAssistant();
          if (item.error) throw new Error('FIRO response failed');
        } catch (error) {
          if (error instanceof Error && error.message === 'FIRO response failed') throw error;
          // Ignore incomplete stream fragments.
        }
      }
    }
    if (buffer.trim()) {
      try {
        const item = JSON.parse(buffer) as { message?: { content?: string }; done?: boolean; error?: string };
        if (item.message?.content) {
          fullResponse += item.message.content;
          res.write(`data: ${JSON.stringify({ type: 'token', content: item.message.content })}\n\n`);
        }
        if (item.error) throw new Error('FIRO response failed');
      } catch (error) {
        if (error instanceof Error && error.message === 'FIRO response failed') throw error;
      }
    }
    saveAssistant();
    res.write(`data: ${JSON.stringify({ type: 'done' })}\n\n`);
    res.end();
  } catch {
    if (!res.writableEnded) {
      res.write(`data: ${JSON.stringify({ type: 'error', error: 'FIRO is taking a short break. Please try again shortly.' })}\n\n`);
      res.end();
    }
  }
});

router.post('/assist', requireAuth, async (req, res) => {
  const input = String(req.body?.input || '').trim().slice(0, 12_000);
  if (!input) return res.status(400).json({ error: 'Add some text first.' });
  const task = String(req.body?.task || 'general');
  const language = String(req.body?.targetLanguage || 'English').slice(0, 60);
  const instructions: Record<string, string> = {
    post_draft: 'Write an engaging, authentic AfriConnect social post with a few relevant hashtags based on this idea:',
    caption: 'Create a concise, vibrant social caption based on:',
    translate: `Translate the following text accurately into ${language}, preserving tone and cultural nuance:`,
    marketplace_listing: 'Write a clear, trustworthy marketplace product description based on:',
  };
  try {
    const upstream = await requestFiro([
      { role: 'system', content: FIRO_SYSTEM_PROMPT },
      { role: 'user', content: `${instructions[task] || 'Help the user with this request:'}\n\n${input}` },
    ], false);
    if (!upstream.ok) return res.status(503).json({ error: 'FIRO is taking a short break. Please try again shortly.' });
    const data = await upstream.json() as { message?: { content?: string } };
    const result = String(data.message?.content || '').trim();
    if (!result) return res.status(503).json({ error: 'FIRO could not complete that request. Please try again.' });
    res.json({ result, ai_generated: true });
  } catch {
    res.status(503).json({ error: 'FIRO is taking a short break. Please try again shortly.' });
  }
});

export default router;
