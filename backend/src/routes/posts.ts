import { Router } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { v4 as uuidv4 } from 'uuid';
import { db } from '../db/database.js';
import { optionalAuth, requireAuth } from '../middleware/auth.js';
import { createNotification } from '../utils/notifications.js';

const router = Router();

const VALID_REACTIONS = new Set(['like', 'love', 'laugh', 'celebrate', 'interesting', 'support', 'sad', 'angry']);

function hydratePosts(posts: Array<Record<string, unknown>>, currentUserId?: string) {
  return posts.map((p) => {
    const reactionsRaw = db.prepare(`
      SELECT reaction_type, COUNT(*) as cnt FROM post_reactions WHERE post_id = ? GROUP BY reaction_type
    `).all(p.id as string) as Array<{ reaction_type: string; cnt: number }>;

    const reactions: Record<string, number> = {};
    let totalReactions = 0;
    for (const r of reactionsRaw) {
      reactions[r.reaction_type] = r.cnt;
      totalReactions += r.cnt;
    }

    const commentsCount = (db.prepare('SELECT COUNT(*) as c FROM comments WHERE post_id = ?').get(p.id as string) as { c: number }).c;
    const repostsCount = (db.prepare('SELECT COUNT(*) as c FROM posts WHERE reposted_post_id = ?').get(p.id as string) as { c: number }).c;
    const pollOptions = p.post_type === 'poll'
      ? db.prepare('SELECT id, label, votes_count FROM poll_options WHERE post_id = ?').all(p.id as string)
      : [];

    let userReaction: string | null = null;
    let isBookmarked = false;
    let userPollVote: string | null = null;
    let isFollowingAuthor = false;

    if (currentUserId) {
      const ur = db.prepare('SELECT reaction_type FROM post_reactions WHERE post_id = ? AND user_id = ?').get(p.id as string, currentUserId) as { reaction_type: string } | undefined;
      userReaction = ur?.reaction_type || null;
      isBookmarked = Boolean(db.prepare('SELECT 1 FROM bookmarks WHERE post_id = ? AND user_id = ?').get(p.id as string, currentUserId));
      if (p.post_type === 'poll') {
        const pv = db.prepare('SELECT option_id FROM poll_votes WHERE post_id = ? AND user_id = ?').get(p.id as string, currentUserId) as { option_id: string } | undefined;
        userPollVote = pv?.option_id || null;
      }
      isFollowingAuthor = Boolean(db.prepare('SELECT 1 FROM follows WHERE follower_id = ? AND following_id = ?').get(currentUserId, p.author_id as string));
    }

    let quotedPost = null;
    if (p.quoted_post_id) {
      quotedPost = db.prepare(`
        SELECT posts.id, posts.content, posts.post_type, posts.created_at,
               u.username as author_username, u.display_name as author_name, u.verification_type, u.owner_badge
        FROM posts JOIN users u ON u.id = posts.author_id WHERE posts.id = ?
      `).get(p.quoted_post_id as string) || null;
    }

    return {
      ...p,
      hashtags: JSON.parse((p.hashtags_json as string) || '[]'),
      media: JSON.parse((p.media_json as string) || '[]'),
      reactions,
      total_reactions: totalReactions,
      comments_count: commentsCount,
      reposts_count: repostsCount,
      poll_options: pollOptions,
      user_reaction: userReaction,
      is_bookmarked: isBookmarked,
      user_poll_vote: userPollVote,
      is_following_author: isFollowingAuthor,
      quoted_post: quotedPost,
    };
  });
}

