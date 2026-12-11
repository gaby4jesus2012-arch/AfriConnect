import { Router, Request, Response, NextFunction } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { db } from '../db/database.js';
import { hashPassword } from '../utils/crypto.js';
import { generatePublicId } from '../utils/publicId.js';
import { optionalAuth, requireAdmin, requireAuth, requireStrictAdmin } from '../middleware/auth.js';

const router = Router();

function requireOwner(req: Request, res: Response, next: NextFunction): void {
  if (!req.user) { res.status(401).json({ error: 'Authentication required.' }); return; }
  if (req.user.role !== 'owner') { res.status(403).json({ error: 'Only the platform owner can perform this action.' }); return; }
  next();
}

// --- NOTIFICATIONS ---
router.get('/notifications', requireAuth, (req, res) => {
  const category = String(req.query.category || '');
  let sql = `
    SELECT n.*, u.username as actor_username, u.display_name as actor_name, u.avatar_url as actor_avatar
    FROM notifications n
    LEFT JOIN users u ON u.id = n.actor_id
    WHERE n.user_id = ?
  `;
  const params: string[] = [req.user!.id];
  if (category && category !== 'all') {
    sql += ' AND n.category = ?';
    params.push(category);
  }
  sql += ' ORDER BY n.created_at DESC LIMIT 50';

  const notifications = db.prepare(sql).all(...params);
  const unreadCount = (db.prepare('SELECT COUNT(*) as c FROM notifications WHERE user_id = ? AND is_read = 0').get(req.user!.id) as { c: number }).c;
  res.json({ notifications, unread_count: unreadCount });
});

router.post('/notifications/read-all', requireAuth, (req, res) => {
  db.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ?').run(req.user!.id);
  res.json({ ok: true });
});

router.post('/notifications/:id/read', requireAuth, (req, res) => {
  db.prepare('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?').run(String(req.params.id), req.user!.id);
  res.json({ ok: true });
});

// --- GLOBAL SEARCH ---
router.get('/search', optionalAuth, (req, res) => {
  const q = String(req.query.q || '').trim();
  const country = String(req.query.country || '');
  if (!q) {
    res.json({ users: [], posts: [], communities: [], listings: [], jobs: [], events: [], courses: [], news: [] });
    return;
  }
  const like = `%${q}%`;
  const countryFilter = country ? ' AND country_code = ?' : '';
  const cParams = country ? [country] : [];

  const users = db.prepare(`
    SELECT id, username, display_name, bio, avatar_url, country_code, verification_type, owner_badge
    FROM users
    WHERE searchable = 1 AND status = 'active' AND (username LIKE ? OR display_name LIKE ? OR bio LIKE ?) ${countryFilter}
    LIMIT 15
  `).all(like, like, like, ...cParams);

  const posts = db.prepare(`
    SELECT p.id, p.content, p.post_type, p.country_code, p.created_at,
           u.username as author_username, u.display_name as author_name, u.verification_type as author_verification, u.owner_badge as author_owner_badge
    FROM posts p JOIN users u ON u.id = p.author_id
    WHERE p.is_draft = 0 AND p.audience = 'public' AND (p.content LIKE ? OR p.hashtags_json LIKE ?) ${country ? 'AND p.country_code = ?' : ''}
    ORDER BY p.created_at DESC LIMIT 20
  `).all(like, like, ...cParams);

  const communities = db.prepare(`
    SELECT id, slug, name, description, category, country_code
    FROM communities WHERE name LIKE ? OR description LIKE ? LIMIT 10
  `).all(like, like);

  const listings = db.prepare(`
    SELECT id, title, price, currency, category, country_code
    FROM marketplace_listings WHERE status = 'active' AND (title LIKE ? OR description LIKE ?) LIMIT 10
  `).all(like, like);

  const jobs = db.prepare(`
    SELECT id, title, company_name, opportunity_type, country_code, is_remote
    FROM jobs WHERE status = 'open' AND (title LIKE ? OR company_name LIKE ? OR description LIKE ?) LIMIT 10
  `).all(like, like, like);

  const events = db.prepare(`
    SELECT id, title, category, country_code, starts_at
    FROM events WHERE title LIKE ? OR description LIKE ? LIMIT 10
  `).all(like, like);

  const news = db.prepare(`
    SELECT id, title, section, integrity_label, source_name
    FROM news_articles WHERE title LIKE ? OR summary LIKE ? LIMIT 10
  `).all(like, like);

  const courses = db.prepare(`
    SELECT id, title, category, level, is_free, price, currency
    FROM courses WHERE title LIKE ? OR description LIKE ? LIMIT 10
  `).all(like, like);

  res.json({ users, posts, communities, listings, jobs, events, courses, news });
});

