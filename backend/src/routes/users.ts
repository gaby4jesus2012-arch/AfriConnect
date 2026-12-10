import { Router } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { db } from '../db/database.js';
import { optionalAuth, requireAuth } from '../middleware/auth.js';
import { createNotification } from '../utils/notifications.js';

const router = Router();

router.get('/suggested', optionalAuth, (req, res) => {
  const currentId = req.user?.id || '';
  const users = db.prepare(`
    SELECT id, username, display_name, bio, avatar_url, country_code, city,
           verification_type, owner_badge, is_premium,
           ((SELECT COUNT(*) FROM follows WHERE following_id = users.id) + users.test_follower_count) as followers_count
    FROM users
    WHERE id != ? AND status = 'active' AND searchable = 1
    ORDER BY owner_badge DESC, followers_count DESC
    LIMIT 12
  `).all(currentId) as Array<Record<string, unknown>>;

  const followingSet = new Set<string>();
  if (currentId) {
    const rows = db.prepare('SELECT following_id FROM follows WHERE follower_id = ?').all(currentId) as Array<{ following_id: string }>;
    rows.forEach((r) => followingSet.add(r.following_id));
  }

  res.json({
    users: users.map((u) => ({
      ...u,
      is_following: followingSet.has(u.id as string),
    })),
  });
});

router.get('/by-id/:publicId', requireAuth, (req, res) => {
  const publicId = String(req.params.publicId).trim().toUpperCase();
  if (!/^[A-HJ-NP-Z2-9]{8}$/.test(publicId)) {
    res.status(400).json({ error: 'Enter a valid 8-character AfriConnect ID.' });
    return;
  }

  const user = db.prepare(`
    SELECT id, public_id, username, display_name, avatar_url, country_code, verification_type, owner_badge
    FROM users
    WHERE public_id = ? AND status = 'active' AND searchable = 1 AND id <> ?
  `).get(publicId, req.user!.id) as Record<string, unknown> | undefined;
  if (!user || db.prepare(`
    SELECT 1 FROM user_blocks
    WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)
  `).get(req.user!.id, user.id as string, user.id as string, req.user!.id)) {
    res.status(404).json({ error: 'No account was found for that ID.' });
    return;
  }

  const friend = db.prepare(`
    SELECT 1 FROM friend_requests
    WHERE status = 'accepted'
      AND ((requester_id = ? AND addressee_id = ?) OR (requester_id = ? AND addressee_id = ?))
  `).get(req.user!.id, user.id as string, user.id as string, req.user!.id);
  res.json({ user: { ...user, is_friend: Boolean(friend) } });
});

router.get('/shorts-profile/:username', optionalAuth, (req, res) => {
  const username = String(req.params.username).replace(/^@/, '').toLowerCase();
  const creator = db.prepare(`
    SELECT id, username, display_name, avatar_url, status
    FROM users
    WHERE LOWER(username) = ?
  `).get(username) as {
    id: string;
    username: string;
    display_name: string;
    avatar_url: string;
    status: string;
  } | undefined;

  if (!creator || creator.status !== 'active') {
    res.status(404).json({ error: 'Creator profile not found.' });
    return;
  }
  if (req.user && db.prepare(`
    SELECT 1 FROM user_blocks
    WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)
  `).get(req.user.id, creator.id, creator.id, req.user.id)) {
    res.status(404).json({ error: 'Creator profile not found.' });
    return;
  }

  const followersCount = (db.prepare('SELECT COUNT(*) AS count FROM follows WHERE following_id = ?')
    .get(creator.id) as { count: number }).count;
  const likesReceived = (db.prepare(`
    SELECT COUNT(*) AS count
    FROM post_reactions r
    JOIN posts p ON p.id = r.post_id
    WHERE p.author_id = ? AND p.post_type = 'short' AND p.is_draft = 0
      AND p.audience = 'public' AND r.reaction_type = 'like'
  `).get(creator.id) as { count: number }).count;
  const shortRows = db.prepare(`
    SELECT p.id, p.content, p.media_json, p.created_at,
           (SELECT COUNT(*) FROM post_reactions r WHERE r.post_id = p.id AND r.reaction_type = 'like') AS likes
    FROM posts p
    WHERE p.author_id = ? AND p.post_type = 'short' AND p.is_draft = 0 AND p.audience = 'public'
    ORDER BY p.created_at DESC
    LIMIT 60
  `).all(creator.id) as Array<Record<string, unknown>>;
  const isFollowing = Boolean(req.user && db.prepare(`
    SELECT 1 FROM follows WHERE follower_id = ? AND following_id = ?
  `).get(req.user.id, creator.id));

  res.json({
    profile: {
      username: creator.username,
      display_name: creator.display_name,
      avatar_url: creator.avatar_url,
      followers_count: followersCount,
      likes_received: likesReceived,
      is_following: isFollowing,
    },
    shorts: shortRows.map((short) => ({
      id: short.id,
      content: short.content,
      media: JSON.parse((short.media_json as string) || '[]'),
      created_at: short.created_at,
      likes: short.likes,
    })),
  });
});

