import { Router } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { db } from '../db/database.js';
import { optionalAuth, requireAuth } from '../middleware/auth.js';

const router = Router();

router.get('/', optionalAuth, (req, res) => {
  const category = String(req.query.category || '');
  const country = String(req.query.country || '');
  let sql = `
    SELECT c.*,
           (SELECT COUNT(*) FROM community_members cm WHERE cm.community_id = c.id AND cm.status = 'approved') as members_count,
           (SELECT COUNT(*) FROM posts p WHERE p.community_id = c.id AND p.is_draft = 0) as posts_count
    FROM communities c
    WHERE 1=1
  `;
  const params: string[] = [];
  if (category) {
    sql += ' AND c.category = ?';
    params.push(category);
  }
  if (country) {
    sql += ' AND c.country_code = ?';
    params.push(country);
  }
  sql += ' ORDER BY members_count DESC, c.created_at DESC';

  const rows = db.prepare(sql).all(...params) as Array<Record<string, unknown>>;
  const myMemberships = new Map<string, string>();
  if (req.user) {
    const mRows = db.prepare('SELECT community_id, role FROM community_members WHERE user_id = ?').all(req.user.id) as Array<{ community_id: string; role: string }>;
    mRows.forEach((m) => myMemberships.set(m.community_id, m.role));
  }

  res.json({
    communities: rows.map((r) => ({
      ...r,
      rules: JSON.parse((r.rules_json as string) || '[]'),
      my_role: myMemberships.get(r.id as string) || null,
    })),
  });
});

router.post('/', requireAuth, (req, res) => {
  const { name, description = '', category = 'General', countryCode = 'GLOBAL', privacy = 'public', rules = [] } = req.body;
  if (!String(name || '').trim()) {
    res.status(400).json({ error: 'Community name is required' });
    return;
  }
  const slug = String(name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') + '-' + Math.random().toString(36).slice(2, 6);
  const id = uuidv4();

  db.prepare(`
    INSERT INTO communities (id, slug, name, description, category, country_code, privacy, rules_json, creator_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, slug, String(name).trim(), description, category, countryCode, privacy, JSON.stringify(rules), req.user!.id);

  db.prepare('INSERT INTO community_members (community_id, user_id, role, status) VALUES (?, ?, \'admin\', \'approved\')').run(id, req.user!.id);

  const created = db.prepare('SELECT * FROM communities WHERE id = ?').get(id);
  res.status(201).json({ community: created });
});

router.post('/:id/join', requireAuth, (req, res) => {
  const comm = db.prepare('SELECT id, privacy FROM communities WHERE id = ?').get(String(req.params.id)) as { id: string; privacy: string } | undefined;
  if (!comm) {
    res.status(404).json({ error: 'Community not found' });
    return;
  }
  const existing = db.prepare('SELECT role, status FROM community_members WHERE community_id = ? AND user_id = ?').get(comm.id, req.user!.id);
  if (existing) {
    db.prepare('DELETE FROM community_members WHERE community_id = ? AND user_id = ?').run(comm.id, req.user!.id);
    res.json({ joined: false });
  } else {
    const status = comm.privacy === 'private' ? 'pending' : 'approved';
    db.prepare('INSERT INTO community_members (community_id, user_id, role, status) VALUES (?, ?, \'member\', ?)').run(comm.id, req.user!.id, status);
    res.json({ joined: true, status });
  }
});

router.get('/:id/members', optionalAuth, (req, res) => {
  const members = db.prepare(`
    SELECT u.id, u.username, u.display_name, u.avatar_url, u.country_code, u.verification_type, u.owner_badge, cm.role, cm.status, cm.joined_at
    FROM community_members cm
    JOIN users u ON u.id = cm.user_id
    WHERE cm.community_id = ?
    ORDER BY CASE cm.role WHEN 'admin' THEN 1 WHEN 'moderator' THEN 2 ELSE 3 END
  `).all(String(req.params.id));
  res.json({ members });
});

export default router;