// --- REPORTING ---
router.post('/reports', requireAuth, (req, res) => {
  const { targetType, targetId, category, reason = '' } = req.body;
  if (!targetType || !targetId || !category) {
    res.status(400).json({ error: 'Target type, target ID, and category are required.' });
    return;
  }
  const id = uuidv4();
  db.prepare(`
    INSERT INTO reports (id, reporter_id, target_type, target_id, category, reason)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(id, req.user!.id, targetType, targetId, category, reason);
  res.status(201).json({ id, status: 'pending' });
});

// --- SUPPORT CENTER (FIRO AI first-line + Human Escalation) ---
router.get('/support/tickets', requireAuth, (req, res) => {
  const isStaff = ['admin', 'owner', 'moderator'].includes(req.user!.role);
  const tickets = isStaff && req.query.all === '1'
    ? db.prepare(`
        SELECT t.*, u.username, u.display_name
        FROM support_tickets t JOIN users u ON u.id = t.user_id
        ORDER BY t.updated_at DESC
      `).all()
    : db.prepare('SELECT * FROM support_tickets WHERE user_id = ? ORDER BY updated_at DESC').all(req.user!.id);

  res.json({ tickets });
});

router.post('/support/tickets', requireAuth, async (req, res) => {
  const { category = 'General', subject, description } = req.body;
  if (!subject || !description) {
    res.status(400).json({ error: 'Subject and description are required.' });
    return;
  }

  const ticketId = uuidv4();
  const ticketNumber = 'AC-' + Math.floor(100000 + Math.random() * 900000);

  db.prepare(`
    INSERT INTO support_tickets (id, ticket_number, user_id, category, subject, status)
    VALUES (?, ?, ?, ?, ?, 'ai_handling')
  `).run(ticketId, ticketNumber, req.user!.id, category, subject);

  db.prepare('INSERT INTO support_messages (id, ticket_id, sender_type, sender_id, content) VALUES (?, ?, \'user\', ?, ?)')
    .run(uuidv4(), ticketId, req.user!.id, description);

  // FIRO support uses the same private server-side assistant configuration as chat.
  const endpoint = (process.env.FIRO_SERVICE_URL || 'http://127.0.0.1:11434').replace(/\/+$/, '');
  const model = process.env.FIRO_SERVICE_MODEL || 'qwen3.5:4b';
  let aiReply = '';
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30_000);
    try {
      const resp = await fetch(`${endpoint}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          model,
          stream: false,
          messages: [
            { role: 'system', content: 'You are FIRO, AfriConnect’s friendly support assistant. Give a helpful, concise first response. Never claim to have changed account data. If a human administrator must investigate or take action, clearly tell the user that the support team will review the request.' },
            { role: 'user', content: `Category: ${category}\nSubject: ${subject}\nIssue: ${description}` },
          ],
        }),
      });
      if (resp.ok) {
        const data = (await resp.json()) as { message?: { content?: string } };
        aiReply = String(data.message?.content || '').trim();
      }
    } finally {
      clearTimeout(timer);
    }
  } catch {
    // Keep provider diagnostics private; continue creating the support ticket.
  }

  if (!aiReply) {
    aiReply = `Your support request ${ticketNumber} has been received. Our support team will review it and follow up here.`;
    db.prepare("UPDATE support_tickets SET status = 'escalated', updated_at = datetime('now') WHERE id = ?").run(ticketId);
  }

  db.prepare('INSERT INTO support_messages (id, ticket_id, sender_type, content) VALUES (?, ?, \'firo_ai\', ?)')
    .run(uuidv4(), ticketId, aiReply);

  res.status(201).json({ id: ticketId, ticketNumber, aiReply });
});