router.post('/shorts-profile/:username/follow', requireAuth, (req, res) => {
  const username = String(req.params.username).replace(/^@/, '').toLowerCase();
  const creator = db.prepare("SELECT id FROM users WHERE LOWER(username) = ? AND status = 'active'")
    .get(username) as { id: string } | undefined;
  if (!creator) {
    res.status(404).json({ error: 'Creator profile not found.' });
    return;
  }
  if (creator.id === req.user!.id) {
    res.status(400).json({ error: 'You cannot follow yourself.' });
    return;
  }
  if (db.prepare(`
    SELECT 1 FROM user_blocks
    WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)
  `).get(req.user!.id, creator.id, creator.id, req.user!.id)) {
    res.status(404).json({ error: 'Creator profile not found.' });
    return;
  }

  const existing = db.prepare('SELECT 1 FROM follows WHERE follower_id = ? AND following_id = ?')
    .get(req.user!.id, creator.id);
  if (existing) {
    db.prepare('DELETE FROM follows WHERE follower_id = ? AND following_id = ?')
      .run(req.user!.id, creator.id);
    res.json({ following: false });
    return;
  }
  db.prepare('INSERT INTO follows (follower_id, following_id) VALUES (?, ?)')
    .run(req.user!.id, creator.id);
  createNotification({
    userId: creator.id,
    actorId: req.user!.id,
    category: 'social',
    title: 'New Follower',
    body: `${req.user!.display_name} (@${req.user!.username}) started following you`,
    linkUrl: `/u/${req.user!.username}`,
    preference: 'notify_social',
  });
  res.json({ following: true });
});

router.get('/friends', requireAuth, (req, res) => {
  const friends = db.prepare(`
    SELECT u.id, u.public_id, u.username, u.display_name, u.avatar_url, u.country_code,
           u.verification_type, u.owner_badge
    FROM friend_requests f
    JOIN users u ON u.id = CASE WHEN f.requester_id = ? THEN f.addressee_id ELSE f.requester_id END
    WHERE f.status = 'accepted' AND (f.requester_id = ? OR f.addressee_id = ?)
    ORDER BY u.display_name COLLATE NOCASE
  `).all(req.user!.id, req.user!.id, req.user!.id);
  const incomingRequests = db.prepare(`
    SELECT f.id AS request_id, u.id, u.public_id, u.username, u.display_name, u.avatar_url
    FROM friend_requests f JOIN users u ON u.id = f.requester_id
    WHERE f.addressee_id = ? AND f.status = 'pending'
    ORDER BY f.created_at DESC
  `).all(req.user!.id);
  const outgoingRequests = db.prepare(`
    SELECT f.id AS request_id, u.id, u.public_id, u.username, u.display_name, u.avatar_url
    FROM friend_requests f JOIN users u ON u.id = f.addressee_id
    WHERE f.requester_id = ? AND f.status = 'pending'
    ORDER BY f.created_at DESC
  `).all(req.user!.id);
  res.json({ friends, incomingRequests, outgoingRequests });
});

