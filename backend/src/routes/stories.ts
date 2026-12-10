import { Router } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { db } from '../db/database.js';
import { optionalAuth, requireAuth } from '../middleware/auth.js';

const router = Router();

router.get('/', optionalAuth, (req, res) => {
  const stories = db.prepare(`
    SELECT s.*, u.username as author_username, u.display_name as author_name,
           u.avatar_url as author_avatar, u.country_code as author_country,
           u.verification_type as author_verification, u.owner_badge as author_owner_badge,
           (SELECT COUNT(*) FROM story_views sv WHERE sv.story_id = s.id) as views_count
    FROM stories s
    JOIN users u ON u.id = s.author_id
    WHERE s.expires_at > datetime('now') OR s.is_highlight = 1
    ORDER BY s.created_at DESC
  `).all();
  res.json({ stories });
});

router.post('/', requireAuth, (req, res) => {
  const { mediaUrl = '', mediaType = 'text', caption = '', bgColor = '#065F46', privacy = 'public' } = req.body;
  if (!String(caption).trim() && !mediaUrl) {
    res.status(400).json({ error: 'Story caption or media is required.' });
    return;
  }
  const id = uuidv4();
  db.prepare(`
    INSERT INTO stories (id, author_id, media_url, media_type, caption, bg_color, privacy, expires_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now', '+24 hours'))
  `).run(id, req.user!.id, mediaUrl, mediaType, String(caption).trim(), bgColor, privacy);

  const created = db.prepare(`
    SELECT s.*, u.username as author_username, u.display_name as author_name,
           u.avatar_url as author_avatar, u.country_code as author_country,
           u.verification_type as author_verification, u.owner_badge as author_owner_badge
    FROM stories s JOIN users u ON u.id = s.author_id WHERE s.id = ?
  `).get(id);
  res.status(201).json({ story: created });
});

router.post('/:id/view', requireAuth, (req, res) => {
  const { reaction = '' } = req.body;
  db.prepare(`
    INSERT INTO story_views (story_id, viewer_id, reaction) VALUES (?, ?, ?)
    ON CONFLICT(story_id, viewer_id) DO UPDATE SET reaction = COALESCE(NULLIF(excluded.reaction, ''), story_views.reaction)
  `).run(String(req.params.id), req.user!.id, reaction);
  res.json({ ok: true });
});

router.post('/:id/highlight', requireAuth, (req, res) => {
  const story = db.prepare('SELECT author_id, is_highlight FROM stories WHERE id = ?').get(String(req.params.id)) as { author_id: string; is_highlight: number } | undefined;
  if (!story || story.author_id !== req.user!.id) {
    res.status(403).json({ error: 'Forbidden' });
    return;
  }
  const next = story.is_highlight ? 0 : 1;
  db.prepare('UPDATE stories SET is_highlight = ?, highlight_title = ? WHERE id = ?').run(next, req.body.title || 'Highlight', String(req.params.id));
  res.json({ is_highlight: Boolean(next) });
});

export default router;