router.get('/support/tickets/:id/messages', requireAuth, (req, res) => {
  const ticket = db.prepare('SELECT * FROM support_tickets WHERE id = ?').get(String(req.params.id)) as Record<string, unknown> | undefined;
  if (!ticket) {
    res.status(404).json({ error: 'Ticket not found' });
    return;
  }
  const isStaff = ['admin', 'owner', 'moderator'].includes(req.user!.role);
  if (ticket.user_id !== req.user!.id && !isStaff) {
    res.status(403).json({ error: 'Forbidden' });
    return;
  }
  const messages = db.prepare('SELECT * FROM support_messages WHERE ticket_id = ? ORDER BY created_at ASC').all(String(req.params.id));
  res.json({ ticket, messages });
});

router.post('/support/tickets/:id/escalate', requireAuth, (req, res) => {
  db.prepare("UPDATE support_tickets SET status = 'escalated', updated_at = datetime('now') WHERE id = ? AND user_id = ?")
    .run(String(req.params.id), req.user!.id);
  res.json({ status: 'escalated' });
});

router.post('/support/tickets/:id/assign', requireAuth, requireAdmin, (req, res) => {
  const ticketId = String(req.params.id);
  const ticket = db.prepare('SELECT id FROM support_tickets WHERE id = ?').get(ticketId);
  if (!ticket) { res.status(404).json({ error: 'Support ticket not found.' }); return; }
  db.prepare("UPDATE support_tickets SET assigned_admin_id = ?, status = 'in_progress', updated_at = datetime('now') WHERE id = ?")
    .run(req.user!.id, ticketId);
  db.prepare('INSERT INTO audit_logs (id, actor_id, action, target_type, target_id, details_json) VALUES (?, ?, ?, ?, ?, ?)')
    .run(uuidv4(), req.user!.id, 'assign_support_ticket', 'support_ticket', ticketId, JSON.stringify({ assignedAdminId: req.user!.id }));
  res.json({ ok: true, assigned_admin_id: req.user!.id, status: 'in_progress' });
});

router.post('/support/tickets/:id/reply', requireAuth, (req, res) => {
  const { content } = req.body;
  const isStaff = ['admin', 'owner', 'moderator'].includes(req.user!.role);
  const ticket = db.prepare('SELECT user_id FROM support_tickets WHERE id = ?').get(String(req.params.id)) as { user_id: string } | undefined;
  if (!ticket || (ticket.user_id !== req.user!.id && !isStaff)) {
    res.status(403).json({ error: 'Forbidden' });
    return;
  }
  const senderType = isStaff && ticket.user_id !== req.user!.id ? 'admin' : 'user';
  db.prepare('INSERT INTO support_messages (id, ticket_id, sender_type, sender_id, content) VALUES (?, ?, ?, ?, ?)')
    .run(uuidv4(), String(req.params.id), senderType, req.user!.id, content);
  if (senderType === 'admin') {
    db.prepare("UPDATE support_tickets SET status = 'in_progress', assigned_admin_id = ?, updated_at = datetime('now') WHERE id = ?")
      .run(req.user!.id, String(req.params.id));
  }
  res.json({ ok: true });
});

// --- PLATFORM ANNOUNCEMENTS ---
router.get('/announcements', requireAuth, (req, res) => {
  const announcements = db.prepare(`
    SELECT a.*, u.username AS author_username
    FROM announcements a LEFT JOIN users u ON u.id = a.created_by
    WHERE a.is_published = 1 AND (
      a.audience = 'all' OR
      (a.audience = 'users' AND ? = 'user') OR
      (a.audience = 'staff' AND ? IN ('admin','owner','moderator'))
    )
    ORDER BY a.created_at DESC LIMIT 20
  `).all(req.user!.role, req.user!.role);
  res.json({ announcements });
});

router.get('/admin/announcements', requireAuth, requireOwner, (_req, res) => {
  const announcements = db.prepare('SELECT * FROM announcements ORDER BY created_at DESC LIMIT 100').all();
  res.json({ announcements });
});