router.get('/', optionalAuth, (req, res) => {
  const tab = String(req.query.tab || 'for_you');
  const country = String(req.query.country || '');
  const communityId = String(req.query.communityId || '');
  const authorId = String(req.query.authorId || '');
  const bookmarkedOnly = req.query.bookmarked === '1';
  const draftsOnly = req.query.drafts === '1';
  const excludeShorts = req.query.excludeShorts === '1';
  const limit = Math.min(Number(req.query.limit) || 25, 60);
  const offset = Number(req.query.offset) || 0;

  const currentUserId = req.user?.id;

  let whereClause = 'WHERE p.is_draft = 0';
  const params: (string | number)[] = [];

  if (draftsOnly) {
    if (!currentUserId) {
      res.status(401).json({ error: 'Auth required for drafts' });
      return;
    }
    whereClause = 'WHERE p.is_draft = 1 AND p.author_id = ?';
    params.push(currentUserId);
  } else {
    if (excludeShorts) {
      whereClause += ` AND p.post_type <> 'short'`;
    }
    if (currentUserId) {
      whereClause += ` AND p.author_id NOT IN (SELECT blocked_id FROM user_blocks WHERE blocker_id = ?)`;
      whereClause += ` AND p.author_id NOT IN (SELECT muted_id FROM user_mutes WHERE muter_id = ?)`;
      params.push(currentUserId, currentUserId);
    }

    if (tab === 'following' && currentUserId) {
      whereClause += ` AND (p.author_id IN (SELECT following_id FROM follows WHERE follower_id = ?) OR p.author_id = ?)`;
      params.push(currentUserId, currentUserId);
    } else if (tab === 'nearby' && country) {
      whereClause += ` AND p.country_code = ?`;
      params.push(country);
    } else if (tab === 'communities') {
      whereClause += ` AND p.community_id IS NOT NULL`;
    } else if (tab === 'videos') {
      whereClause += ` AND (p.post_type = 'video' OR p.post_type = 'short')`;
    } else if (tab === 'shorts') {
      whereClause += ` AND p.post_type = 'short'`;
    }

    if (communityId) {
      whereClause += ` AND p.community_id = ?`;
      params.push(communityId);
    }
    if (authorId) {
      whereClause += ` AND p.author_id = ?`;
      params.push(authorId);
    }
    if (bookmarkedOnly && currentUserId) {
      whereClause += ` AND p.id IN (SELECT post_id FROM bookmarks WHERE user_id = ?)`;
      params.push(currentUserId);
    }
  }

  let orderBy = 'ORDER BY p.created_at DESC';
  if (tab === 'trending') {
    orderBy = 'ORDER BY (SELECT COUNT(*) FROM post_reactions pr WHERE pr.post_id = p.id) + (SELECT COUNT(*) FROM comments c WHERE c.post_id = p.id) DESC, p.created_at DESC';
  }

  const sql = `
    SELECT p.*, u.username as author_username, u.display_name as author_name,
           u.avatar_url as author_avatar, u.country_code as author_country,
           u.verification_type as author_verification, u.owner_badge as author_owner_badge,
           c.name as community_name, c.slug as community_slug
    FROM posts p
    JOIN users u ON u.id = p.author_id
    LEFT JOIN communities c ON c.id = p.community_id
    ${whereClause}
    ${orderBy}
    LIMIT ? OFFSET ?
  `;
  params.push(limit, offset);

  const rows = db.prepare(sql).all(...params) as Array<Record<string, unknown>>;
  res.json({ posts: hydratePosts(rows, currentUserId) });
});

