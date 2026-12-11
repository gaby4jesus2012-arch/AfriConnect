import { Router } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { db } from '../db/database.js';
import { optionalAuth, requireAuth } from '../middleware/auth.js';

const router = Router();
const MAX_STORY_IMAGES = 15;

router.get('/', optionalAuth, (req, res) => {
  const stories = db.prepare(`
    SELECT s.*, u.username as author_username, u.display_name as author_name,
           u.avatar_url as author_avatar, u.country_code as author_country,
           u.verification_type as author_verification, u.owner_badge as author_owner_badge,
           (SELECT COUNT(*) FROM story_views sv WHERE sv.story_id = s.id) as views_count
    FROM stories s
    JOIN users u ON u.id = s.author_id
    WHERE (s.expires_at > datetime('now') OR s.is_highlight = 1)
      AND (s.privacy = 'public' OR s.author_id = ? OR (s.privacy = 'followers' AND EXISTS (
        SELECT 1 FROM follows f WHERE f.follower_id = ? AND f.following_id = s.author_id
      )))
    ORDER BY s.created_at DESC, s.rowid ASC
  `).all(req.user?.id || '', req.user?.id || '');
  res.json({ stories });
});

router.post('/', requireAuth, (req, res) => {
  const { caption = '', bgColor = '#065F46', privacy = 'public' } = req.body;
  const rawItems = Array.isArray(req.body.mediaItems)
    ? req.body.mediaItems
    : [{ mediaUrl: req.body.mediaUrl || '', mediaType: req.body.mediaType || 'text' }];

  if (rawItems.length < 1 || rawItems.length > MAX_STORY_IMAGES) {
    res.status(400).json({ error: 'A story session must contain between 1 and 15 items.' });
    return;
  }
  const items = rawItems.map((item: any) => ({
    mediaUrl: String(item?.mediaUrl || '').trim(),
    mediaType: String(item?.mediaType || (item?.mediaUrl ? 'image' : 'text')),
  }));
  if (items.some((item: {mediaUrl:string;mediaType:string}) => !item.mediaUrl && !String(caption).trim())) {
    res.status(400).json({ error: 'Every story item needs media or a caption.' });
    return;
  }
  if (items.some((item: {mediaUrl:string;mediaType:string}) => item.mediaUrl && !/^https?:\/\//i.test(item.mediaUrl))) {
    res.status(400).json({ error: 'Story media must use a valid HTTP or HTTPS URL.' });
    return;
  }

  const insert = db.prepare(`
    INSERT INTO stories (id, session_id, author_id, media_url, media_type, caption, bg_color, privacy, expires_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now', '+24 hours'))
  `);
  const ids: string[] = [];
  const sessionId = uuidv4();
  try {
    db.exec('BEGIN IMMEDIATE');
    for (const item of items) {
      const id = uuidv4();
      insert.run(id, sessionId, req.user!.id, item.mediaUrl, item.mediaType, String(caption).trim(), bgColor, privacy);
      ids.push(id);
    }
    db.exec('COMMIT');
  } catch {
    try { db.exec('ROLLBACK'); } catch { /* transaction already rolled back */ }
    res.status(500).json({ error: 'Could not publish this story session. No story items were saved.' });
    return;
  }

  const placeholders = ids.map(() => '?').join(',');
  const created = db.prepare(`
    SELECT s.*, u.username as author_username, u.display_name as author_name,
           u.avatar_url as author_avatar, u.country_code as author_country,
           u.verification_type as author_verification, u.owner_badge as author_owner_badge,
           0 as views_count
    FROM stories s JOIN users u ON u.id = s.author_id
    WHERE s.id IN (${placeholders})
    ORDER BY s.created_at ASC, s.rowid ASC
  `).all(...ids);
  res.status(201).json({ stories: created, count: created.length });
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