router.post('/admin/announcements', requireAuth, requireOwner, (req, res) => {
  const title = String(req.body?.title || '').trim().slice(0, 120);
  const body = String(req.body?.body || '').trim().slice(0, 5000);
  const audience = String(req.body?.audience || 'all');
  const isPublished = req.body?.isPublished !== false;
  if (!title || !body || !['all','users','staff'].includes(audience)) {
    res.status(400).json({ error: 'Enter a title, message, and valid audience.' }); return;
  }
  const id = uuidv4();
  db.prepare('INSERT INTO announcements (id,title,body,audience,is_published,created_by) VALUES (?,?,?,?,?,?)')
    .run(id, title, body, audience, isPublished ? 1 : 0, req.user!.id);
  db.prepare('INSERT INTO audit_logs (id,actor_id,action,target_type,target_id,details_json) VALUES (?,?,?,?,?,?)')
    .run(uuidv4(), req.user!.id, 'create_announcement', 'announcement', id, JSON.stringify({ title, audience, isPublished }));
  res.status(201).json({ id });
});

router.put('/admin/announcements/:id', requireAuth, requireOwner, (req, res) => {
  const id = String(req.params.id);
  const title = String(req.body?.title || '').trim().slice(0, 120);
  const body = String(req.body?.body || '').trim().slice(0, 5000);
  const audience = String(req.body?.audience || 'all');
  const isPublished = req.body?.isPublished !== false;
  if (!title || !body || !['all','users','staff'].includes(audience)) {
    res.status(400).json({ error: 'Enter a title, message, and valid audience.' }); return;
  }
  const result = db.prepare("UPDATE announcements SET title=?, body=?, audience=?, is_published=?, updated_at=datetime('now') WHERE id=?")
    .run(title, body, audience, isPublished ? 1 : 0, id);
  if (!result.changes) { res.status(404).json({ error: 'Announcement not found.' }); return; }
  db.prepare('INSERT INTO audit_logs (id,actor_id,action,target_type,target_id,details_json) VALUES (?,?,?,?,?,?)')
    .run(uuidv4(), req.user!.id, 'update_announcement', 'announcement', id, JSON.stringify({ title, audience, isPublished }));
  res.json({ ok: true });
});

router.delete('/admin/announcements/:id', requireAuth, requireOwner, (req, res) => {
  const id = String(req.params.id);
  const result = db.prepare('DELETE FROM announcements WHERE id = ?').run(id);
  if (!result.changes) { res.status(404).json({ error: 'Announcement not found.' }); return; }
  db.prepare('INSERT INTO audit_logs (id,actor_id,action,target_type,target_id,details_json) VALUES (?,?,?,?,?,?)')
    .run(uuidv4(), req.user!.id, 'delete_announcement', 'announcement', id, '{}');
  res.json({ ok: true });
});

