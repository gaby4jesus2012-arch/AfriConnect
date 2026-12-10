import { Router } from 'express';
import { createHmac } from 'node:crypto';
import { v4 as uuidv4 } from 'uuid';
import { db } from '../db/database.js';
import { requireAuth } from '../middleware/auth.js';
import { createNotification } from '../utils/notifications.js';
import { isUserOnline } from '../utils/presence.js';

const router = Router();

function getMessagePermissionError(senderId: string, targetId: string): string | null {
  const blocked = db.prepare(`
    SELECT 1 FROM user_blocks
    WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)
  `).get(senderId, targetId, targetId, senderId);
  if (blocked) {
    return 'This user is unavailable for messages.';
  }

  const targetUser = db.prepare('SELECT message_permission FROM users WHERE id = ?')
    .get(targetId) as { message_permission: string } | undefined;
  if (!targetUser) {
    return 'User not found';
  }
  if (targetUser.message_permission === 'none') {
    return 'This user does not accept direct messages.';
  }
  if (targetUser.message_permission === 'followers') {
    const follows = db.prepare('SELECT 1 FROM follows WHERE follower_id = ? AND following_id = ?')
      .get(targetId, senderId);
    if (!follows) {
      return 'This user only accepts messages from accounts they follow.';
    }
  }
  return null;
}

router.get('/call-config', requireAuth, (req, res) => {
  const stunUrls = (process.env.AFRICONNECT_STUN_URL || 'stun:stun.l.google.com:19302')
    .split(',')
    .map((url) => url.trim())
    .filter((url) => /^stuns?:/i.test(url));
  const iceServers: Array<Record<string, string | string[]>> = [];
  if (stunUrls.length) iceServers.push({ urls: stunUrls });

  const turnUrls = (process.env.AFRICONNECT_TURN_URL || '')
    .split(',')
    .map((url) => url.trim())
    .filter((url) => /^turns?:/i.test(url));
  const turnSecret = process.env.AFRICONNECT_TURN_SHARED_SECRET;
  if (turnUrls.length && turnSecret) {
    const expiresAt = Math.floor(Date.now() / 1000) + 60 * 60;
    const username = `${expiresAt}:${req.user!.id}`;
    const credential = createHmac('sha1', turnSecret).update(username).digest('base64');
    iceServers.push({ urls: turnUrls, username, credential });
  }
  res.json({ iceServers, turnConfigured: turnUrls.length > 0 && Boolean(turnSecret) });
});

router.get('/conversations', requireAuth, (req, res) => {
  const viewerSettings = db.prepare('SELECT show_online_status FROM users WHERE id = ?')
    .get(req.user!.id) as { show_online_status: number } | undefined;
  const viewerShowsOnline = Boolean(viewerSettings?.show_online_status);

  const convs = db.prepare(`
    SELECT c.*, cm.role as my_role, cm.is_muted, cm.is_archived, cm.last_read_at,
           (SELECT content FROM messages m WHERE m.conversation_id = c.id AND m.is_deleted = 0 ORDER BY m.created_at DESC LIMIT 1) as last_message,
           (SELECT created_at FROM messages m WHERE m.conversation_id = c.id AND m.is_deleted = 0 ORDER BY m.created_at DESC LIMIT 1) as last_message_at
    FROM conversations c
    JOIN conversation_members cm ON cm.conversation_id = c.id
    WHERE cm.user_id = ?
    ORDER BY COALESCE(last_message_at, c.updated_at) DESC
  `).all(req.user!.id) as Array<Record<string, unknown>>;

  const hydrated = convs.map((conv) => {
    const members = db.prepare(`
      SELECT u.id, u.username, u.display_name, u.avatar_url, u.country_code,
             u.verification_type, u.owner_badge, u.show_online_status, cm.role
      FROM conversation_members cm
      JOIN users u ON u.id = cm.user_id
      WHERE cm.conversation_id = ?
    `).all(conv.id as string) as Array<Record<string, unknown>>;

    return {
      ...conv,
      members: members.map(({ show_online_status, ...m }) => ({
        ...m,
        is_online: viewerShowsOnline && Boolean(show_online_status) && isUserOnline(String(m.id)),
      })),
    };
  });

  // Also return public broadcast channels user can subscribe to
  const publicChannels = db.prepare(`
    SELECT c.*, (SELECT COUNT(*) FROM conversation_members cm WHERE cm.conversation_id = c.id) as members_count
    FROM conversations c
    WHERE c.type = 'channel' AND c.is_public = 1
    ORDER BY members_count DESC
  `).all();

  res.json({ conversations: hydrated, publicChannels });
});