router.post('/friends/requests', requireAuth, (req, res) => {
  const publicId = String(req.body.publicId || '').trim().toUpperCase();
  if (!/^[A-HJ-NP-Z2-9]{8}$/.test(publicId)) {
    res.status(400).json({ error: 'Enter a valid 8-character AfriConnect ID.' });
    return;
  }
  const target = db.prepare("SELECT id, username, display_name FROM users WHERE public_id = ? AND status = 'active' AND searchable = 1")
    .get(publicId) as { id: string; username: string; display_name: string } | undefined;
  if (!target || target.id === req.user!.id || db.prepare(`
    SELECT 1 FROM user_blocks
    WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)
  `).get(req.user!.id, target.id, target.id, req.user!.id)) {
    res.status(404).json({ error: 'No available account was found for that ID.' });
    return;
  }

  const existing = db.prepare(`
    SELECT id, requester_id, addressee_id, status FROM friend_requests
    WHERE (requester_id = ? AND addressee_id = ?) OR (requester_id = ? AND addressee_id = ?)
  `).get(req.user!.id, target.id, target.id, req.user!.id) as {
    id: string; requester_id: string; addressee_id: string; status: string;
  } | undefined;
  if (existing?.status === 'accepted') {
    res.json({ status: 'accepted', friend: target });
    return;
  }
  if (existing?.requester_id === req.user!.id) {
    res.json({ status: 'pending', friend: target });
    return;
  }
  if (existing) {
    db.prepare("UPDATE friend_requests SET status = 'accepted', updated_at = datetime('now') WHERE id = ?")
      .run(existing.id);
    createNotification({
      userId: existing.requester_id,
      actorId: req.user!.id,
      category: 'social',
      title: 'Friend request accepted',
      body: `${req.user!.display_name} accepted your friend request.`,
      linkUrl: '/messages',
      preference: 'notify_social',
    });
    res.json({ status: 'accepted', friend: target });
    return;
  }

  db.prepare(`
    INSERT INTO friend_requests (id, requester_id, addressee_id)
    VALUES (?, ?, ?)
  `).run(uuidv4(), req.user!.id, target.id);
  createNotification({
    userId: target.id,
    actorId: req.user!.id,
    category: 'social',
    title: 'New friend request',
    body: `${req.user!.display_name} sent you a friend request.`,
    linkUrl: '/messages',
    preference: 'notify_social',
  });
  res.status(201).json({ status: 'pending', friend: target });
});

router.post('/friends/requests/:requestId/accept', requireAuth, (req, res) => {
  const request = db.prepare(`
    SELECT id, requester_id FROM friend_requests
    WHERE id = ? AND addressee_id = ? AND status = 'pending'
  `).get(String(req.params.requestId), req.user!.id) as { id: string; requester_id: string } | undefined;
  if (!request) {
    res.status(404).json({ error: 'Friend request not found.' });
    return;
  }
  db.prepare("UPDATE friend_requests SET status = 'accepted', updated_at = datetime('now') WHERE id = ?")
    .run(request.id);
  createNotification({
    userId: request.requester_id,
    actorId: req.user!.id,
    category: 'social',
    title: 'Friend request accepted',
    body: `${req.user!.display_name} accepted your friend request.`,
    linkUrl: '/messages',
    preference: 'notify_social',
  });
  res.json({ accepted: true });
});

router.delete('/friends/requests/:requestId', requireAuth, (req, res) => {
  const result = db.prepare(`
    DELETE FROM friend_requests
    WHERE id = ? AND status = 'pending' AND (requester_id = ? OR addressee_id = ?)
  `).run(String(req.params.requestId), req.user!.id, req.user!.id);
  if (result.changes === 0) {
    res.status(404).json({ error: 'Friend request not found.' });
    return;
  }
  res.json({ removed: true });
});

router.delete('/friends/:friendId', requireAuth, (req, res) => {
  const result = db.prepare(`
    DELETE FROM friend_requests
    WHERE status = 'accepted'
      AND ((requester_id = ? AND addressee_id = ?) OR (requester_id = ? AND addressee_id = ?))
  `).run(req.user!.id, String(req.params.friendId), String(req.params.friendId), req.user!.id);
  if (result.changes === 0) {
    res.status(404).json({ error: 'Friend not found.' });
    return;
  }
  res.json({ removed: true });
});