// --- ADMIN PANEL (Strict Server-Side Authorization) ---
router.get('/admin/overview', requireAuth, requireAdmin, (_req, res) => {
  const stats = {
    users: (db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number }).c,
    posts: (db.prepare('SELECT COUNT(*) as c FROM posts WHERE is_draft = 0').get() as { c: number }).c,
    communities: (db.prepare('SELECT COUNT(*) as c FROM communities').get() as { c: number }).c,
    businesses: (db.prepare('SELECT COUNT(*) as c FROM businesses').get() as { c: number }).c,
    listings: (db.prepare('SELECT COUNT(*) as c FROM marketplace_listings').get() as { c: number }).c,
    videos: (db.prepare("SELECT COUNT(*) as c FROM posts WHERE is_draft = 0 AND post_type = 'video'").get() as { c: number }).c,
    shorts: (db.prepare("SELECT COUNT(*) as c FROM posts WHERE is_draft = 0 AND post_type = 'short'").get() as { c: number }).c,
    stories: (db.prepare("SELECT COUNT(*) as c FROM stories WHERE expires_at > datetime('now') OR is_highlight = 1").get() as { c: number }).c,
    active_users: (db.prepare("SELECT COUNT(DISTINCT user_id) as c FROM login_history WHERE status = 'success' AND created_at >= datetime('now', '-30 days')").get() as { c: number }).c,
    new_users_7d: (db.prepare("SELECT COUNT(*) as c FROM users WHERE created_at >= datetime('now', '-7 days')").get() as { c: number }).c,
    pending_reports: (db.prepare("SELECT COUNT(*) as c FROM reports WHERE status = 'pending'").get() as { c: number }).c,
    escalated_tickets: (db.prepare("SELECT COUNT(*) as c FROM support_tickets WHERE status = 'escalated'").get() as { c: number }).c,
  };
  const reports = db.prepare(`
    SELECT r.*, u.username as reporter_username
    FROM reports r JOIN users u ON u.id = r.reporter_id
    ORDER BY r.created_at DESC LIMIT 30
  `).all();
  const users = db.prepare(`
    SELECT u.id, u.username, u.email, u.display_name, u.country_code, u.role, u.verification_type, u.owner_badge, u.status, u.created_at,
      (SELECT COUNT(*) FROM follows f WHERE f.following_id = u.id) AS followers_count,
      u.is_test_account, u.verification_target_count
    FROM users u ORDER BY CASE WHEN u.id = ? THEN 0 ELSE 1 END, u.created_at DESC LIMIT 100
  `).all(_req.user!.id);
  const flags = db.prepare('SELECT * FROM feature_flags').all();
  const auditLogs = db.prepare(`
    SELECT a.*, u.username as actor_username
    FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_id
    ORDER BY a.created_at DESC LIMIT 40
  `).all();

  const owner = db.prepare('SELECT id, username, display_name, owner_badge, verification_type FROM users WHERE id = ?').get(_req.user!.id);
  res.json({ stats, reports, users, flags, auditLogs, owner });
});

// --- OWNER BADGE + VIRTUAL TEST FOLLOWERS ---
router.post('/admin/owner-badge', requireAuth, (req, res) => {
  if (req.user!.role !== 'owner') {
    res.status(403).json({ error: 'Only the platform owner can manage the owner badge.' });
    return;
  }
  const enabled = req.body?.enabled === true;
  db.prepare('UPDATE users SET owner_badge = ?, updated_at = datetime(\'now\') WHERE id = ?').run(enabled ? 1 : 0, req.user!.id);
  db.prepare('INSERT INTO audit_logs (id, actor_id, action, target_type, target_id, details_json) VALUES (?, ?, ?, \'user\', ?, ?)')
    .run(uuidv4(), req.user!.id, enabled ? 'enable_owner_badge' : 'disable_owner_badge', req.user!.id, JSON.stringify({ enabled }));
  res.json({ ok: true, owner_badge: enabled ? 1 : 0 });
});

// Test followers are virtual counters on a selected ordinary account. No fake user rows are created.
router.get('/admin/test-follower-targets', requireAuth, requireOwner, (_req, res) => {
  const targets = db.prepare(`SELECT u.id, u.username, u.display_name, u.country_code,
      u.test_follower_count, u.is_verification_test_profile,
      (SELECT COUNT(*) FROM follows f WHERE f.following_id = u.id) AS real_followers_count,
      u.verification_target_count AS required_followers
    FROM users u
    WHERE u.role <> 'owner' AND u.is_test_account = 0 AND u.status = 'active'
    ORDER BY u.created_at DESC LIMIT 500`).all();
  res.json({ targets });
});

router.post('/admin/test-follower-targets', requireAuth, requireOwner, (req, res) => {
  const existing = db.prepare('SELECT id, username FROM users WHERE is_verification_test_profile = 1 ORDER BY created_at DESC LIMIT 1').get() as { id: string; username: string } | undefined;
  if (existing) { res.json({ ok: true, created: false, id: existing.id, username: existing.username }); return; }
  const id = uuidv4();
  const publicId = generatePublicId((candidate) => Boolean(db.prepare('SELECT 1 FROM users WHERE public_id = ?').get(candidate)));
  const username = `verification_test_${id.replace(/-/g, '').slice(0, 10)}`;
  db.prepare(`INSERT INTO users (id, public_id, username, password_hash, display_name, country_code, role, status, searchable, is_test_account, is_verification_test_profile)
    VALUES (?, ?, ?, ?, 'Verification Test Profile', 'NG', 'user', 'active', 0, 0, 1)`)
    .run(id, publicId, username, hashPassword(uuidv4()));
  db.prepare("INSERT INTO audit_logs (id, actor_id, action, target_type, target_id, details_json) VALUES (?, ?, 'create_verification_test_profile', 'user', ?, ?)")
    .run(uuidv4(), req.user!.id, id, JSON.stringify({ username }));
  res.status(201).json({ ok: true, created: true, id, username });
});