router.post('/conversations', requireAuth, (req, res) => {
  const { type = 'direct', name = '', description = '', memberIds = [], isPublic = false } = req.body;
  if (!['direct', 'group', 'channel'].includes(type)) {
    res.status(400).json({ error: 'Choose a valid conversation type.' });
    return;
  }
  if (!Array.isArray(memberIds) || memberIds.some((id: unknown) => typeof id !== 'string')) {
    res.status(400).json({ error: 'Conversation members are invalid.' });
    return;
  }
  const targets = [...new Set<string>(memberIds)].filter((id) => id !== req.user!.id);
  if (targets.length + 1 > 8) {
    res.status(400).json({ error: 'A chat can have at most 8 people, including you.' });
    return;
  }
  if ((type === 'direct' && targets.length !== 1) || (type === 'group' && targets.length < 1)) {
    res.status(400).json({ error: type === 'direct' ? 'Choose one person for a direct chat.' : 'Choose at least one person for a group chat.' });
    return;
  }
  if (targets.length > 0) {
    const placeholders = targets.map(() => '?').join(', ');
    const validMembers = db.prepare(`SELECT COUNT(*) AS count FROM users WHERE id IN (${placeholders}) AND status = 'active'`)
      .get(...targets) as { count: number };
    if (validMembers.count !== targets.length) {
      res.status(404).json({ error: 'One or more selected people are unavailable.' });
      return;
    }
  }

  if (type === 'direct' && targets.length === 1) {
    const targetId = targets[0];
    const permissionError = getMessagePermissionError(req.user!.id, targetId);
    if (permissionError) {
      res.status(permissionError === 'User not found' ? 404 : 403).json({ error: permissionError });
      return;
    }

    // Check if direct conversation already exists
    const existing = db.prepare(`
      SELECT c.id FROM conversations c
      JOIN conversation_members cm1 ON cm1.conversation_id = c.id AND cm1.user_id = ?
      JOIN conversation_members cm2 ON cm2.conversation_id = c.id AND cm2.user_id = ?
      WHERE c.type = 'direct'
      LIMIT 1
    `).get(req.user!.id, targetId) as { id: string } | undefined;

    if (existing) {
      res.json({ conversationId: existing.id });
      return;
    }
  } else if (type === 'group') {
    for (const targetId of targets) {
      const permissionError = getMessagePermissionError(req.user!.id, targetId);
      if (permissionError) {
        res.status(permissionError === 'User not found' ? 404 : 403).json({ error: permissionError });
        return;
      }
    }
  }

  const convId = uuidv4();
  db.prepare(`
    INSERT INTO conversations (id, type, name, description, is_public, creator_id)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(convId, type, name, description, isPublic ? 1 : 0, req.user!.id);

  const insertMember = db.prepare('INSERT OR IGNORE INTO conversation_members (conversation_id, user_id, role) VALUES (?, ?, ?)');
  insertMember.run(convId, req.user!.id, 'admin');
  for (const uid of targets) {
    if (uid !== req.user!.id) {
      insertMember.run(convId, uid, 'member');
    }
  }

  res.status(201).json({ conversationId: convId });
});

router.post('/conversations/:id/join', requireAuth, (req, res) => {
  const conv = db.prepare("SELECT id, is_public FROM conversations WHERE id = ? AND type = 'channel'").get(String(req.params.id)) as { id: string; is_public: number } | undefined;
  if (!conv || !conv.is_public) {
    res.status(404).json({ error: 'Public channel not found' });
    return;
  }
  const alreadyMember = db.prepare('SELECT 1 FROM conversation_members WHERE conversation_id = ? AND user_id = ?')
    .get(conv.id, req.user!.id);
  if (!alreadyMember) {
    const { count } = db.prepare('SELECT COUNT(*) AS count FROM conversation_members WHERE conversation_id = ?')
      .get(conv.id) as { count: number };
    if (count >= 8) {
      res.status(409).json({ error: 'This chat already has the maximum of 8 people.' });
      return;
    }
  }
  db.prepare('INSERT OR IGNORE INTO conversation_members (conversation_id, user_id, role) VALUES (?, ?, \'member\')').run(conv.id, req.user!.id);
  res.json({ joined: true });
});

router.get('/conversations/:id/messages', requireAuth, (req, res) => {
  const convId = String(req.params.id);
  const member = db.prepare('SELECT 1 FROM conversation_members WHERE conversation_id = ? AND user_id = ?').get(convId, req.user!.id);
  if (!member) {
    res.status(403).json({ error: 'Not a member of this conversation' });
    return;
  }

  const viewerSettings = db.prepare('SELECT show_read_receipts FROM users WHERE id = ?')
    .get(req.user!.id) as { show_read_receipts: number } | undefined;
  const viewerShowsReadReceipts = Boolean(viewerSettings?.show_read_receipts);

  if (viewerShowsReadReceipts) {
    db.prepare("UPDATE conversation_members SET last_read_at = datetime('now') WHERE conversation_id = ? AND user_id = ?")
      .run(convId, req.user!.id);
  }

  let otherLastReadAt: string | null = null;
  const conv = db.prepare('SELECT type FROM conversations WHERE id = ?').get(convId) as { type: string } | undefined;
  if (conv?.type === 'direct' && viewerShowsReadReceipts) {
    const otherRead = db.prepare(`
      SELECT cm.last_read_at, u.show_read_receipts
      FROM conversation_members cm
      JOIN users u ON u.id = cm.user_id
      WHERE cm.conversation_id = ? AND cm.user_id <> ?
      LIMIT 1
    `).get(convId, req.user!.id) as { last_read_at: string | null; show_read_receipts: number } | undefined;
    if (otherRead?.show_read_receipts && otherRead.last_read_at) {
      otherLastReadAt = otherRead.last_read_at;
    }
  }

  const messages = db.prepare(`
    SELECT m.*, u.username as sender_username, u.display_name as sender_name, u.avatar_url as sender_avatar, u.verification_type as sender_verification, u.owner_badge as sender_owner_badge
    FROM messages m
    JOIN users u ON u.id = m.sender_id
    WHERE m.conversation_id = ?
    ORDER BY m.created_at ASC
  `).all(convId) as Array<Record<string, unknown>>;

  const hydrated = messages.map((m) => {
    const reactions = db.prepare('SELECT emoji, COUNT(*) as count FROM message_reactions WHERE message_id = ? GROUP BY emoji').all(m.id as string);
    return { ...m, reactions };
  });

  res.json({ messages: hydrated, other_last_read_at: otherLastReadAt });
});

router.post('/conversations/:id/messages', requireAuth, (req, res) => {
  const convId = String(req.params.id);
  const member = db.prepare('SELECT role FROM conversation_members WHERE conversation_id = ? AND user_id = ?')
    .get(convId, req.user!.id) as { role: string } | undefined;
  if (!member) {
    res.status(403).json({ error: 'Not a member of this conversation' });
    return;
  }

  const conv = db.prepare('SELECT type FROM conversations WHERE id = ?').get(convId) as { type: string };
  if (conv.type === 'channel' && member.role !== 'admin') {
    res.status(403).json({ error: 'Only channel admins can broadcast messages.' });
    return;
  }

  if (conv.type === 'direct') {
    const otherMember = db.prepare(`
      SELECT user_id FROM conversation_members WHERE conversation_id = ? AND user_id <> ? LIMIT 1
    `).get(convId, req.user!.id) as { user_id: string } | undefined;
    if (otherMember) {
      const permissionError = getMessagePermissionError(req.user!.id, otherMember.user_id);
      if (permissionError) {
        res.status(403).json({ error: permissionError });
        return;
      }
    }
  }

  const { content = '', messageType = 'text', mediaUrl = '', replyToId = null } = req.body;
  if (!String(content).trim() && !mediaUrl) {
    res.status(400).json({ error: 'Message content or media required' });
    return;
  }

  const msgId = uuidv4();
  db.prepare(`
    INSERT INTO messages (id, conversation_id, sender_id, content, message_type, media_url, reply_to_id)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(msgId, String(req.params.id), req.user!.id, String(content).trim(), messageType, mediaUrl, replyToId || null);

  db.prepare("UPDATE conversations SET updated_at = datetime('now') WHERE id = ?").run(String(req.params.id));

  const created = db.prepare(`
    SELECT m.*, u.username as sender_username, u.display_name as sender_name, u.avatar_url as sender_avatar, u.verification_type as sender_verification, u.owner_badge as sender_owner_badge
    FROM messages m JOIN users u ON u.id = m.sender_id WHERE m.id = ?
  `).get(msgId);

  const recipients = db.prepare(`
    SELECT user_id FROM conversation_members
    WHERE conversation_id = ? AND user_id != ?
  `).all(String(req.params.id), req.user!.id) as Array<{ user_id: string }>;
  for (const recipient of recipients) {
    createNotification({
      userId: recipient.user_id,
      actorId: req.user!.id,
      category: 'message',
      title: `New message from ${req.user!.display_name}`,
      body: String(content).trim().slice(0, 160) || 'Sent an attachment.',
      linkUrl: '/messages',
      preference: 'notify_messages',
    });
  }

  res.status(201).json({ message: created });
});

router.delete('/messages/:id', requireAuth, (req, res) => {
  const msg = db.prepare('SELECT sender_id FROM messages WHERE id = ?').get(String(req.params.id)) as { sender_id: string } | undefined;
  if (!msg || msg.sender_id !== req.user!.id) {
    res.status(403).json({ error: 'Forbidden' });
    return;
  }
  db.prepare("UPDATE messages SET is_deleted = 1, content = 'Message deleted' WHERE id = ?").run(String(req.params.id));
  res.json({ ok: true });
});

router.post('/messages/:id/react', requireAuth, (req, res) => {
  const { emoji = '👍' } = req.body;
  const existing = db.prepare('SELECT 1 FROM message_reactions WHERE message_id = ? AND user_id = ? AND emoji = ?')
    .get(String(req.params.id), req.user!.id, emoji);
  if (existing) {
    db.prepare('DELETE FROM message_reactions WHERE message_id = ? AND user_id = ? AND emoji = ?').run(String(req.params.id), req.user!.id, emoji);
  } else {
    db.prepare('INSERT INTO message_reactions (message_id, user_id, emoji) VALUES (?, ?, ?)').run(String(req.params.id), req.user!.id, emoji);
  }
  res.json({ ok: true });
});

export default router;