router.get('/profile/:username', optionalAuth, (req, res) => {
  const username = String(req.params.username).replace(/^@/, '').toLowerCase();
  const user = db.prepare(`
    SELECT id, public_id, username, display_name, bio, avatar_url, cover_url, country_code, city,
           website, languages_json, interests_json, role, verification_type, owner_badge,
           is_premium, profile_visibility, created_at
    FROM users WHERE LOWER(username) = ? AND status != 'banned'
  `).get(username) as Record<string, unknown> | undefined;

  if (!user) {
    res.status(404).json({ error: 'Profile not found' });
    return;
  }

  const realFollowersCount = (db.prepare('SELECT COUNT(*) as c FROM follows WHERE following_id = ?').get(user.id as string) as { c: number }).c;
  const testFollowersCount = Number((db.prepare('SELECT test_follower_count AS c FROM users WHERE id = ?').get(user.id as string) as { c: number }).c || 0);
  const followersCount = realFollowersCount + testFollowersCount;
  const followingCount = (db.prepare('SELECT COUNT(*) as c FROM follows WHERE follower_id = ?').get(user.id as string) as { c: number }).c;
  const postsCount = (db.prepare('SELECT COUNT(*) as c FROM posts WHERE author_id = ? AND is_draft = 0').get(user.id as string) as { c: number }).c;

  let isFollowing = false;
  let isBlocked = false;
  if (req.user) {
    isFollowing = Boolean(db.prepare('SELECT 1 FROM follows WHERE follower_id = ? AND following_id = ?').get(req.user.id, user.id as string));
    isBlocked = Boolean(db.prepare('SELECT 1 FROM user_blocks WHERE blocker_id = ? AND blocked_id = ?').get(req.user.id, user.id as string));
  }

  res.json({
    profile: {
      ...user,
      languages: JSON.parse((user.languages_json as string) || '["en"]'),
      interests: JSON.parse((user.interests_json as string) || '[]'),
      followers_count: followersCount,
      following_count: followingCount,
      posts_count: postsCount,
      is_following: isFollowing,
      is_blocked: isBlocked,
    },
  });
});

router.put('/profile', requireAuth, (req, res) => {
  const {
    username,
    display_name,
    bio,
    country_code,
    city,
    website,
    avatar_url,
    cover_url,
    languages,
    interests,
  } = req.body;

  if (username !== undefined) {
    const nextUsername = String(username).trim().toLowerCase();
    if (!/^[a-z0-9_]{3,24}$/.test(nextUsername)) {
      res.status(400).json({ error: 'Username must be 3–24 characters and use only letters, numbers, and underscores.' });
      return;
    }
    const existing = db.prepare('SELECT id FROM users WHERE username = ? AND id <> ?').get(nextUsername, req.user!.id) as { id: string } | undefined;
    if (existing) {
      res.status(409).json({ error: 'That username is already in use.' });
      return;
    }
  }

  db.prepare(`
    UPDATE users SET
      username = COALESCE(?, username),
      display_name = COALESCE(?, display_name),
      bio = COALESCE(?, bio),
      country_code = COALESCE(?, country_code),
      city = COALESCE(?, city),
      website = COALESCE(?, website),
      avatar_url = COALESCE(?, avatar_url),
      cover_url = COALESCE(?, cover_url),
      languages_json = COALESCE(?, languages_json),
      interests_json = COALESCE(?, interests_json),
      updated_at = datetime('now')
    WHERE id = ?
  `).run(
    username !== undefined ? String(username).trim().toLowerCase() : null,
    display_name ?? null,
    bio ?? null,
    country_code ?? null,
    city ?? null,
    website ?? null,
    avatar_url ?? null,
    cover_url ?? null,
    languages ? JSON.stringify(languages) : null,
    interests ? JSON.stringify(interests) : null,
    req.user!.id
  );

  const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user!.id) as Record<string, unknown>;
  const { password_hash, two_factor_secret, ...safe } = updated;
  res.json({
    user: {
      ...safe,
      languages: JSON.parse((safe.languages_json as string) || '["en"]'),
      interests: JSON.parse((safe.interests_json as string) || '[]'),
    },
  });
});