router.post('/admin/test-followers', requireAuth, requireOwner, (req, res) => {
  const targetUserId = String(req.body?.userId || '');
  const count = Number(req.body?.count);
  if (!targetUserId) { res.status(400).json({ error: 'Choose an account to receive test followers.' }); return; }
  if (!Number.isSafeInteger(count) || count < 1 || count > 1000000000) {
    res.status(400).json({ error: 'Enter a whole number from 1 to 1,000,000,000.' }); return;
  }
  const target = db.prepare("SELECT id, username, test_follower_count FROM users WHERE id = ? AND role <> 'owner' AND is_test_account = 0 AND status = 'active'").get(targetUserId) as { id: string; username: string; test_follower_count: number } | undefined;
  if (!target) { res.status(404).json({ error: 'Choose an existing active non-owner account.' }); return; }
  const nextCount = target.test_follower_count + count;
  if (!Number.isSafeInteger(nextCount)) { res.status(400).json({ error: 'The resulting test follower count is too large.' }); return; }
  db.prepare("UPDATE users SET test_follower_count = ?, updated_at = datetime('now') WHERE id = ?").run(nextCount, targetUserId);
  db.prepare("INSERT INTO audit_logs (id, actor_id, action, target_type, target_id, details_json) VALUES (?, ?, ?, 'user', ?, ?)")
    .run(uuidv4(), req.user!.id, 'add_virtual_test_followers', targetUserId, JSON.stringify({ added: count, totalTestFollowers: nextCount }));
  const real = (db.prepare('SELECT COUNT(*) AS c FROM follows WHERE following_id = ?').get(targetUserId) as { c: number }).c;
  res.status(201).json({ ok: true, username: target.username, added: count, test_followers: nextCount, followers_count: real + nextCount });
});

router.delete('/admin/test-followers/:userId', requireAuth, requireOwner, (req, res) => {
  const targetUserId = String(req.params.userId);
  const target = db.prepare("SELECT id, username, test_follower_count FROM users WHERE id = ? AND role <> 'owner' AND is_test_account = 0").get(targetUserId) as { id: string; username: string; test_follower_count: number } | undefined;
  if (!target) { res.status(404).json({ error: 'Test follower target account not found.' }); return; }
  db.prepare("UPDATE users SET test_follower_count = 0, updated_at = datetime('now') WHERE id = ?").run(targetUserId);
  db.prepare("INSERT INTO audit_logs (id, actor_id, action, target_type, target_id, details_json) VALUES (?, ?, ?, 'user', ?, ?)")
    .run(uuidv4(), req.user!.id, 'clear_virtual_test_followers', targetUserId, JSON.stringify({ removed: target.test_follower_count }));
  res.json({ ok: true, username: target.username, removed: target.test_follower_count, test_followers: 0 });
});

router.post('/admin/users/:id/role', requireAuth, requireOwner, (req, res) => {
  const targetId = String(req.params.id);
  const role = String(req.body?.role || '');
  if (!['user', 'moderator', 'admin'].includes(role)) {
    res.status(400).json({ error: 'Choose user, moderator, or admin. Owner access cannot be delegated.' });
    return;
  }
  const target = db.prepare('SELECT id, role, owner_badge FROM users WHERE id = ?').get(targetId) as { id: string; role: string; owner_badge: number } | undefined;
  if (!target || target.role === 'owner' || target.owner_badge === 1 || targetId === req.user!.id) {
    res.status(403).json({ error: 'The platform owner account cannot be changed here.' });
    return;
  }
  db.prepare("UPDATE users SET role = ?, updated_at = datetime('now') WHERE id = ?").run(role, targetId);
  db.prepare('INSERT INTO audit_logs (id, actor_id, action, target_type, target_id, details_json) VALUES (?, ?, ?, \'user\', ?, ?)')
    .run(uuidv4(), req.user!.id, 'change_user_role', targetId, JSON.stringify({ previousRole: target.role, role }));
  res.json({ ok: true, role });
});

