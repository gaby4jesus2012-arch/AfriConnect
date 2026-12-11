import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { generatePublicId } from '../utils/publicId.js';

const DATA_DIR = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const DB_PATH = process.env.AFRICONNECT_DB_PATH || path.join(DATA_DIR, 'africonnect.db');

export const db = new DatabaseSync(DB_PATH);

export function initializeDatabase(): void {
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');

  // Idempotent migration: add supabase_id for Google OAuth users
  try { db.exec("ALTER TABLE users ADD COLUMN supabase_id TEXT DEFAULT ''"); } catch { /* already exists */ }
  try { db.exec("ALTER TABLE users ADD COLUMN is_test_account INTEGER NOT NULL DEFAULT 0"); } catch { /* already exists */ }
  try { db.exec("ALTER TABLE users ADD COLUMN verification_target_count INTEGER NOT NULL DEFAULT 0"); } catch { /* already exists */ }
  try { db.exec("ALTER TABLE users ADD COLUMN test_follower_count INTEGER NOT NULL DEFAULT 0"); } catch { /* already exists */ }
  try { db.exec("ALTER TABLE users ADD COLUMN is_verification_test_profile INTEGER NOT NULL DEFAULT 0"); } catch { /* already exists */ }
  try { db.exec("ALTER TABLE users ADD COLUMN two_factor_email TEXT DEFAULT ''"); } catch { /* already exists */ }
  try { db.exec("ALTER TABLE users ADD COLUMN notify_messages INTEGER NOT NULL DEFAULT 1"); } catch { /* already exists */ }
  try { db.exec("ALTER TABLE users ADD COLUMN notify_calls INTEGER NOT NULL DEFAULT 1"); } catch { /* already exists */ }
  try { db.exec("ALTER TABLE users ADD COLUMN notify_followed_posts INTEGER NOT NULL DEFAULT 1"); } catch { /* already exists */ }
  try { db.exec("ALTER TABLE users ADD COLUMN notify_social INTEGER NOT NULL DEFAULT 1"); } catch { /* already exists */ }
  try { db.exec("ALTER TABLE users ADD COLUMN notify_live INTEGER NOT NULL DEFAULT 1"); } catch { /* already exists */ }
  try { db.exec("ALTER TABLE users ADD COLUMN email_verified INTEGER NOT NULL DEFAULT 1"); } catch { /* already exists */ }
  try { db.exec("ALTER TABLE stories ADD COLUMN session_id TEXT DEFAULT ''"); } catch { /* created later or already exists */ }

  db.exec(`
    CREATE TABLE IF NOT EXISTS email_verification_challenges (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      email TEXT NOT NULL,
      code_hash TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      expires_at TEXT NOT NULL,
      consumed_at TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_email_verification_challenges_user
      ON email_verification_challenges(user_id);
  `);

  db.exec(`
    CREATE TABLE IF NOT EXISTS two_factor_challenges (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      email TEXT NOT NULL,
      code_hash TEXT NOT NULL,
      purpose TEXT NOT NULL CHECK (purpose IN ('setup', 'login', 'disable')),
      attempts INTEGER NOT NULL DEFAULT 0,
      expires_at TEXT NOT NULL,
      consumed_at TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_two_factor_challenges_user_purpose
      ON two_factor_challenges(user_id, purpose);
  `);

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      public_id TEXT UNIQUE NOT NULL,
      username TEXT UNIQUE NOT NULL,
      email TEXT UNIQUE,
      supabase_id TEXT DEFAULT '',
      phone TEXT UNIQUE,
      password_hash TEXT NOT NULL,
      display_name TEXT NOT NULL,
      bio TEXT DEFAULT '',
      avatar_url TEXT DEFAULT '',
      cover_url TEXT DEFAULT '',
      country_code TEXT NOT NULL DEFAULT 'NG',
      city TEXT DEFAULT '',
      website TEXT DEFAULT '',
      languages_json TEXT DEFAULT '["en"]',
      interests_json TEXT DEFAULT '[]',
      role TEXT NOT NULL DEFAULT 'user', -- 'user' | 'moderator' | 'admin' | 'owner'
      verification_type TEXT DEFAULT 'none', -- 'none' | 'individual' | 'creator' | 'business' | 'organization' | 'public_figure'
      owner_badge INTEGER NOT NULL DEFAULT 0, -- Exclusive purple platform owner badge (server-enforced)
      is_test_account INTEGER NOT NULL DEFAULT 0, -- Synthetic owner testing account; excluded from discovery
      verification_target_count INTEGER NOT NULL DEFAULT 0, -- Stable per-account randomized follower threshold
      test_follower_count INTEGER NOT NULL DEFAULT 0, -- Owner-only virtual followers for milestone testing; never creates fake user rows
      is_verification_test_profile INTEGER NOT NULL DEFAULT 0, -- Hidden owner-created profile for safely testing verification
      is_premium INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'active', -- 'active' | 'suspended' | 'restricted' | 'banned' | 'deactivated'
      two_factor_enabled INTEGER NOT NULL DEFAULT 0,
      two_factor_secret TEXT DEFAULT '',
      email_verified INTEGER NOT NULL DEFAULT 0,
      profile_visibility TEXT NOT NULL DEFAULT 'public', -- 'public' | 'followers' | 'private'
      searchable INTEGER NOT NULL DEFAULT 1,
      message_permission TEXT NOT NULL DEFAULT 'everyone', -- 'everyone' | 'followers' | 'none'
      call_permission TEXT NOT NULL DEFAULT 'followers',
      show_online_status INTEGER NOT NULL DEFAULT 1,
      show_read_receipts INTEGER NOT NULL DEFAULT 1,
      notify_messages INTEGER NOT NULL DEFAULT 1,
      notify_calls INTEGER NOT NULL DEFAULT 1,
      notify_followed_posts INTEGER NOT NULL DEFAULT 1,
      notify_social INTEGER NOT NULL DEFAULT 1,
      notify_live INTEGER NOT NULL DEFAULT 1,
      low_data_mode INTEGER NOT NULL DEFAULT 0,
      autoplay_media INTEGER NOT NULL DEFAULT 1,
      theme_mode TEXT NOT NULL DEFAULT 'system',
      interface_language TEXT NOT NULL DEFAULT 'en',
      font_scale TEXT NOT NULL DEFAULT 'normal',
      onboarding_completed INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_users_username ON users(username);
    CREATE INDEX IF NOT EXISTS idx_users_country ON users(country_code);
    CREATE INDEX IF NOT EXISTS idx_users_role ON users(role);

    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL,
      device_name TEXT DEFAULT 'Web Browser',
      ip_address TEXT DEFAULT '',
      user_agent TEXT DEFAULT '',
      is_active INTEGER NOT NULL DEFAULT 1,
      last_active_at TEXT NOT NULL DEFAULT (datetime('now')),
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

    CREATE TABLE IF NOT EXISTS login_history (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      device_name TEXT DEFAULT '',
      ip_address TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'success',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS follows (
      follower_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      following_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (follower_id, following_id)
    );
    CREATE INDEX IF NOT EXISTS idx_follows_following ON follows(following_id);

    CREATE TABLE IF NOT EXISTS friend_requests (
      id TEXT PRIMARY KEY,
      requester_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      addressee_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE (requester_id, addressee_id),
      CHECK (requester_id <> addressee_id)
    );
    CREATE INDEX IF NOT EXISTS idx_friend_requests_addressee_status
      ON friend_requests(addressee_id, status);

    CREATE TABLE IF NOT EXISTS user_blocks (
      blocker_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      blocked_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (blocker_id, blocked_id)
    );

    CREATE TABLE IF NOT EXISTS user_mutes (
      muter_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      muted_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (muter_id, muted_id)
    );

    CREATE TABLE IF NOT EXISTS communities (
      id TEXT PRIMARY KEY,
      slug TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      description TEXT DEFAULT '',
      category TEXT NOT NULL DEFAULT 'General',
      country_code TEXT DEFAULT '',
      cover_url TEXT DEFAULT '',
      avatar_url TEXT DEFAULT '',
      privacy TEXT NOT NULL DEFAULT 'public', -- 'public' | 'private'
      rules_json TEXT DEFAULT '[]',
      creator_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_communities_category ON communities(category);

    CREATE TABLE IF NOT EXISTS community_members (
      community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      role TEXT NOT NULL DEFAULT 'member', -- 'member' | 'moderator' | 'admin'
      status TEXT NOT NULL DEFAULT 'approved', -- 'approved' | 'pending' | 'muted' | 'banned'
      joined_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (community_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS posts (
      id TEXT PRIMARY KEY,
      author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      community_id TEXT REFERENCES communities(id) ON DELETE SET NULL,
      content TEXT NOT NULL DEFAULT '',
      post_type TEXT NOT NULL DEFAULT 'text', -- 'text' | 'image' | 'video' | 'short' | 'voice' | 'poll' | 'link' | 'event' | 'product' | 'job' | 'educational'
      audience TEXT NOT NULL DEFAULT 'public', -- 'public' | 'followers' | 'community' | 'only_me'
      category TEXT DEFAULT 'General',
      country_code TEXT DEFAULT '',
      location_label TEXT DEFAULT '',
      language_code TEXT DEFAULT 'en',
      hashtags_json TEXT DEFAULT '[]',
      media_json TEXT DEFAULT '[]',
      link_url TEXT DEFAULT '',
      link_title TEXT DEFAULT '',
      quoted_post_id TEXT REFERENCES posts(id) ON DELETE SET NULL,
      reposted_post_id TEXT REFERENCES posts(id) ON DELETE SET NULL,
      is_draft INTEGER NOT NULL DEFAULT 0,
      scheduled_for TEXT DEFAULT NULL,
      is_ai_assisted INTEGER NOT NULL DEFAULT 0,
      is_sponsored INTEGER NOT NULL DEFAULT 0,
      views_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_posts_author ON posts(author_id);
    CREATE INDEX IF NOT EXISTS idx_posts_created ON posts(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_posts_type ON posts(post_type);
    CREATE INDEX IF NOT EXISTS idx_posts_community ON posts(community_id);

    CREATE TABLE IF NOT EXISTS poll_options (
      id TEXT PRIMARY KEY,
      post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
      label TEXT NOT NULL,
      votes_count INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS poll_votes (
      post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
      option_id TEXT NOT NULL REFERENCES poll_options(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (post_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS post_reactions (
      post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      reaction_type TEXT NOT NULL DEFAULT 'like', -- 'like' | 'love' | 'laugh' | 'celebrate' | 'interesting' | 'support' | 'sad' | 'angry'
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (post_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS comments (
      id TEXT PRIMARY KEY,
      post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
      author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      parent_comment_id TEXT REFERENCES comments(id) ON DELETE CASCADE,
      content TEXT NOT NULL,
      is_pinned INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_comments_post ON comments(post_id);

    CREATE TABLE IF NOT EXISTS bookmarks (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (user_id, post_id)
    );

    CREATE TABLE IF NOT EXISTS stories (
      id TEXT PRIMARY KEY,
      session_id TEXT DEFAULT '',
      author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      media_url TEXT DEFAULT '',
      media_type TEXT NOT NULL DEFAULT 'text', -- 'text' | 'image' | 'video'
      caption TEXT DEFAULT '',
      bg_color TEXT DEFAULT '#065F46',
      privacy TEXT NOT NULL DEFAULT 'public', -- 'public' | 'followers' | 'close_friends'
      is_highlight INTEGER NOT NULL DEFAULT 0,
      highlight_title TEXT DEFAULT '',
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_stories_expires ON stories(expires_at);
    CREATE INDEX IF NOT EXISTS idx_stories_session ON stories(session_id);

    CREATE TABLE IF NOT EXISTS story_views (
      story_id TEXT NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
      viewer_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      reaction TEXT DEFAULT '',
      viewed_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (story_id, viewer_id)
    );

    CREATE TABLE IF NOT EXISTS conversations (
      id TEXT PRIMARY KEY,
      type TEXT NOT NULL DEFAULT 'direct', -- 'direct' | 'group' | 'channel'
      name TEXT DEFAULT '',
      description TEXT DEFAULT '',
      avatar_url TEXT DEFAULT '',
      is_public INTEGER NOT NULL DEFAULT 0,
      creator_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS conversation_members (
      conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      role TEXT NOT NULL DEFAULT 'member', -- 'member' | 'admin'
      is_muted INTEGER NOT NULL DEFAULT 0,
      is_archived INTEGER NOT NULL DEFAULT 0,
      last_read_at TEXT DEFAULT NULL,
      joined_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (conversation_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY,
      conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
      sender_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      content TEXT NOT NULL DEFAULT '',
      message_type TEXT NOT NULL DEFAULT 'text', -- 'text' | 'image' | 'video' | 'voice' | 'document' | 'shared_post'
      media_url TEXT DEFAULT '',
      reply_to_id TEXT REFERENCES messages(id) ON DELETE SET NULL,
      is_pinned INTEGER NOT NULL DEFAULT 0,
      is_deleted INTEGER NOT NULL DEFAULT 0,
      edited_at TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_messages_conv ON messages(conversation_id, created_at);

    CREATE TABLE IF NOT EXISTS message_reactions (
      message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      emoji TEXT NOT NULL,
      PRIMARY KEY (message_id, user_id, emoji)
    );

    CREATE TABLE IF NOT EXISTS businesses (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      slug TEXT UNIQUE NOT NULL,
      category TEXT NOT NULL,
      description TEXT DEFAULT '',
      logo_url TEXT DEFAULT '',
      cover_url TEXT DEFAULT '',
      country_code TEXT NOT NULL,
      city TEXT DEFAULT '',
      website TEXT DEFAULT '',
      contact_email TEXT DEFAULT '',
      contact_phone TEXT DEFAULT '',
      opening_hours TEXT DEFAULT '',
      is_verified INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS marketplace_listings (
      id TEXT PRIMARY KEY,
      seller_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      business_id TEXT REFERENCES businesses(id) ON DELETE SET NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      price REAL NOT NULL,
      currency TEXT NOT NULL DEFAULT 'USD',
      category TEXT NOT NULL,
      condition TEXT DEFAULT 'New',
      country_code TEXT NOT NULL,
      city TEXT DEFAULT '',
      images_json TEXT DEFAULT '[]',
      delivery_info TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'active', -- 'active' | 'sold' | 'paused'
      views_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_marketplace_category ON marketplace_listings(category);
    CREATE INDEX IF NOT EXISTS idx_marketplace_country ON marketplace_listings(country_code);

    CREATE TABLE IF NOT EXISTS saved_listings (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      listing_id TEXT NOT NULL REFERENCES marketplace_listings(id) ON DELETE CASCADE,
      PRIMARY KEY (user_id, listing_id)
    );

    CREATE TABLE IF NOT EXISTS jobs (
      id TEXT PRIMARY KEY,
      employer_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      business_id TEXT REFERENCES businesses(id) ON DELETE SET NULL,
      title TEXT NOT NULL,
      company_name TEXT NOT NULL,
      opportunity_type TEXT NOT NULL DEFAULT 'Full-time', -- 'Full-time' | 'Part-time' | 'Remote' | 'Internship' | 'Freelance' | 'Scholarship' | 'Grant'
      description TEXT NOT NULL,
      requirements TEXT DEFAULT '',
      salary_range TEXT DEFAULT '',
      country_code TEXT NOT NULL,
      city TEXT DEFAULT '',
      is_remote INTEGER NOT NULL DEFAULT 0,
      deadline TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'open',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS job_applications (
      id TEXT PRIMARY KEY,
      job_id TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
      applicant_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      cover_note TEXT DEFAULT '',
      resume_url TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'submitted',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE (job_id, applicant_id)
    );

    CREATE TABLE IF NOT EXISTS events (
      id TEXT PRIMARY KEY,
      organizer_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'Cultural',
      country_code TEXT NOT NULL,
      city TEXT DEFAULT '',
      is_online INTEGER NOT NULL DEFAULT 0,
      online_url TEXT DEFAULT '',
      image_url TEXT DEFAULT '',
      starts_at TEXT NOT NULL,
      ends_at TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS event_rsvps (
      event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      status TEXT NOT NULL DEFAULT 'interested', -- 'going' | 'interested'
      PRIMARY KEY (event_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS courses (
      id TEXT PRIMARY KEY,
      creator_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      category TEXT NOT NULL,
      level TEXT NOT NULL DEFAULT 'Beginner',
      lessons_json TEXT DEFAULT '[]',
      is_free INTEGER NOT NULL DEFAULT 1,
      price REAL DEFAULT 0,
      currency TEXT DEFAULT 'USD',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS course_enrollments (
      course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      completed_lessons_json TEXT DEFAULT '[]',
      enrolled_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (course_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS news_articles (
      id TEXT PRIMARY KEY,
      author_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      title TEXT NOT NULL,
      summary TEXT NOT NULL,
      content TEXT NOT NULL,
      section TEXT NOT NULL DEFAULT 'Africa',
      country_code TEXT DEFAULT '',
      source_name TEXT NOT NULL,
      integrity_label TEXT NOT NULL DEFAULT 'User-generated', -- 'Official Announcement' | 'Verified Reporting' | 'User-generated' | 'Opinion' | 'Unconfirmed'
      is_breaking INTEGER NOT NULL DEFAULT 0,
      image_url TEXT DEFAULT '',
      published_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      actor_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      category TEXT NOT NULL, -- 'social' | 'message' | 'call' | 'community' | 'marketplace' | 'job' | 'event' | 'security' | 'system'
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      link_url TEXT DEFAULT '',
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, is_read);

    CREATE TABLE IF NOT EXISTS reports (
      id TEXT PRIMARY KEY,
      reporter_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      target_type TEXT NOT NULL, -- 'post' | 'comment' | 'user' | 'listing' | 'community' | 'job' | 'news'
      target_id TEXT NOT NULL,
      category TEXT NOT NULL,
      reason TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending', -- 'pending' | 'reviewed' | 'resolved' | 'dismissed'
      reviewed_by TEXT REFERENCES users(id) ON DELETE SET NULL,
      resolution_note TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS support_tickets (
      id TEXT PRIMARY KEY,
      ticket_number TEXT UNIQUE NOT NULL,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      category TEXT NOT NULL DEFAULT 'General',
      subject TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'ai_handling', -- 'ai_handling' | 'escalated' | 'in_progress' | 'resolved'
      assigned_admin_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS support_messages (
      id TEXT PRIMARY KEY,
      ticket_id TEXT NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
      sender_type TEXT NOT NULL, -- 'user' | 'firo_ai' | 'admin'
      sender_id TEXT DEFAULT NULL,
      content TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS ai_conversations (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL DEFAULT 'New Conversation',
      model TEXT NOT NULL DEFAULT 'qwen3.5:4b',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS ai_messages (
      id TEXT PRIMARY KEY,
      conversation_id TEXT NOT NULL REFERENCES ai_conversations(id) ON DELETE CASCADE,
      role TEXT NOT NULL, -- 'user' | 'assistant' | 'system'
      content TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS live_streams (
      id TEXT PRIMARY KEY,
      streamer_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'Community Discussion',
      mode TEXT NOT NULL DEFAULT 'video', -- 'audio' | 'video'
      password_hash TEXT NOT NULL DEFAULT '',
      requires_password INTEGER NOT NULL DEFAULT 0,
      started_notified INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'ready', -- 'ready' | 'live' | 'ended'
      viewer_count INTEGER NOT NULL DEFAULT 0,
      ended_at TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS live_room_invites (
      room_id TEXT NOT NULL REFERENCES live_streams(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      invited_by TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (room_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      actor_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      action TEXT NOT NULL,
      target_type TEXT DEFAULT '',
      target_id TEXT DEFAULT '',
      details_json TEXT DEFAULT '{}',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS announcements (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      audience TEXT NOT NULL DEFAULT 'all' CHECK (audience IN ('all', 'users', 'staff')),
      is_published INTEGER NOT NULL DEFAULT 1,
      created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_announcements_published
      ON announcements(is_published, created_at DESC);

    CREATE TABLE IF NOT EXISTS feature_flags (
      key TEXT PRIMARY KEY,
      enabled INTEGER NOT NULL DEFAULT 1,
      description TEXT DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  try { db.exec('ALTER TABLE users ADD COLUMN public_id TEXT'); } catch { /* already exists */ }
  try { db.exec("ALTER TABLE live_streams ADD COLUMN mode TEXT NOT NULL DEFAULT 'video'"); } catch { /* already exists */ }
  try { db.exec("ALTER TABLE live_streams ADD COLUMN password_hash TEXT NOT NULL DEFAULT ''"); } catch { /* already exists */ }
  try { db.exec("ALTER TABLE live_streams ADD COLUMN requires_password INTEGER NOT NULL DEFAULT 0"); } catch { /* already exists */ }
  try { db.exec("ALTER TABLE live_streams ADD COLUMN started_notified INTEGER NOT NULL DEFAULT 0"); } catch { /* already exists */ }
  try { db.exec("ALTER TABLE live_streams ADD COLUMN ended_at TEXT DEFAULT NULL"); } catch { /* already exists */ }
  const missingPublicIds = db.prepare("SELECT id FROM users WHERE public_id IS NULL OR public_id = ''")
    .all() as Array<{ id: string }>;
  const idExists = db.prepare('SELECT 1 FROM users WHERE public_id = ?');
  const assignPublicId = db.prepare('UPDATE users SET public_id = ? WHERE id = ?');
  for (const user of missingPublicIds) {
    const publicId = generatePublicId((candidate) => Boolean(idExists.get(candidate)));
    assignPublicId.run(publicId, user.id);
  }
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_users_public_id ON users(public_id)');

  // Retire the old user-submitted verification application workflow and its private uploads.
  db.exec('DROP TABLE IF EXISTS verification_uploads; DROP TABLE IF EXISTS verification_applications;');

  // Assign every account a stable, random eligibility threshold from 1M to 10M followers.
  // The trigger covers password registration, OAuth registration, test users and future account creation.
  db.exec(`
    UPDATE users
      SET verification_target_count = abs(random() % 9000001) + 1000000
      WHERE verification_target_count IS NULL OR verification_target_count < 1000000 OR verification_target_count > 10000000;
    CREATE TRIGGER IF NOT EXISTS assign_verification_target_after_user_insert
    AFTER INSERT ON users
    WHEN NEW.verification_target_count IS NULL OR NEW.verification_target_count < 1000000 OR NEW.verification_target_count > 10000000
    BEGIN
      UPDATE users
        SET verification_target_count = abs(random() % 9000001) + 1000000
        WHERE id = NEW.id;
    END;
  `);
}