router.put('/settings', requireAuth, (req, res) => {
  const allowedFields = [
    'profile_visibility', 'searchable', 'message_permission', 'call_permission',
    'show_online_status', 'show_read_receipts', 'notify_messages', 'notify_calls',
    'notify_followed_posts', 'notify_social', 'notify_live', 'low_data_mode', 'autoplay_media',
    'theme_mode', 'interface_language', 'font_scale',
  ];
  const booleanFields = new Set([
    'searchable', 'show_online_status', 'show_read_receipts',
    'notify_messages', 'notify_calls', 'notify_followed_posts', 'notify_social', 'notify_live',
    'low_data_mode', 'autoplay_media',
  ]);

  const updates: string[] = [];
  const values: (string | number)[] = [];

  for (const key of allowedFields) {
    if (req.body[key] !== undefined) {
      if (key === 'call_permission' && !['everyone', 'followers', 'none'].includes(String(req.body[key]))) {
        res.status(400).json({ error: 'Choose a valid call privacy setting.' });
        return;
      }
      if (booleanFields.has(key) && typeof req.body[key] !== 'boolean') {
        res.status(400).json({ error: 'Choose a valid boolean setting.' });
        return;
      }
      updates.push(`${key} = ?`);
      const val = req.body[key];
      values.push(typeof val === 'boolean' ? (val ? 1 : 0) : val);
    }
  }

  if (updates.length > 0) {
    updates.push("updated_at = datetime('now')");
    values.push(req.user!.id);
    db.prepare(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`).run(...values);
  }

  const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user!.id) as Record<string, unknown>;
  const { password_hash, two_factor_secret, ...safe } = updated;
  res.json({ user: safe });
});

router.post('/:id/follow', requireAuth, (req, res) => {
  const targetId = String(req.params.id);
  if (targetId === req.user!.id) {
    res.status(400).json({ error: 'Cannot follow yourself' });
    return;
  }
  const existing = db.prepare('SELECT 1 FROM follows WHERE follower_id = ? AND following_id = ?').get(req.user!.id, targetId);
  if (existing) {
    db.prepare('DELETE FROM follows WHERE follower_id = ? AND following_id = ?').run(req.user!.id, targetId);
    res.json({ following: false });
  } else {
    db.prepare('INSERT INTO follows (follower_id, following_id) VALUES (?, ?)').run(req.user!.id, targetId);
    createNotification({
      userId: targetId,
      actorId: req.user!.id,
      category: 'social',
      title: 'New Follower',
      body: `${req.user!.display_name} (@${req.user!.username}) started following you`,
      linkUrl: `/u/${req.user!.username}`,
      preference: 'notify_social',
    });
    res.json({ following: true });
  }
});

router.post('/:id/block', requireAuth, (req, res) => {
  const targetId = String(req.params.id);
  const existing = db.prepare('SELECT 1 FROM user_blocks WHERE blocker_id = ? AND blocked_id = ?').get(req.user!.id, targetId);
  if (existing) {
    db.prepare('DELETE FROM user_blocks WHERE blocker_id = ? AND blocked_id = ?').run(req.user!.id, targetId);
    res.json({ blocked: false });
  } else {
    db.prepare('INSERT INTO user_blocks (blocker_id, blocked_id) VALUES (?, ?)').run(req.user!.id, targetId);
    db.prepare('DELETE FROM follows WHERE (follower_id = ? AND following_id = ?) OR (follower_id = ? AND following_id = ?)')
      .run(req.user!.id, targetId, targetId, req.user!.id);
    res.json({ blocked: true });
  }
});

router.post('/:id/mute', requireAuth, (req, res) => {
  const targetId = String(req.params.id);
  const existing = db.prepare('SELECT 1 FROM user_mutes WHERE muter_id = ? AND muted_id = ?').get(req.user!.id, targetId);
  if (existing) {
    db.prepare('DELETE FROM user_mutes WHERE muter_id = ? AND muted_id = ?').run(req.user!.id, targetId);
    res.json({ muted: false });
  } else {
    db.prepare('INSERT INTO user_mutes (muter_id, muted_id) VALUES (?, ?)').run(req.user!.id, targetId);
    res.json({ muted: true });
  }
});

router.get('/export/my-data', requireAuth, (req, res) => {
  const user = db.prepare('SELECT id, username, email, phone, display_name, bio, country_code, city, languages_json, interests_json, created_at FROM users WHERE id = ?').get(req.user!.id);
  const posts = db.prepare('SELECT * FROM posts WHERE author_id = ?').all(req.user!.id);
  const comments = db.prepare('SELECT * FROM comments WHERE author_id = ?').all(req.user!.id);
  res.json({ exported_at: new Date().toISOString(), user, posts, comments });
});

router.post('/deactivate', requireAuth, (req, res) => {
  db.prepare("UPDATE users SET status = 'deactivated', updated_at = datetime('now') WHERE id = ?").run(req.user!.id);
  db.prepare('UPDATE sessions SET is_active = 0 WHERE user_id = ?').run(req.user!.id);
  res.clearCookie('ac_token');
  res.json({ ok: true });
});

router.delete('/account', requireAuth, (req, res) => {
  db.prepare('DELETE FROM users WHERE id = ?').run(req.user!.id);
  res.clearCookie('ac_token');
  res.json({ ok: true });
});

export default router;