router.post('/admin/users/:id/status', requireAuth, requireStrictAdmin, (req, res) => {
  const { status } = req.body; // 'active' | 'suspended' | 'restricted' | 'banned'
  const target = db.prepare('SELECT owner_badge FROM users WHERE id = ?').get(String(req.params.id)) as { owner_badge: number } | undefined;
  if (target?.owner_badge === 1) {
    res.status(403).json({ error: 'Cannot alter platform owner account status.' });
    return;
  }
  db.prepare('UPDATE users SET status = ? WHERE id = ?').run(status, String(req.params.id));
  db.prepare('INSERT INTO audit_logs (id, actor_id, action, target_type, target_id, details_json) VALUES (?, ?, ?, \'user\', ?, ?)')
    .run(uuidv4(), req.user!.id, `set_status_${status}`, String(req.params.id), JSON.stringify({ status }));
  res.json({ ok: true });
});

router.post('/admin/users/:id/verify', requireAuth, requireOwner, (req, res) => {
  const { verificationType } = req.body;
  const targetUserId = String(req.params.id);
  const allowed = ['none', 'individual', 'creator', 'business', 'organization', 'public_figure'];
  if (!allowed.includes(verificationType)) { res.status(400).json({ error: 'Invalid verification type' }); return; }
  const target = db.prepare('SELECT id, owner_badge, verification_target_count FROM users WHERE id = ?').get(targetUserId) as { id: string; owner_badge: number; verification_target_count: number } | undefined;
  if (!target) { res.status(404).json({ error: 'User not found.' }); return; }
  if (target.owner_badge) { res.status(403).json({ error: 'The platform owner badge and account are protected.' }); return; }
  const realFollowers = (db.prepare('SELECT COUNT(*) AS c FROM follows WHERE following_id = ?').get(targetUserId) as { c: number }).c;
  const testFollowers = (db.prepare('SELECT test_follower_count AS c FROM users WHERE id = ?').get(targetUserId) as { c: number }).c;
  const followers = realFollowers + testFollowers;
  if (verificationType !== 'none' && followers < target.verification_target_count) {
    res.status(409).json({ error: 'This account has not reached its randomly assigned follower threshold yet.' }); return;
  }
  db.prepare("UPDATE users SET verification_type = ?, updated_at = datetime('now') WHERE id = ?").run(verificationType, targetUserId);
  db.prepare("INSERT INTO audit_logs (id, actor_id, action, target_type, target_id, details_json) VALUES (?, ?, ?, 'user', ?, ?)")
    .run(uuidv4(), req.user!.id, verificationType === 'none' ? 'revoke_verification' : 'set_verification', targetUserId, JSON.stringify({ verificationType, followers, requiredFollowers: target.verification_target_count }));
  db.prepare('INSERT INTO notifications (id,user_id,actor_id,category,title,body,link_url) VALUES (?,?,?,?,?,?,?)')
    .run(uuidv4(), targetUserId, req.user!.id, 'system', verificationType === 'none' ? 'Verification removed' : 'Your account is verified', verificationType === 'none' ? 'Your verification badge has been removed by the platform owner.' : `Your account has been approved for ${verificationType.replace('_', ' ')} verification.`, '/verification');
  res.json({ ok: true, verification_type: verificationType, followers, required_followers: target.verification_target_count });
});