router.post('/', requireAuth, (req, res) => {
  const {
    content = '',
    postType = 'text',
    audience = 'public',
    category = 'General',
    countryCode = req.user!.country_code,
    locationLabel = '',
    languageCode = 'en',
    hashtags = [],
    media = [],
    linkUrl = '',
    linkTitle = '',
    communityId = null,
    pollOptions = [],
    quotedPostId = null,
    repostedPostId = null,
    isDraft = false,
    scheduledFor = null,
    isAiAssisted = false,
  } = req.body;

  if (!String(content).trim() && (!Array.isArray(media) || media.length === 0) && !repostedPostId) {
    res.status(400).json({ error: 'Post content or media is required.' });
    return;
  }

  // Extract hashtags automatically from content as well
  const extractedTags = Array.from(
    new Set([
      ...(Array.isArray(hashtags) ? hashtags : []),
      ...Array.from(String(content).matchAll(/#([a-zA-Z0-9_]+)/g)).map((m) => m[1]),
    ])
  );

  const postId = uuidv4();
  db.prepare(`
    INSERT INTO posts (
      id, author_id, community_id, content, post_type, audience, category,
      country_code, location_label, language_code, hashtags_json, media_json,
      link_url, link_title, quoted_post_id, reposted_post_id, is_draft, scheduled_for, is_ai_assisted
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    postId,
    req.user!.id,
    communityId || null,
    String(content).trim(),
    postType,
    audience,
    category,
    countryCode,
    locationLabel,
    languageCode,
    JSON.stringify(extractedTags),
    JSON.stringify(Array.isArray(media) ? media : []),
    linkUrl,
    linkTitle,
    quotedPostId || null,
    repostedPostId || null,
    isDraft ? 1 : 0,
    scheduledFor || null,
    isAiAssisted ? 1 : 0
  );

  if (postType === 'poll' && Array.isArray(pollOptions)) {
    const insertOpt = db.prepare('INSERT INTO poll_options (id, post_id, label) VALUES (?, ?, ?)');
    for (const opt of pollOptions.slice(0, 6)) {
      if (String(opt).trim()) {
        insertOpt.run(uuidv4(), postId, String(opt).trim());
      }
    }
  }

  if (!isDraft && !scheduledFor && !communityId && ['public', 'followers'].includes(audience)) {
    const followers = db.prepare(`
      SELECT f.follower_id
      FROM follows f
      JOIN users recipient ON recipient.id = f.follower_id
      WHERE f.following_id = ? AND recipient.status = 'active' AND recipient.notify_followed_posts = 1
    `).all(req.user!.id) as Array<{ follower_id: string }>;
    const insertNotification = db.prepare(`
      INSERT INTO notifications (id, user_id, actor_id, category, title, body, link_url)
      VALUES (?, ?, ?, 'social', ?, ?, ?)
    `);
    const body = String(content).trim().slice(0, 160) || 'Shared a new post.';
    for (const follower of followers) {
      insertNotification.run(
        uuidv4(),
        follower.follower_id,
        req.user!.id,
        `New post from @${req.user!.username}`,
        body,
        '/',
      );
    }
  }

  const created = db.prepare(`
    SELECT p.*, u.username as author_username, u.display_name as author_name,
           u.avatar_url as author_avatar, u.country_code as author_country,
           u.verification_type as author_verification, u.owner_badge as author_owner_badge
    FROM posts p JOIN users u ON u.id = p.author_id WHERE p.id = ?
  `).get(postId) as Record<string, unknown>;

  res.status(201).json({ post: hydratePosts([created], req.user!.id)[0] });
});

router.put('/:id', requireAuth, (req, res) => {
  const post = db.prepare('SELECT * FROM posts WHERE id = ?').get(String(req.params.id)) as Record<string, unknown> | undefined;
  if (!post) {
    res.status(404).json({ error: 'Post not found' });
    return;
  }
  if (post.author_id !== req.user!.id && !['admin', 'owner'].includes(req.user!.role)) {
    res.status(403).json({ error: 'Forbidden' });
    return;
  }

  const { content, audience, isDraft, category, locationLabel, hashtags, media } = req.body;
  const extractedTags = Array.from(
    new Set([
      ...(Array.isArray(hashtags) ? hashtags : []),
      ...Array.from(String(content ?? post.content).matchAll(/#([a-zA-Z0-9_]+)/g)).map((m) => m[1]),
    ])
  );
  db.prepare(`
    UPDATE posts SET
      content = COALESCE(?, content),
      audience = COALESCE(?, audience),
      is_draft = COALESCE(?, is_draft),
      category = COALESCE(?, category),
      location_label = COALESCE(?, location_label),
      hashtags_json = COALESCE(?, hashtags_json),
      media_json = COALESCE(?, media_json),
      updated_at = datetime('now')
    WHERE id = ?
  `).run(
    content !== undefined ? String(content).trim() : null,
    audience ?? null,
    isDraft !== undefined ? (isDraft ? 1 : 0) : null,
    category ?? null,
    locationLabel ?? null,
    (hashtags !== undefined || content !== undefined) ? JSON.stringify(extractedTags) : null,
    media !== undefined && Array.isArray(media) ? JSON.stringify(media) : null,
    String(req.params.id)
  );

  res.json({ ok: true });
});

router.delete('/:id', requireAuth, (req, res) => {
  const post = db.prepare('SELECT author_id, post_type, media_json FROM posts WHERE id = ?').get(String(req.params.id)) as { author_id: string; post_type: string; media_json: string } | undefined;
  if (!post) {
    res.status(404).json({ error: 'Post not found' });
    return;
  }
  if (post.author_id !== req.user!.id) {
    res.status(403).json({ error: 'Forbidden' });
    return;
  }

  // Keep a copy of this short's media references before the post is removed.
  // Only clean up local /uploads files, and only when no other post references them.
  let media: Array<{ url?: string }> = [];
  if (post.post_type === 'short') {
    try { media = JSON.parse(post.media_json || '[]') as Array<{ url?: string }>; } catch { media = []; }
  }

  db.prepare('DELETE FROM posts WHERE id = ?').run(String(req.params.id));

  if (post.post_type === 'short') {
    const uploadRoot = path.resolve(process.cwd(), 'uploads');
    for (const item of media) {
      if (!item?.url) continue;
      let pathname = '';
      try { pathname = new URL(item.url, 'http://localhost').pathname; } catch { continue; }
      if (!pathname.startsWith('/uploads/')) continue;
      const filename = path.basename(pathname);
      const filePath = path.resolve(uploadRoot, filename);
      if (!filePath.startsWith(`${uploadRoot}${path.sep}`) || !fs.existsSync(filePath)) continue;

      const stillReferenced = db.prepare("SELECT 1 FROM posts WHERE media_json LIKE ? LIMIT 1").get(`%${filename}%`);
      if (!stillReferenced) {
        try { fs.unlinkSync(filePath); } catch { /* database deletion remains successful if storage cleanup fails */ }
      }
    }
  }
  res.json({ ok: true });
});

router.post('/:id/react', requireAuth, (req, res) => {
  const reactionType = String(req.body.reactionType || 'like');
  if (!VALID_REACTIONS.has(reactionType)) {
    res.status(400).json({ error: 'Invalid reaction type' });
    return;
  }

  const post = db.prepare('SELECT id, author_id FROM posts WHERE id = ?').get(String(req.params.id)) as { id: string; author_id: string } | undefined;
  if (!post) {
    res.status(404).json({ error: 'Post not found' });
    return;
  }

  const existing = db.prepare('SELECT reaction_type FROM post_reactions WHERE post_id = ? AND user_id = ?')
    .get(String(req.params.id), req.user!.id) as { reaction_type: string } | undefined;

  if (existing && existing.reaction_type === reactionType) {
    db.prepare('DELETE FROM post_reactions WHERE post_id = ? AND user_id = ?').run(String(req.params.id), req.user!.id);
    res.json({ reaction: null });
  } else {
    db.prepare(`
      INSERT INTO post_reactions (post_id, user_id, reaction_type) VALUES (?, ?, ?)
      ON CONFLICT(post_id, user_id) DO UPDATE SET reaction_type = excluded.reaction_type
    `).run(String(req.params.id), req.user!.id, reactionType);

    if (post.author_id !== req.user!.id) {
      createNotification({
        userId: post.author_id,
        actorId: req.user!.id,
        category: 'social',
        title: 'New Reaction',
        body: `${req.user!.display_name} reacted (${reactionType}) to your post`,
        linkUrl: '/',
        preference: 'notify_social',
      });
    }
    res.json({ reaction: reactionType });
  }
});

router.post('/:id/vote', requireAuth, (req, res) => {
  const { optionId } = req.body;
  const existing = db.prepare('SELECT option_id FROM poll_votes WHERE post_id = ? AND user_id = ?').get(String(req.params.id), req.user!.id);
  if (existing) {
    res.status(400).json({ error: 'You have already voted in this poll.' });
    return;
  }
  const opt = db.prepare('SELECT id FROM poll_options WHERE id = ? AND post_id = ?').get(optionId, String(req.params.id));
  if (!opt) {
    res.status(404).json({ error: 'Poll option not found' });
    return;
  }
  db.prepare('INSERT INTO poll_votes (post_id, option_id, user_id) VALUES (?, ?, ?)').run(String(req.params.id), optionId, req.user!.id);
  db.prepare('UPDATE poll_options SET votes_count = votes_count + 1 WHERE id = ?').run(optionId);
  const options = db.prepare('SELECT id, label, votes_count FROM poll_options WHERE post_id = ?').all(String(req.params.id));
  res.json({ poll_options: options, user_poll_vote: optionId });
});

router.post('/:id/bookmark', requireAuth, (req, res) => {
  const existing = db.prepare('SELECT 1 FROM bookmarks WHERE user_id = ? AND post_id = ?').get(req.user!.id, String(req.params.id));
  if (existing) {
    db.prepare('DELETE FROM bookmarks WHERE user_id = ? AND post_id = ?').run(req.user!.id, String(req.params.id));
    res.json({ bookmarked: false });
  } else {
    db.prepare('INSERT INTO bookmarks (user_id, post_id) VALUES (?, ?)').run(req.user!.id, String(req.params.id));
    res.json({ bookmarked: true });
  }
});

router.get('/:id/comments', optionalAuth, (req, res) => {
  const rows = db.prepare(`
    SELECT c.*, u.username as author_username, u.display_name as author_name,
           u.avatar_url as author_avatar, u.verification_type as author_verification,
           u.owner_badge as author_owner_badge
    FROM comments c
    JOIN users u ON u.id = c.author_id
    WHERE c.post_id = ?
    ORDER BY c.is_pinned DESC, c.created_at ASC
  `).all(String(req.params.id));
  res.json({ comments: rows });
});

router.post('/:id/comments', requireAuth, (req, res) => {
  const { content, parentCommentId = null } = req.body;
  if (!String(content || '').trim()) {
    res.status(400).json({ error: 'Comment cannot be empty' });
    return;
  }

  const post = db.prepare('SELECT id, author_id FROM posts WHERE id = ?').get(String(req.params.id)) as { id: string; author_id: string } | undefined;
  if (!post) {
    res.status(404).json({ error: 'Post not found' });
    return;
  }

  const commentId = uuidv4();
  db.prepare(`
    INSERT INTO comments (id, post_id, author_id, parent_comment_id, content)
    VALUES (?, ?, ?, ?, ?)
  `).run(commentId, String(req.params.id), req.user!.id, parentCommentId || null, String(content).trim());

  if (post.author_id !== req.user!.id) {
    createNotification({
      userId: post.author_id,
      actorId: req.user!.id,
      category: 'social',
      title: 'New Comment',
      body: `${req.user!.display_name} commented on your post`,
      linkUrl: '/',
      preference: 'notify_social',
    });
  }

  const created = db.prepare(`
    SELECT c.*, u.username as author_username, u.display_name as author_name,
           u.avatar_url as author_avatar, u.verification_type as author_verification,
           u.owner_badge as author_owner_badge
    FROM comments c JOIN users u ON u.id = c.author_id WHERE c.id = ?
  `).get(commentId);

  res.status(201).json({ comment: created });
});

router.post('/comments/:commentId/pin', requireAuth, (req, res) => {
  const comment = db.prepare(`
    SELECT c.id, c.is_pinned, p.author_id as post_author_id
    FROM comments c JOIN posts p ON p.id = c.post_id WHERE c.id = ?
  `).get(String(req.params.commentId)) as { id: string; is_pinned: number; post_author_id: string } | undefined;

  if (!comment) {
    res.status(404).json({ error: 'Comment not found' });
    return;
  }
  if (comment.post_author_id !== req.user!.id) {
    res.status(403).json({ error: 'Only the post owner can pin comments' });
    return;
  }
  const nextVal = comment.is_pinned ? 0 : 1;
  db.prepare('UPDATE comments SET is_pinned = ? WHERE id = ?').run(nextVal, comment.id);
  res.json({ is_pinned: Boolean(nextVal) });
});

router.delete('/comments/:commentId', requireAuth, (req, res) => {
  const comment = db.prepare('SELECT author_id FROM comments WHERE id = ?').get(String(req.params.commentId)) as { author_id: string } | undefined;
  if (!comment) {
    res.status(404).json({ error: 'Comment not found' });
    return;
  }
  if (comment.author_id !== req.user!.id && !['admin', 'owner', 'moderator'].includes(req.user!.role)) {
    res.status(403).json({ error: 'Forbidden' });
    return;
  }
  db.prepare('DELETE FROM comments WHERE id = ?').run(String(req.params.commentId));
  res.json({ ok: true });
});

export default router;
