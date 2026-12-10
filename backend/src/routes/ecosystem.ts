import { Router } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { db } from '../db/database.js';
import { optionalAuth, requireAuth } from '../middleware/auth.js';
import { AFRICAN_COUNTRIES } from '../config/countries.js';
import { hashPassword, signLiveRoomToken, verifyPassword } from '../utils/crypto.js';
import { createNotification } from '../utils/notifications.js';
import { closeLiveRoom, getLiveRoomParticipantIds, removeLiveRoomParticipant } from '../utils/liveRooms.js';

const router = Router();

// --- MARKETPLACE ---
router.get('/marketplace', optionalAuth, (req, res) => {
  const category = String(req.query.category || '');
  const country = String(req.query.country || '');
  const q = String(req.query.q || '').trim();

  let sql = `
    SELECT m.*, u.username as seller_username, u.display_name as seller_name,
           u.verification_type as seller_verification, u.owner_badge as seller_owner_badge,
           b.name as business_name
    FROM marketplace_listings m
    JOIN users u ON u.id = m.seller_id
    LEFT JOIN businesses b ON b.id = m.business_id
    WHERE m.status = 'active'
  `;
  const params: string[] = [];
  if (category) { sql += ' AND m.category = ?'; params.push(category); }
  if (country) { sql += ' AND m.country_code = ?'; params.push(country); }
  if (q) { sql += ' AND (m.title LIKE ? OR m.description LIKE ?)'; params.push(`%${q}%`, `%${q}%`); }
  sql += ' ORDER BY m.created_at DESC';

  const listings = db.prepare(sql).all(...params) as Array<Record<string, unknown>>;
  const savedSet = new Set<string>();
  if (req.user) {
    const s = db.prepare('SELECT listing_id FROM saved_listings WHERE user_id = ?').all(req.user.id) as Array<{ listing_id: string }>;
    s.forEach((x) => savedSet.add(x.listing_id));
  }

  res.json({
    listings: listings.map((l) => ({
      ...l,
      images: JSON.parse((l.images_json as string) || '[]'),
      is_saved: savedSet.has(l.id as string),
    })),
  });
});

router.post('/marketplace', requireAuth, (req, res) => {
  const { title, description, price, category, condition = 'New', countryCode = req.user!.country_code, city = '', deliveryInfo = '', images = [], businessId = null } = req.body;
  const validCountry = AFRICAN_COUNTRIES.find((c) => c.code === countryCode);
  if (!validCountry) {
    res.status(400).json({ error: 'Choose a valid African country for this listing.' });
    return;
  }
  const currency = validCountry.currency;
  if (!title || !description || price === undefined || !Number.isFinite(Number(price)) || Number(price) < 0) {
    res.status(400).json({ error: 'Title, description, and price are required.' });
    return;
  }
  const id = uuidv4();
  db.prepare(`
    INSERT INTO marketplace_listings (id, seller_id, business_id, title, description, price, currency, category, condition, country_code, city, delivery_info, images_json)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, req.user!.id, businessId, title, description, Number(price), currency, category || 'Local products', condition, countryCode, city, deliveryInfo, JSON.stringify(images));
  res.status(201).json({ id });
});

router.post('/marketplace/:id/save', requireAuth, (req, res) => {
  const existing = db.prepare('SELECT 1 FROM saved_listings WHERE user_id = ? AND listing_id = ?').get(req.user!.id, String(req.params.id));
  if (existing) {
    db.prepare('DELETE FROM saved_listings WHERE user_id = ? AND listing_id = ?').run(req.user!.id, String(req.params.id));
    res.json({ saved: false });
  } else {
    db.prepare('INSERT INTO saved_listings (user_id, listing_id) VALUES (?, ?)').run(req.user!.id, String(req.params.id));
    res.json({ saved: true });
  }
});

router.put('/marketplace/:id', requireAuth, (req, res) => {
  const listing = db.prepare('SELECT seller_id, currency FROM marketplace_listings WHERE id = ?')
    .get(String(req.params.id)) as { seller_id: string; currency: string } | undefined;
  if (!listing) {
    res.status(404).json({ error: 'Listing not found.' });
    return;
  }
  if (listing.seller_id !== req.user!.id) {
    res.status(403).json({ error: 'Only the listing owner can edit this listing.' });
    return;
  }
  const { title, description, price, category, condition, countryCode, city, deliveryInfo, images } = req.body;
  if (price !== undefined && (!Number.isFinite(Number(price)) || Number(price) < 0)) {
    res.status(400).json({ error: 'Price must be a non-negative number.' });
    return;
  }
  let currency = listing.currency;
  if (countryCode) {
    const validCountry = AFRICAN_COUNTRIES.find((c) => c.code === countryCode);
    if (!validCountry) {
      res.status(400).json({ error: 'Choose a valid African country for this listing.' });
      return;
    }
    currency = validCountry.currency;
  }
  db.prepare(`
    UPDATE marketplace_listings SET
      title = COALESCE(?, title),
      description = COALESCE(?, description),
      price = COALESCE(?, price),
      category = COALESCE(?, category),
      condition = COALESCE(?, condition),
      country_code = COALESCE(?, country_code),
      city = COALESCE(?, city),
      delivery_info = COALESCE(?, delivery_info),
      images_json = COALESCE(?, images_json),
      currency = ?
    WHERE id = ?
  `).run(
    title ?? null,
    description ?? null,
    price !== undefined ? Number(price) : null,
    category ?? null,
    condition ?? null,
    countryCode ?? null,
    city ?? null,
    deliveryInfo ?? null,
    Array.isArray(images) ? JSON.stringify(images) : null,
    currency,
    String(req.params.id)
  );
  res.json({ ok: true });
});

router.delete('/marketplace/:id', requireAuth, (req, res) => {
  const listing = db.prepare('SELECT seller_id FROM marketplace_listings WHERE id = ?')
    .get(String(req.params.id)) as { seller_id: string } | undefined;
  if (!listing) {
    res.status(404).json({ error: 'Listing not found.' });
    return;
  }
  if (listing.seller_id !== req.user!.id) {
    res.status(403).json({ error: 'Only the listing owner can delete this listing.' });
    return;
  }
  db.prepare('DELETE FROM marketplace_listings WHERE id = ?').run(String(req.params.id));
  res.json({ ok: true });
});

// --- BUSINESSES ---
router.get('/businesses', optionalAuth, (_req, res) => {
  const businesses = db.prepare(`
    SELECT b.*, u.username as owner_username, u.display_name as owner_name
    FROM businesses b JOIN users u ON u.id = b.owner_id
    ORDER BY b.is_verified DESC, b.created_at DESC
  `).all();
  res.json({ businesses });
});

router.post('/businesses', requireAuth, (req, res) => {
  const { name, category, description = '', countryCode = req.user!.country_code, city = '', website = '', contactEmail = '', openingHours = '' } = req.body;
  if (!name || !category) {
    res.status(400).json({ error: 'Business name and category are required.' });
    return;
  }
  const slug = String(name).toLowerCase().replace(/[^a-z0-9]+/g, '-') + '-' + Math.random().toString(36).slice(2, 6);
  const id = uuidv4();
  db.prepare(`
    INSERT INTO businesses (id, owner_id, name, slug, category, description, country_code, city, website, contact_email, opening_hours)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, req.user!.id, name, slug, category, description, countryCode, city, website, contactEmail, openingHours);
  res.status(201).json({ id, slug });
});