// Owner-only queue: accounts enter when they reach their own stable 1M–10M target.
router.get('/admin/verification-eligible', requireAuth, requireOwner, (_req, res) => {
  const eligible = db.prepare(`SELECT u.id, u.username, u.display_name, u.email, u.country_code, u.avatar_url,
      u.verification_type, u.verification_target_count AS required_followers,
      (COUNT(f.follower_id) + u.test_follower_count) AS followers_count,
      MAX(u.created_at) AS created_at
    FROM users u LEFT JOIN follows f ON f.following_id = u.id
    WHERE u.role <> 'owner' AND u.is_test_account = 0 AND COALESCE(u.verification_type, 'none') = 'none'
    GROUP BY u.id
    HAVING (COUNT(f.follower_id) + u.test_follower_count) >= u.verification_target_count
    ORDER BY followers_count DESC LIMIT 300`).all();
  res.json({ eligible });
});

router.post('/admin/verification-eligible/:id/approve', requireAuth, requireOwner, (req, res) => {
  const verificationType = String(req.body?.verificationType || 'creator');
  const allowed = ['individual', 'creator', 'business', 'organization', 'public_figure'];
  if (!allowed.includes(verificationType)) { res.status(400).json({ error: 'Choose a valid verification badge type.' }); return; }
  const targetUserId = String(req.params.id);
  const target = db.prepare('SELECT id, owner_badge, verification_target_count FROM users WHERE id = ? AND is_test_account = 0').get(targetUserId) as { id: string; owner_badge: number; verification_target_count: number } | undefined;
  if (!target || target.owner_badge) { res.status(404).json({ error: 'Eligible account not found.' }); return; }
  const realFollowers = (db.prepare('SELECT COUNT(*) AS c FROM follows WHERE following_id = ?').get(targetUserId) as { c: number }).c;
  const testFollowers = (db.prepare('SELECT test_follower_count AS c FROM users WHERE id = ?').get(targetUserId) as { c: number }).c;
  const followers = realFollowers + testFollowers;
  if (followers < target.verification_target_count) { res.status(409).json({ error: 'This account no longer meets its follower threshold.' }); return; }
  try {
    db.exec('BEGIN IMMEDIATE');
    db.prepare("UPDATE users SET verification_type = ?, updated_at = datetime('now') WHERE id = ?").run(verificationType, targetUserId);
    db.prepare('INSERT INTO notifications (id,user_id,actor_id,category,title,body,link_url) VALUES (?,?,?,?,?,?,?)')
      .run(uuidv4(), targetUserId, req.user!.id, 'system', 'Your account is verified', `Your account has been approved for ${verificationType.replace('_', ' ')} verification by the AfriConnect owner.`, '/');
    db.prepare('INSERT INTO audit_logs (id,actor_id,action,target_type,target_id,details_json) VALUES (?, ?, ?, ?, ?, ?)')
      .run(uuidv4(), req.user!.id, 'owner_approved_threshold_verification', 'user', targetUserId, JSON.stringify({ verificationType, followers, requiredFollowers: target.verification_target_count }));
    db.exec('COMMIT');
  } catch (error) {
    try { db.exec('ROLLBACK'); } catch { /* transaction already closed */ }
    res.status(500).json({ error: 'Could not complete verification approval. No changes were saved.' });
    return;
  }
  res.json({ ok: true, verification_type: verificationType, followers, required_followers: target.verification_target_count });
});

router.post('/admin/reports/:id/resolve', requireAuth, requireAdmin, (req, res) => {
  const { status = 'resolved', resolutionNote = '' } = req.body;
  db.prepare('UPDATE reports SET status = ?, reviewed_by = ?, resolution_note = ? WHERE id = ?')
    .run(status, req.user!.id, resolutionNote, String(req.params.id));
  db.prepare('INSERT INTO audit_logs (id, actor_id, action, target_type, target_id, details_json) VALUES (?, ?, ?, \'report\', ?, ?)')
    .run(uuidv4(), req.user!.id, `report_${status}`, String(req.params.id), JSON.stringify({ resolutionNote }));
  res.json({ ok: true });
});

router.post('/admin/flags/:key', requireAuth, requireStrictAdmin, (req, res) => {
  const { enabled } = req.body;
  db.prepare("UPDATE feature_flags SET enabled = ?, updated_at = datetime('now') WHERE key = ?")
    .run(enabled ? 1 : 0, String(req.params.key));
  res.json({ ok: true });
});

export default router;