// --- JOBS & OPPORTUNITIES ---
router.get('/jobs', optionalAuth, (req, res) => {
  const type = String(req.query.type || '');
  const country = String(req.query.country || '');
  let sql = `
    SELECT j.*, u.username as employer_username, u.display_name as employer_name, u.verification_type as employer_verification
    FROM jobs j JOIN users u ON u.id = j.employer_id
    WHERE j.status = 'open'
  `;
  const params: string[] = [];
  if (type) { sql += ' AND j.opportunity_type = ?'; params.push(type); }
  if (country) { sql += ' AND j.country_code = ?'; params.push(country); }
  sql += ' ORDER BY j.created_at DESC';

  const jobs = db.prepare(sql).all(...params) as Array<Record<string, unknown>>;
  const appliedSet = new Set<string>();
  if (req.user) {
    const apps = db.prepare('SELECT job_id FROM job_applications WHERE applicant_id = ?').all(req.user.id) as Array<{ job_id: string }>;
    apps.forEach((a) => appliedSet.add(a.job_id));
  }
  res.json({ jobs: jobs.map((j) => ({ ...j, has_applied: appliedSet.has(j.id as string) })) });
});

router.post('/jobs', requireAuth, (req, res) => {
  const { title, companyName, opportunityType = 'Full-time', description, requirements = '', salaryRange = '', countryCode = req.user!.country_code, city = '', isRemote = false, deadline = '' } = req.body;
  if (!title || !companyName || !description) {
    res.status(400).json({ error: 'Title, company name, and description are required.' });
    return;
  }
  const id = uuidv4();
  db.prepare(`
    INSERT INTO jobs (id, employer_id, title, company_name, opportunity_type, description, requirements, salary_range, country_code, city, is_remote, deadline)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, req.user!.id, title, companyName, opportunityType, description, requirements, salaryRange, countryCode, city, isRemote ? 1 : 0, deadline);
  res.status(201).json({ id });
});

router.post('/jobs/:id/apply', requireAuth, (req, res) => {
  const { coverNote = '' } = req.body;
  try {
    db.prepare(`
      INSERT INTO job_applications (id, job_id, applicant_id, cover_note)
      VALUES (?, ?, ?, ?)
    `).run(uuidv4(), String(req.params.id), req.user!.id, coverNote);
    res.status(201).json({ applied: true });
  } catch {
    res.status(409).json({ error: 'You have already applied for this opportunity.' });
  }
});

router.put('/jobs/:id', requireAuth, (req, res) => {
  const job = db.prepare('SELECT employer_id FROM jobs WHERE id = ?')
    .get(String(req.params.id)) as { employer_id: string } | undefined;
  if (!job) {
    res.status(404).json({ error: 'Opportunity not found.' });
    return;
  }
  if (job.employer_id !== req.user!.id) {
    res.status(403).json({ error: 'Only the publisher can edit this opportunity.' });
    return;
  }
  const { title, companyName, opportunityType, description, requirements, salaryRange, countryCode, city, isRemote, deadline, status } = req.body;
  db.prepare(`
    UPDATE jobs SET
      title = COALESCE(?, title),
      company_name = COALESCE(?, company_name),
      opportunity_type = COALESCE(?, opportunity_type),
      description = COALESCE(?, description),
      requirements = COALESCE(?, requirements),
      salary_range = COALESCE(?, salary_range),
      country_code = COALESCE(?, country_code),
      city = COALESCE(?, city),
      is_remote = COALESCE(?, is_remote),
      deadline = COALESCE(?, deadline),
      status = COALESCE(?, status)
    WHERE id = ?
  `).run(
    title ?? null,
    companyName ?? null,
    opportunityType ?? null,
    description ?? null,
    requirements ?? null,
    salaryRange ?? null,
    countryCode ?? null,
    city ?? null,
    isRemote !== undefined ? (isRemote ? 1 : 0) : null,
    deadline ?? null,
    status ?? null,
    String(req.params.id)
  );
  res.json({ ok: true });
});

router.delete('/jobs/:id', requireAuth, (req, res) => {
  const job = db.prepare('SELECT employer_id FROM jobs WHERE id = ?')
    .get(String(req.params.id)) as { employer_id: string } | undefined;
  if (!job) {
    res.status(404).json({ error: 'Opportunity not found.' });
    return;
  }
  if (job.employer_id !== req.user!.id) {
    res.status(403).json({ error: 'Only the publisher can delete this opportunity.' });
    return;
  }
  db.prepare('DELETE FROM jobs WHERE id = ?').run(String(req.params.id));
  res.json({ ok: true });
});

// --- EVENTS ---
router.get('/events', optionalAuth, (req, res) => {
  const events = db.prepare(`
    SELECT e.*, u.username as organizer_username, u.display_name as organizer_name,
           (SELECT COUNT(*) FROM event_rsvps er WHERE er.event_id = e.id AND er.status = 'going') as going_count,
           (SELECT COUNT(*) FROM event_rsvps er WHERE er.event_id = e.id AND er.status = 'interested') as interested_count
    FROM events e JOIN users u ON u.id = e.organizer_id
    ORDER BY e.starts_at ASC
  `).all() as Array<Record<string, unknown>>;

  const myRsvp = new Map<string, string>();
  if (req.user) {
    const r = db.prepare('SELECT event_id, status FROM event_rsvps WHERE user_id = ?').all(req.user.id) as Array<{ event_id: string; status: string }>;
    r.forEach((x) => myRsvp.set(x.event_id, x.status));
  }
  res.json({ events: events.map((e) => ({ ...e, my_rsvp: myRsvp.get(e.id as string) || null })) });
});

router.post('/events', requireAuth, (req, res) => {
  const { title, description, category = 'Cultural', countryCode = req.user!.country_code, city = '', isOnline = false, onlineUrl = '', startsAt } = req.body;
  if (!title || !description || !startsAt) {
    res.status(400).json({ error: 'Title, description, and start date/time are required.' });
    return;
  }
  const id = uuidv4();
  db.prepare(`
    INSERT INTO events (id, organizer_id, title, description, category, country_code, city, is_online, online_url, starts_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, req.user!.id, title, description, category, countryCode, city, isOnline ? 1 : 0, onlineUrl, startsAt);
  res.status(201).json({ id });
});

router.post('/events/:id/rsvp', requireAuth, (req, res) => {
  const status = req.body.status === 'going' ? 'going' : 'interested';
  db.prepare(`
    INSERT INTO event_rsvps (event_id, user_id, status) VALUES (?, ?, ?)
    ON CONFLICT(event_id, user_id) DO UPDATE SET status = excluded.status
  `).run(String(req.params.id), req.user!.id, status);
  res.json({ status });
});

// --- LEARNING ---
router.get('/courses', optionalAuth, (req, res) => {
  const courses = db.prepare(`
    SELECT c.*, u.username as creator_username, u.display_name as creator_name,
           (SELECT COUNT(*) FROM course_enrollments ce WHERE ce.course_id = c.id) as enrolled_count
    FROM courses c JOIN users u ON u.id = c.creator_id
    ORDER BY c.created_at DESC
  `).all() as Array<Record<string, unknown>>;

  const enrolledSet = new Set<string>();
  if (req.user) {
    const e = db.prepare('SELECT course_id FROM course_enrollments WHERE user_id = ?').all(req.user.id) as Array<{ course_id: string }>;
    e.forEach((x) => enrolledSet.add(x.course_id));
  }
  res.json({
    courses: courses.map((c) => ({
      ...c,
      lessons: JSON.parse((c.lessons_json as string) || '[]'),
      is_enrolled: enrolledSet.has(c.id as string),
    })),
  });
});

router.post('/courses/:id/enroll', requireAuth, (req, res) => {
  db.prepare('INSERT OR IGNORE INTO course_enrollments (course_id, user_id) VALUES (?, ?)').run(String(req.params.id), req.user!.id);
  res.json({ enrolled: true });
});

// --- NEWS & DISCOVERY ---
const NEWS_SECTIONS = new Set([
  'News', 'Culture', 'Africa', 'Tech', 'Business', 'Sports', 'Community', 'Diaspora', 'Policy',
]);

router.get('/news', optionalAuth, (req, res) => {
  const section = String(req.query.section || '');
  let sql = `
    SELECT n.*, u.username as author_username, u.display_name as author_name,
           u.verification_type as author_verification, u.owner_badge as author_owner_badge
    FROM news_articles n
    LEFT JOIN users u ON u.id = n.author_id
    WHERE 1=1
  `;
  const params: string[] = [];
  if (section && section !== 'All') { sql += ' AND n.section = ?'; params.push(section); }
  sql += ' ORDER BY n.is_breaking DESC, n.published_at DESC';
  const articles = db.prepare(sql).all(...params);
  res.json({ articles });
});

router.post('/news', requireAuth, (req, res) => {
  const {
    title,
    summary = '',
    content,
    section = 'Culture',
    countryCode = '',
    imageUrl = '',
    isBreaking = false,
  } = req.body;

  const cleanTitle = String(title || '').trim();
  const cleanContent = String(content || '').trim();
  const cleanSection = String(section || 'Culture').trim();
  const cleanCountry = String(countryCode || '').trim().toUpperCase();

  if (!cleanTitle || !cleanContent) {
    res.status(400).json({ error: 'Title and content are required.' });
    return;
  }
  if (!NEWS_SECTIONS.has(cleanSection)) {
    res.status(400).json({ error: 'Choose a valid News & Culture section.' });
    return;
  }
  if (cleanCountry && !AFRICAN_COUNTRIES.some((c) => c.code === cleanCountry)) {
    res.status(400).json({ error: 'Choose a valid African country or leave country blank.' });
    return;
  }

  const isStaff = ['admin', 'owner', 'moderator'].includes(req.user!.role);
  const cleanSummary = String(summary || '').trim() || cleanContent.slice(0, 180);
  const integrityLabel = isStaff ? 'Verified Reporting' : 'User-generated';
  const breakingFlag = isStaff && Boolean(isBreaking) ? 1 : 0;
  const id = uuidv4();

  db.prepare(`
    INSERT INTO news_articles (
      id, author_id, title, summary, content, section, country_code,
      source_name, integrity_label, is_breaking, image_url
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    req.user!.id,
    cleanTitle,
    cleanSummary,
    cleanContent,
    cleanSection,
    cleanCountry,
    req.user!.display_name || req.user!.username,
    integrityLabel,
    breakingFlag,
    String(imageUrl || '').trim(),
  );

  const article = db.prepare(`
    SELECT n.*, u.username as author_username, u.display_name as author_name,
           u.verification_type as author_verification, u.owner_badge as author_owner_badge
    FROM news_articles n
    LEFT JOIN users u ON u.id = n.author_id
    WHERE n.id = ?
  `).get(id);
  res.status(201).json({ id, article });
});

router.delete('/news/:id', requireAuth, (req, res) => {
  const articleId = String(req.params.id);
  const article = db.prepare('SELECT id, author_id FROM news_articles WHERE id = ?')
    .get(articleId) as { id: string; author_id: string | null } | undefined;
  if (!article) {
    res.status(404).json({ error: 'Article not found.' });
    return;
  }
  const isStaff = ['admin', 'owner', 'moderator'].includes(req.user!.role);
  if (article.author_id !== req.user!.id && !isStaff) {
    res.status(403).json({ error: 'Only the author or platform staff can delete this article.' });
    return;
  }
  db.prepare('DELETE FROM news_articles WHERE id = ?').run(articleId);
  res.json({ deleted: true });
});

// --- CREATOR STUDIO ANALYTICS ---
router.get('/creator/analytics', requireAuth, (req, res) => {
  const uid = req.user!.id;
  const followers = (db.prepare('SELECT COUNT(*) as c FROM follows WHERE following_id = ?').get(uid) as { c: number }).c;
  const posts = (db.prepare('SELECT COUNT(*) as c FROM posts WHERE author_id = ? AND is_draft = 0').get(uid) as { c: number }).c;
  const drafts = (db.prepare('SELECT COUNT(*) as c FROM posts WHERE author_id = ? AND is_draft = 1').get(uid) as { c: number }).c;
  const reactions = (db.prepare(`
    SELECT COUNT(*) as c FROM post_reactions pr
    JOIN posts p ON p.id = pr.post_id WHERE p.author_id = ?
  `).get(uid) as { c: number }).c;
  const comments = (db.prepare(`
    SELECT COUNT(*) as c FROM comments c
    JOIN posts p ON p.id = c.post_id WHERE p.author_id = ?
  `).get(uid) as { c: number }).c;

  res.json({
    stats: {
      followers,
      posts,
      drafts,
      total_reactions: reactions,
      total_comments: comments,
      monetization_eligible: followers >= 500 && posts >= 10,
      monetization_notice: 'Creator payouts require verified payout provider configuration and eligibility review.',
    },
  });
});

// --- LIVE ROOMS (Password-protected, Invite-only WebRTC up to 8 participants) ---
function isBlockedBetween(userA: string, userB: string): boolean {
  return Boolean(db.prepare(`
    SELECT 1 FROM user_blocks
    WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)
  `).get(userA, userB, userB, userA));
}

function notifyLiveRoomStarted(
  roomId: string,
  host: { id: string; display_name: string; username: string },
  title: string,
  mode: string,
  alreadyNotifiedIds = new Set<string>(),
): void {
  const followers = db.prepare(`
    SELECT f.follower_id
    FROM follows f
    JOIN users u ON u.id = f.follower_id
    WHERE f.following_id = ? AND u.status = 'active' AND u.notify_live = 1
  `).all(host.id) as Array<{ follower_id: string }>;

  for (const follower of followers) {
    if (follower.follower_id === host.id || alreadyNotifiedIds.has(follower.follower_id)) continue;
    createNotification({
      userId: follower.follower_id,
      actorId: host.id,
      category: 'live',
      title: `${host.display_name || host.username} is live now`,
      body: `Started a ${mode === 'audio' ? 'voice' : 'video'} live room: ${title}`,
      linkUrl: `/discover?tab=live&room=${roomId}`,
      preference: 'notify_live',
    });
  }
}

router.get('/live/invite-candidates', requireAuth, (req, res) => {
  const q = String(req.query.q || '').trim();
  const userId = req.user!.id;

  const followers = db.prepare(`
    SELECT u.id, u.public_id, u.username, u.display_name, u.avatar_url,
           u.verification_type, u.owner_badge, 1 as follows_you
    FROM follows f
    JOIN users u ON u.id = f.follower_id
    WHERE f.following_id = ? AND u.status = 'active'
      AND u.id NOT IN (SELECT blocked_id FROM user_blocks WHERE blocker_id = ?)
      AND u.id NOT IN (SELECT blocker_id FROM user_blocks WHERE blocked_id = ?)
    ORDER BY u.display_name COLLATE NOCASE
    LIMIT 60
  `).all(userId, userId, userId) as Array<Record<string, unknown>>;

  const friends = db.prepare(`
    SELECT u.id, u.public_id, u.username, u.display_name, u.avatar_url,
           u.verification_type, u.owner_badge,
           EXISTS(SELECT 1 FROM follows f2 WHERE f2.follower_id = u.id AND f2.following_id = ?) as follows_you
    FROM friend_requests fr
    JOIN users u ON u.id = CASE WHEN fr.requester_id = ? THEN fr.addressee_id ELSE fr.requester_id END
    WHERE fr.status = 'accepted' AND (fr.requester_id = ? OR fr.addressee_id = ?) AND u.status = 'active'
      AND u.id NOT IN (SELECT blocked_id FROM user_blocks WHERE blocker_id = ?)
      AND u.id NOT IN (SELECT blocker_id FROM user_blocks WHERE blocked_id = ?)
    ORDER BY u.display_name COLLATE NOCASE
    LIMIT 60
  `).all(userId, userId, userId, userId, userId, userId) as Array<Record<string, unknown>>;

  let matches: Array<Record<string, unknown>> = [];
  if (q) {
    matches = db.prepare(`
      SELECT u.id, u.public_id, u.username, u.display_name, u.avatar_url,
             u.verification_type, u.owner_badge,
             EXISTS(SELECT 1 FROM follows f2 WHERE f2.follower_id = u.id AND f2.following_id = ?) as follows_you
      FROM users u
      WHERE u.id <> ? AND u.status = 'active' AND u.searchable = 1
        AND (LOWER(u.username) LIKE LOWER(?) OR LOWER(u.display_name) LIKE LOWER(?) OR UPPER(u.public_id) = UPPER(?))
        AND u.id NOT IN (SELECT blocked_id FROM user_blocks WHERE blocker_id = ?)
        AND u.id NOT IN (SELECT blocker_id FROM user_blocks WHERE blocked_id = ?)
      ORDER BY u.display_name COLLATE NOCASE
      LIMIT 20
    `).all(userId, userId, `%${q}%`, `%${q}%`, q, userId, userId) as Array<Record<string, unknown>>;
  }

  const byId = new Map<string, Record<string, unknown>>();
  for (const row of [...followers, ...friends, ...matches]) {
    byId.set(String(row.id), row);
  }
  res.json({ candidates: Array.from(byId.values()) });
});

router.get('/live', optionalAuth, (req, res) => {
  const userId = req.user?.id;
  const rows = db.prepare(`
    SELECT l.id, l.streamer_id, l.title, l.category, l.mode, l.requires_password,
           l.status, l.viewer_count, l.created_at, l.ended_at,
           u.username as streamer_username, u.display_name as streamer_name,
           u.verification_type as streamer_verification, u.owner_badge as streamer_owner_badge
    FROM live_streams l
    JOIN users u ON u.id = l.streamer_id
    WHERE l.status IN ('ready', 'live')
    ORDER BY CASE WHEN l.status = 'live' THEN 0 ELSE 1 END, l.created_at DESC
  `).all() as Array<Record<string, unknown>>;

  const followingSet = new Set<string>();
  const invitedSet = new Set<string>();
  if (userId) {
    const follows = db.prepare('SELECT following_id FROM follows WHERE follower_id = ?')
      .all(userId) as Array<{ following_id: string }>;
    follows.forEach((f) => followingSet.add(f.following_id));

    const invites = db.prepare('SELECT room_id FROM live_room_invites WHERE user_id = ?')
      .all(userId) as Array<{ room_id: string }>;
    invites.forEach((inv) => invitedSet.add(inv.room_id));
  }

  const streams = rows
    .filter((r) => !userId || !isBlockedBetween(userId, String(r.streamer_id)))
    .map((r) => {
      const roomId = String(r.id);
      const streamerId = String(r.streamer_id);
      const isHost = Boolean(userId && userId === streamerId);
      const isInvited = Boolean(userId && invitedSet.has(roomId));
      const followsHost = Boolean(userId && followingSet.has(streamerId));
      const invitedUsers = isHost
        ? db.prepare(`
            SELECT u.id, u.public_id, u.username, u.display_name, u.avatar_url,
                   EXISTS(SELECT 1 FROM follows f WHERE f.follower_id = u.id AND f.following_id = ?) as follows_host
            FROM live_room_invites i
            JOIN users u ON u.id = i.user_id
            WHERE i.room_id = ?
            ORDER BY i.created_at ASC
          `).all(streamerId, roomId)
        : undefined;

      return {
        ...r,
        requires_password: Boolean(r.requires_password),
        active_participants: getLiveRoomParticipantIds(roomId).length,
        max_participants: 8,
        is_host: isHost,
        is_invited: isInvited,
        follows_host: followsHost,
        can_enter: isHost || (isInvited && followsHost),
        ...(invitedUsers ? { invited_users: invitedUsers } : {}),
      };
    });

  res.json({
    streams,
    infrastructure_status: {
      rtmp_ingest_configured: Boolean(process.env.AFRICONNECT_RTMP_URL),
      webrtc_turn_configured: Boolean(process.env.AFRICONNECT_TURN_URL && process.env.AFRICONNECT_TURN_SHARED_SECRET),
      note: 'Invite-only WebRTC live rooms support up to 8 audio/video participants with gated room chat.',
    },
  });
});

router.post('/live', requireAuth, (req, res) => {
  const {
    title,
    category = 'Community Discussion',
    mode = 'video',
    password = '',
    invitedUserIds = [],
    startNow = true,
  } = req.body;

  const cleanTitle = String(title || '').trim();
  const cleanCategory = String(category || 'Community Discussion').trim();
  const cleanMode = mode === 'audio' ? 'audio' : 'video';
  const cleanPassword = String(password || '').trim();

  if (!cleanTitle) {
    res.status(400).json({ error: 'Room title is required.' });
    return;
  }
  if (cleanPassword && cleanPassword.length < 4) {
    res.status(400).json({ error: 'Room password must be at least 4 characters (or leave blank for invite-only without password).' });
    return;
  }

  const id = uuidv4();
  const passwordHash = cleanPassword ? hashPassword(cleanPassword) : '';
  const requiresPassword = cleanPassword ? 1 : 0;
  const status = startNow ? 'live' : 'ready';
  const startedNotified = startNow ? 1 : 0;

  db.prepare(`
    INSERT INTO live_streams (
      id, streamer_id, title, category, mode, password_hash, requires_password, started_notified, status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, req.user!.id, cleanTitle, cleanCategory, cleanMode, passwordHash, requiresPassword, startedNotified, status);

  const notifiedInvitees = new Set<string>();
  const insertInvite = db.prepare(`
    INSERT OR IGNORE INTO live_room_invites (room_id, user_id, invited_by) VALUES (?, ?, ?)
  `);
  const uniqueIds = Array.isArray(invitedUserIds)
    ? Array.from(new Set(invitedUserIds.map((x) => String(x)).filter((x) => x && x !== req.user!.id)))
    : [];

  for (const targetId of uniqueIds) {
    const targetUser = db.prepare("SELECT id FROM users WHERE id = ? AND status = 'active'").get(targetId) as { id: string } | undefined;
    if (!targetUser || isBlockedBetween(req.user!.id, targetId)) continue;
    insertInvite.run(id, targetId, req.user!.id);
    if (startNow) {
      notifiedInvitees.add(targetId);
      createNotification({
        userId: targetId,
        actorId: req.user!.id,
        category: 'live',
        title: `Live room invitation from ${req.user!.display_name || req.user!.username}`,
        body: `You were invited to join "${cleanTitle}" (${cleanMode === 'audio' ? 'Voice' : 'Video'} Live Room).`,
        linkUrl: `/discover?tab=live&room=${id}`,
        preference: 'notify_live',
      });
    }
  }

  if (startNow) {
    notifyLiveRoomStarted(
      id,
      { id: req.user!.id, display_name: req.user!.display_name, username: req.user!.username },
      cleanTitle,
      cleanMode,
      notifiedInvitees,
    );
  }

  res.status(201).json({ id, status, requires_password: Boolean(requiresPassword), mode: cleanMode });
});

router.post('/live/:id/start', requireAuth, (req, res) => {
  const roomId = String(req.params.id);
  const room = db.prepare(`
    SELECT id, streamer_id, title, mode, status, started_notified
    FROM live_streams WHERE id = ?
  `).get(roomId) as {
    id: string;
    streamer_id: string;
    title: string;
    mode: string;
    status: string;
    started_notified: number;
  } | undefined;

  if (!room) {
    res.status(404).json({ error: 'Live room not found.' });
    return;
  }
  if (room.streamer_id !== req.user!.id) {
    res.status(403).json({ error: 'Only the room host can start this live room.' });
    return;
  }
  if (room.status === 'ended') {
    res.status(400).json({ error: 'This live room has already ended.' });
    return;
  }

  db.prepare("UPDATE live_streams SET status = 'live', started_notified = 1 WHERE id = ?").run(roomId);

  if (!room.started_notified) {
    const invitees = db.prepare('SELECT user_id FROM live_room_invites WHERE room_id = ?')
      .all(roomId) as Array<{ user_id: string }>;
    const notifiedInvitees = new Set<string>();
    for (const inv of invitees) {
      notifiedInvitees.add(inv.user_id);
      createNotification({
        userId: inv.user_id,
        actorId: req.user!.id,
        category: 'live',
        title: `Live room invitation from ${req.user!.display_name || req.user!.username}`,
        body: `The host started "${room.title}". Join the ${room.mode === 'audio' ? 'voice' : 'video'} live room now.`,
        linkUrl: `/discover?tab=live&room=${roomId}`,
        preference: 'notify_live',
      });
    }
    notifyLiveRoomStarted(
      roomId,
      { id: req.user!.id, display_name: req.user!.display_name, username: req.user!.username },
      room.title,
      room.mode,
      notifiedInvitees,
    );
  }

  res.json({ ok: true, status: 'live' });
});

router.post('/live/:id/end', requireAuth, (req, res) => {
  const roomId = String(req.params.id);
  const room = db.prepare('SELECT id, streamer_id, status FROM live_streams WHERE id = ?')
    .get(roomId) as { id: string; streamer_id: string; status: string } | undefined;

  if (!room) {
    res.status(404).json({ error: 'Live room not found.' });
    return;
  }
  const isStaff = ['admin', 'owner', 'moderator'].includes(req.user!.role);
  if (room.streamer_id !== req.user!.id && !isStaff) {
    res.status(403).json({ error: 'Only the room host or staff can end this live room.' });
    return;
  }

  db.prepare("UPDATE live_streams SET status = 'ended', ended_at = datetime('now') WHERE id = ?").run(roomId);
  closeLiveRoom(roomId);
  res.json({ ok: true, status: 'ended' });
});

router.post('/live/:id/invite', requireAuth, (req, res) => {
  const roomId = String(req.params.id);
  const room = db.prepare('SELECT id, streamer_id, title, mode, status FROM live_streams WHERE id = ?')
    .get(roomId) as { id: string; streamer_id: string; title: string; mode: string; status: string } | undefined;

  if (!room) {
    res.status(404).json({ error: 'Live room not found.' });
    return;
  }
  if (room.streamer_id !== req.user!.id) {
    res.status(403).json({ error: 'Only the room host can invite participants.' });
    return;
  }
  if (room.status === 'ended') {
    res.status(400).json({ error: 'Cannot invite people to an ended live room.' });
    return;
  }

  const targetIds = new Set<string>();
  if (Array.isArray(req.body.userIds)) {
    for (const uid of req.body.userIds) {
      if (uid) targetIds.add(String(uid));
    }
  }
  const identifier = String(req.body.identifier || '').trim().replace(/^@/, '');
  if (identifier) {
    const found = db.prepare(`
      SELECT id FROM users
      WHERE status = 'active' AND (LOWER(username) = LOWER(?) OR UPPER(public_id) = UPPER(?))
    `).get(identifier, identifier) as { id: string } | undefined;
    if (!found) {
      res.status(404).json({ error: 'No active user found with that username or AfriConnect ID.' });
      return;
    }
    targetIds.add(found.id);
  }

  const insertInvite = db.prepare(`
    INSERT OR IGNORE INTO live_room_invites (room_id, user_id, invited_by) VALUES (?, ?, ?)
  `);
  let invitedCount = 0;
  for (const targetId of targetIds) {
    if (targetId === req.user!.id || isBlockedBetween(req.user!.id, targetId)) continue;
    const targetUser = db.prepare("SELECT id FROM users WHERE id = ? AND status = 'active'").get(targetId);
    if (!targetUser) continue;
    const info = insertInvite.run(roomId, targetId, req.user!.id);
    if (info.changes > 0) {
      invitedCount += 1;
      createNotification({
        userId: targetId,
        actorId: req.user!.id,
        category: 'live',
        title: `Live room invitation from ${req.user!.display_name || req.user!.username}`,
        body: `You were invited to join "${room.title}" (${room.mode === 'audio' ? 'Voice' : 'Video'} Live Room).`,
        linkUrl: `/discover?tab=live&room=${roomId}`,
        preference: 'notify_live',
      });
    }
  }

  const invitedUsers = db.prepare(`
    SELECT u.id, u.public_id, u.username, u.display_name, u.avatar_url,
           EXISTS(SELECT 1 FROM follows f WHERE f.follower_id = u.id AND f.following_id = ?) as follows_host
    FROM live_room_invites i
    JOIN users u ON u.id = i.user_id
    WHERE i.room_id = ?
    ORDER BY i.created_at ASC
  `).all(req.user!.id, roomId);

  res.json({ invited_count: invitedCount, invited_users: invitedUsers });
});

router.delete('/live/:id/invite/:userId', requireAuth, (req, res) => {
  const roomId = String(req.params.id);
  const targetUserId = String(req.params.userId);
  const room = db.prepare('SELECT id, streamer_id FROM live_streams WHERE id = ?')
    .get(roomId) as { id: string; streamer_id: string } | undefined;

  if (!room) {
    res.status(404).json({ error: 'Live room not found.' });
    return;
  }
  if (room.streamer_id !== req.user!.id) {
    res.status(403).json({ error: 'Only the room host can revoke invites.' });
    return;
  }

  db.prepare('DELETE FROM live_room_invites WHERE room_id = ? AND user_id = ?').run(roomId, targetUserId);
  removeLiveRoomParticipant(roomId, targetUserId, 'Your invite to this live room was removed by the host.');
  res.json({ ok: true });
});

router.post('/live/:id/join', requireAuth, (req, res) => {
  const roomId = String(req.params.id);
  const password = String(req.body?.password || '');
  const room = db.prepare(`
    SELECT id, streamer_id, title, category, mode, password_hash, requires_password, status
    FROM live_streams WHERE id = ?
  `).get(roomId) as {
    id: string;
    streamer_id: string;
    title: string;
    category: string;
    mode: 'audio' | 'video';
    password_hash: string;
    requires_password: number;
    status: string;
  } | undefined;

  if (!room) {
    res.status(404).json({ error: 'Live room not found.' });
    return;
  }
  if (room.status === 'ended') {
    res.status(410).json({ error: 'This live room has ended.' });
    return;
  }
  if (room.status !== 'live') {
    res.status(403).json({ error: 'This live room has not started yet.' });
    return;
  }
  if (isBlockedBetween(req.user!.id, room.streamer_id)) {
    res.status(403).json({ error: 'You cannot join this live room.' });
    return;
  }

  const isHost = room.streamer_id === req.user!.id;
  if (!isHost) {
    const followsHost = db.prepare('SELECT 1 FROM follows WHERE follower_id = ? AND following_id = ?')
      .get(req.user!.id, room.streamer_id);
    if (!followsHost) {
      res.status(403).json({ error: 'You can only participate in live rooms from people you follow.' });
      return;
    }
    const invited = db.prepare('SELECT 1 FROM live_room_invites WHERE room_id = ? AND user_id = ?')
      .get(roomId, req.user!.id);
    if (!invited) {
      res.status(403).json({ error: 'This live room is invite-only. Ask the host to invite you.' });
      return;
    }
    if (room.requires_password && (!password || !verifyPassword(password, room.password_hash))) {
      res.status(403).json({ error: 'Incorrect room password.' });
      return;
    }
  }

  const currentParticipants = getLiveRoomParticipantIds(roomId);
  if (!currentParticipants.includes(req.user!.id) && currentParticipants.length >= 8) {
    res.status(409).json({ error: 'This live room already has 8 active participants.' });
    return;
  }

  const roomToken = signLiveRoomToken(roomId, req.user!.id);
  res.json({
    ok: true,
    roomToken,
    room: {
      id: room.id,
      streamer_id: room.streamer_id,
      title: room.title,
      category: room.category,
      mode: room.mode,
      requires_password: Boolean(room.requires_password),
      status: room.status,
      is_host: isHost,
    },
  });
});

export default router;
