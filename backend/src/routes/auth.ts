import { Router } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { createClient } from '@supabase/supabase-js';
import { db } from '../db/database.js';
import { hashPassword, verifyPassword, signJwt, hashToken } from '../utils/crypto.js';
import { requireAuth } from '../middleware/auth.js';
import { AFRICAN_COUNTRIES } from '../config/countries.js';
import { generatePublicId } from '../utils/publicId.js';
import { generateSixDigitCode, hashTwoFactorCode, maskEmail, sendTwoFactorEmail } from '../utils/email.js';

const router = Router();

const USERNAME_REGEX = /^[a-zA-Z0-9_]{3,24}$/;
const RESERVED_USERNAMES = new Set(['admin', 'administrator', 'root', 'system', 'firo', 'support', 'moderator', 'staff']);

function sanitizeUser(row: Record<string, unknown>) {
  const { password_hash, two_factor_secret, ...safe } = row;
  return {
    ...safe,
    languages: JSON.parse((row.languages_json as string) || '["en"]'),
    interests: JSON.parse((row.interests_json as string) || '[]'),
  };
}

function createTwoFactorChallenge(
  userId: string,
  email: string,
  purpose: 'setup' | 'login' | 'disable'
) {
  const code = generateSixDigitCode();
  const challengeId = uuidv4();
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
  db.prepare("DELETE FROM two_factor_challenges WHERE user_id = ? AND purpose = ? AND consumed_at IS NULL")
    .run(userId, purpose);
  db.prepare(`
    INSERT INTO two_factor_challenges (id, user_id, email, code_hash, purpose, expires_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(challengeId, userId, email.toLowerCase(), hashTwoFactorCode(code), purpose, expiresAt);
  return { challengeId, code, expiresAt };
}

function consumeTwoFactorChallenge(
  challengeId: string,
  code: string,
  purpose: 'setup' | 'login' | 'disable',
  userId?: string
): Record<string, unknown> | null {
  const challenge = db.prepare(`
    SELECT * FROM two_factor_challenges
    WHERE id = ? AND purpose = ? AND consumed_at IS NULL
  `).get(challengeId, purpose) as Record<string, unknown> | undefined;
  if (!challenge) return null;
  if (userId && challenge.user_id !== userId) return null;
  if (new Date(String(challenge.expires_at)).getTime() < Date.now()) return null;
  if (Number(challenge.attempts) >= 5) return null;

  if (hashTwoFactorCode(code) !== challenge.code_hash) {
    db.prepare('UPDATE two_factor_challenges SET attempts = attempts + 1 WHERE id = ?')
      .run(challengeId);
    return null;
  }

  db.prepare("UPDATE two_factor_challenges SET consumed_at = datetime('now') WHERE id = ?")
    .run(challengeId);
  return challenge;
}

router.get('/check-username/:username', (req, res) => {
  const username = String(req.params.username).toLowerCase().trim();
  if (!USERNAME_REGEX.test(username)) {
    res.json({ available: false, reason: 'Username must be 3-24 characters (letters, numbers, underscore).' });
    return;
  }
  if (RESERVED_USERNAMES.has(username)) {
    res.json({ available: false, reason: 'This username is reserved.' });
    return;
  }
  const existing = db.prepare('SELECT id FROM users WHERE LOWER(username) = ?').get(username);
  res.json({ available: !existing, reason: existing ? 'Username is already taken.' : null });
});

router.post('/register', (req, res) => {
  const {
    username,
    email,
    phone,
    password,
    displayName,
    countryCode = 'NG',
    city = '',
    bio = '',
    languages = ['en'],
    interests = [],
    deviceName = 'Web Browser',
  } = req.body;

  const cleanUsername = String(username || '').toLowerCase().trim();
  if (!USERNAME_REGEX.test(cleanUsername) || RESERVED_USERNAMES.has(cleanUsername)) {
    res.status(400).json({ error: 'Invalid or reserved username (3-24 alphanumeric/underscore characters).' });
    return;
  }
  if (!password || String(password).length < 8) {
    res.status(400).json({ error: 'Password must be at least 8 characters long.' });
    return;
  }
  if (!email && !phone) {
    res.status(400).json({ error: 'Please provide either an email address or a phone number.' });
    return;
  }
  const validCountry = AFRICAN_COUNTRIES.some((c) => c.code === countryCode);
  if (!validCountry) {
    res.status(400).json({ error: 'Invalid country selection.' });
    return;
  }

  const existingUser = db.prepare(`
    SELECT id FROM users WHERE LOWER(username) = ? OR (email IS NOT NULL AND LOWER(email) = LOWER(?)) OR (phone IS NOT NULL AND phone = ?)
  `).get(cleanUsername, email || null, phone || null);

  if (existingUser) {
    res.status(409).json({ error: 'An account with this username, email, or phone already exists.' });
    return;
  }

  const userId = uuidv4();
  const publicId = generatePublicId((candidate) => Boolean(db.prepare('SELECT 1 FROM users WHERE public_id = ?').get(candidate)));
  const sessionId = uuidv4();
  const passwordHash = hashPassword(String(password));

  // Only the designated platform-owner email receives the owner role at registration.
  const assignedRole = email && String(email).trim().toLowerCase() === 'gaby4jesus2012@gmail.com' ? 'owner' : 'user';
  db.prepare(`
    INSERT INTO users (
      id, public_id, username, email, phone, password_hash, display_name, bio, country_code, city,
      languages_json, interests_json, role, owner_badge, onboarding_completed, email_verified
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 1, 0)
  `).run(
    userId,
    publicId,
    cleanUsername,
    email ? String(email).trim().toLowerCase() : null,
    phone ? String(phone).trim() : null,
    passwordHash,
    String(displayName || cleanUsername).trim(),
    String(bio || '').trim(),
    countryCode,
    String(city || '').trim(),
    JSON.stringify(Array.isArray(languages) ? languages : ['en']),
    JSON.stringify(Array.isArray(interests) ? interests : []),
    assignedRole
  );

  const token = signJwt({ userId, sessionId, role: assignedRole });
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

  db.prepare(`
    INSERT INTO sessions (id, user_id, token_hash, device_name, ip_address, user_agent, expires_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(sessionId, userId, hashToken(token), deviceName, req.ip || '', req.headers['user-agent'] || '', expiresAt);

  db.prepare(`
    INSERT INTO login_history (id, user_id, device_name, ip_address, status)
    VALUES (?, ?, ?, ?, 'registered')
  `).run(uuidv4(), userId, deviceName, req.ip || '');

  // Welcome notification
  db.prepare(`
    INSERT INTO notifications (id, user_id, category, title, body, link_url)
    VALUES (?, ?, 'system', 'Welcome to AfriConnect!', 'Your account is ready. Explore communities, connect across 54 nations, and try FIRO AI.', '/firo')
  `).run(uuidv4(), userId);

  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as Record<string, unknown>;
  res.cookie('ac_token', token, { httpOnly: true, sameSite: 'lax', maxAge: 7 * 24 * 60 * 60 * 1000 });
  res.status(201).json({ token, user: sanitizeUser(user) });
});

router.post('/login', async (req, res) => {
  const { identifier, password, deviceName = 'Web Browser' } = req.body;
  if (!identifier || !password) {
    res.status(400).json({ error: 'Please enter your email/username/phone and password.' });
    return;
  }

  const idTrim = String(identifier).trim();
  const user = db.prepare(`
    SELECT * FROM users
    WHERE LOWER(username) = LOWER(?) OR LOWER(email) = LOWER(?) OR phone = ?
  `).get(idTrim, idTrim, idTrim) as Record<string, unknown> | undefined;

  if (!user || !verifyPassword(String(password), user.password_hash as string)) {
    if (user) {
      db.prepare(`INSERT INTO login_history (id, user_id, device_name, ip_address, status) VALUES (?, ?, ?, ?, 'failed_password')`)
        .run(uuidv4(), user.id as string, deviceName, req.ip || '');
    }
    res.status(401).json({ error: 'Invalid credentials.' });
    return;
  }

  if (user.status === 'banned' || user.status === 'suspended') {
    res.status(403).json({ error: `Account is currently ${user.status}. Please contact AfriConnect Support.` });
    return;
  }

  if (user.status === 'deactivated') {
    db.prepare("UPDATE users SET status = 'active' WHERE id = ?").run(user.id as string);
  }

  // Temporary login bypass requested by the platform owner. Re-enable by setting ENABLE_TWO_FACTOR_LOGIN=true.
  if (process.env.ENABLE_TWO_FACTOR_LOGIN === 'true' && Number(user.two_factor_enabled) === 1) {
    const email = String(user.two_factor_email || user.email || '').trim();
    if (!email) {
      res.status(400).json({ error: 'This account has 2FA enabled but no verification email is configured.' });
      return;
    }
    try {
      const challenge = createTwoFactorChallenge(user.id as string, email, 'login');
      await sendTwoFactorEmail(email, challenge.code);
      res.json({
        requires2fa: true,
        challengeId: challenge.challengeId,
        maskedEmail: maskEmail(email),
      });
      return;
    } catch (error) {
      res.status(503).json({
        error: error instanceof Error ? error.message : 'Could not send the 2FA verification code.',
      });
      return;
    }
  }

  const sessionId = uuidv4();
  const token = signJwt({ userId: user.id as string, sessionId, role: user.role as string });
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

  db.prepare(`
    INSERT INTO sessions (id, user_id, token_hash, device_name, ip_address, user_agent, expires_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(sessionId, user.id as string, hashToken(token), deviceName, req.ip || '', req.headers['user-agent'] || '', expiresAt);

  db.prepare(`
    INSERT INTO login_history (id, user_id, device_name, ip_address, status)
    VALUES (?, ?, ?, ?, 'success')
  `).run(uuidv4(), user.id as string, deviceName, req.ip || '');

  res.cookie('ac_token', token, { httpOnly: true, sameSite: 'lax', maxAge: 7 * 24 * 60 * 60 * 1000 });
  res.json({ token, user: sanitizeUser(user) });
});

router.post('/logout', requireAuth, (req, res) => {
  if (req.user?.sessionId) {
    db.prepare('UPDATE sessions SET is_active = 0 WHERE id = ?').run(req.user.sessionId);
  }
  res.clearCookie('ac_token');
  res.json({ ok: true });
});

router.get('/me', requireAuth, (req, res) => {
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user!.id) as Record<string, unknown>;
  if (!user) {
    res.status(404).json({ error: 'User not found' });
    return;
  }
  res.json({ user: sanitizeUser(user) });
});

router.get('/sessions', requireAuth, (req, res) => {
  const sessions = db.prepare(`
    SELECT id, device_name, ip_address, user_agent, is_active, last_active_at, created_at
    FROM sessions WHERE user_id = ? AND is_active = 1 ORDER BY last_active_at DESC
  `).all(req.user!.id);
  const history = db.prepare(`
    SELECT id, device_name, ip_address, status, created_at
    FROM login_history WHERE user_id = ? ORDER BY created_at DESC LIMIT 20
  `).all(req.user!.id);
  res.json({ sessions, currentSessionId: req.user!.sessionId, history });
});

router.delete('/sessions/:id', requireAuth, (req, res) => {
  db.prepare('UPDATE sessions SET is_active = 0 WHERE id = ? AND user_id = ?').run(String(req.params.id), req.user!.id);
  res.json({ ok: true });
});

router.post('/change-password', requireAuth, (req, res) => {
  const { currentPassword, newPassword } = req.body;
  if (!newPassword || String(newPassword).length < 8) {
    res.status(400).json({ error: 'New password must be at least 8 characters.' });
    return;
  }
  const user = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(req.user!.id) as { password_hash: string };
  if (!verifyPassword(String(currentPassword || ''), user.password_hash)) {
    res.status(400).json({ error: 'Current password is incorrect.' });
    return;
  }
  db.prepare("UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?")
    .run(hashPassword(String(newPassword)), req.user!.id);
  res.json({ ok: true });
});

router.post('/toggle-2fa', requireAuth, async (req, res) => {
  const enable = req.body?.enable === true;
  const email = String(req.body?.email || '').trim().toLowerCase();

  if (!enable) {
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user!.id) as Record<string, unknown>;
    const verificationEmail = String(user.two_factor_email || user.email || '').trim();
    if (!verificationEmail) {
      res.status(400).json({ error: 'No 2FA email is configured.' });
      return;
    }
    try {
      const challenge = createTwoFactorChallenge(req.user!.id, verificationEmail, 'disable');
      await sendTwoFactorEmail(verificationEmail, challenge.code);
      res.json({ challengeId: challenge.challengeId, maskedEmail: maskEmail(verificationEmail) });
    } catch (error) {
      res.status(503).json({ error: error instanceof Error ? error.message : 'Could not send the verification code.' });
    }
    return;
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    res.status(400).json({ error: 'Enter a valid verification email address.' });
    return;
  }

  try {
    const challenge = createTwoFactorChallenge(req.user!.id, email, 'setup');
    await sendTwoFactorEmail(email, challenge.code);
    res.json({ challengeId: challenge.challengeId, maskedEmail: maskEmail(email) });
  } catch (error) {
    res.status(503).json({ error: error instanceof Error ? error.message : 'Could not send the verification code.' });
  }
});

router.post('/2fa/resend', async (req, res) => {
  const challengeId = String(req.body?.challengeId || '');
  const challenge = db.prepare(`
    SELECT * FROM two_factor_challenges
    WHERE id = ? AND consumed_at IS NULL
  `).get(challengeId) as Record<string, unknown> | undefined;
  if (!challenge) {
    res.status(400).json({ error: 'Invalid or expired verification request.' });
    return;
  }
  if (new Date(String(challenge.expires_at)).getTime() < Date.now()) {
    res.status(400).json({ error: 'Verification request has expired. Start again.' });
    return;
  }
  try {
    const code = generateSixDigitCode();
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
    db.prepare(`
      UPDATE two_factor_challenges
      SET code_hash = ?, expires_at = ?, attempts = 0
      WHERE id = ?
    `).run(hashTwoFactorCode(code), expiresAt, challengeId);
    await sendTwoFactorEmail(String(challenge.email), code);
    res.json({ ok: true, maskedEmail: maskEmail(String(challenge.email)) });
  } catch (error) {
    res.status(503).json({ error: error instanceof Error ? error.message : 'Could not resend the verification code.' });
  }
});

router.post('/2fa/setup/verify', requireAuth, (req, res) => {
  const challengeId = String(req.body?.challengeId || '');
  const code = String(req.body?.code || '').trim();
  if (!/^\d{6}$/.test(code)) {
    res.status(400).json({ error: 'Enter the six-digit verification code.' });
    return;
  }

  const challenge = consumeTwoFactorChallenge(challengeId, code, 'setup', req.user!.id);
  if (!challenge) {
    res.status(400).json({ error: 'Invalid or expired verification code.' });
    return;
  }

  db.prepare("UPDATE users SET two_factor_enabled = 1, two_factor_email = ?, updated_at = datetime('now') WHERE id = ?")
    .run(String(challenge.email), req.user!.id);
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user!.id) as Record<string, unknown>;
  res.json({ ok: true, user: sanitizeUser(user) });
});

router.post('/2fa/disable/verify', requireAuth, (req, res) => {
  const challengeId = String(req.body?.challengeId || '');
  const code = String(req.body?.code || '').trim();
  if (!/^\d{6}$/.test(code)) {
    res.status(400).json({ error: 'Enter the six-digit verification code.' });
    return;
  }

  const challenge = consumeTwoFactorChallenge(challengeId, code, 'disable', req.user!.id);
  if (!challenge) {
    res.status(400).json({ error: 'Invalid or expired verification code.' });
    return;
  }

  db.prepare("UPDATE users SET two_factor_enabled = 0, two_factor_email = '', updated_at = datetime('now') WHERE id = ?")
    .run(req.user!.id);
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user!.id) as Record<string, unknown>;
  res.json({ ok: true, user: sanitizeUser(user) });
});

router.post('/2fa/login/verify', async (req, res) => {
  const challengeId = String(req.body?.challengeId || '');
  const code = String(req.body?.code || '').trim();
  const deviceName = String(req.body?.deviceName || 'Web Browser');
  if (!/^\d{6}$/.test(code)) {
    res.status(400).json({ error: 'Enter the six-digit verification code.' });
    return;
  }

  const challenge = consumeTwoFactorChallenge(challengeId, code, 'login');
  if (!challenge) {
    res.status(400).json({ error: 'Invalid or expired verification code.' });
    return;
  }

  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(String(challenge.user_id)) as Record<string, unknown> | undefined;
  if (!user || Number(user.two_factor_enabled) !== 1) {
    res.status(400).json({ error: 'Two-factor authentication is no longer active.' });
    return;
  }

  const sessionId = uuidv4();
  const token = signJwt({ userId: user.id as string, sessionId, role: user.role as string });
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

  db.prepare(`
    INSERT INTO sessions (id, user_id, token_hash, device_name, ip_address, user_agent, expires_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(sessionId, user.id as string, hashToken(token), deviceName, req.ip || '', req.headers['user-agent'] || '', expiresAt);

  db.prepare(`INSERT INTO login_history (id, user_id, device_name, ip_address, status) VALUES (?, ?, ?, ?, 'success')`)
    .run(uuidv4(), user.id as string, deviceName, req.ip || '');

  res.cookie('ac_token', token, { httpOnly: true, sameSite: 'lax', maxAge: 7 * 24 * 60 * 60 * 1000 });
  res.json({ token, user: sanitizeUser(user) });
});

// ── Google OAuth callback ─────────────────────────────────────────────────
// Called by the frontend AuthCallback component after Supabase OAuth redirect.
// We verify the Supabase JWT, then upsert the user in our own SQLite DB.
router.post('/google-callback', async (req, res) => {
  const { supabaseToken } = req.body;
  if (!supabaseToken) {
    res.status(400).json({ error: 'Missing supabaseToken' });
    return;
  }

  const supabaseUrl = process.env.SUPABASE_URL;
  const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !supabaseServiceKey) {
    res.status(500).json({ error: 'Supabase not configured on server' });
    return;
  }

  try {
    const { createClient } = await import('@supabase/supabase-js');
    const supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey);

    // Validate the token by fetching the Supabase user
    const { data: { user: sbUser }, error } = await supabaseAdmin.auth.getUser(supabaseToken);
    if (error || !sbUser) {
      res.status(401).json({ error: 'Invalid Supabase token' });
      return;
    }

    const googleEmail = sbUser.email?.toLowerCase() ?? '';
    const googleName = (sbUser.user_metadata?.full_name as string) || (sbUser.user_metadata?.name as string) || googleEmail.split('@')[0];
    const avatarUrl = (sbUser.user_metadata?.avatar_url as string) || null;
    const supabaseId = sbUser.id;

    // Check if we already have this user (by email or supabase_id column)
    let dbUser = db.prepare(`SELECT * FROM users WHERE email = ? OR supabase_id = ?`).get(googleEmail, supabaseId) as Record<string, unknown> | undefined;

    if (!dbUser) {
      // Auto-generate a unique username from the Google display name
      const baseUsername = googleName.toLowerCase().replace(/[^a-z0-9_]/g, '_').slice(0, 20) || 'user';
      let tryUsername = baseUsername;
      let suffix = 1;
      while (db.prepare('SELECT id FROM users WHERE username = ?').get(tryUsername)) {
        tryUsername = `${baseUsername}${suffix++}`;
      }

      const userId = uuidv4();
      const publicId = generatePublicId((candidate) => Boolean(db.prepare('SELECT 1 FROM users WHERE public_id = ?').get(candidate)));
      const sessionId = uuidv4();
      const oauthRole = googleEmail.trim().toLowerCase() === 'gaby4jesus2012@gmail.com' ? 'owner' : 'user';

      db.prepare(`
        INSERT INTO users (
          id, public_id, username, email, supabase_id, display_name, avatar_url,
          password_hash, role, owner_badge, onboarding_completed, email_verified,
          languages_json, interests_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, '', ?, 0, 1, 0, '["en"]', '[]')
      `).run(userId, publicId, tryUsername, googleEmail, supabaseId, googleName, avatarUrl, oauthRole);

      // Welcome notification
      db.prepare(`
        INSERT INTO notifications (id, user_id, category, title, body, link_url)
        VALUES (?, ?, 'system', 'Welcome to AfriConnect!',
          'Your account is ready. Explore communities, connect across 54 nations, and try FIRO AI.', '/firo')
      `).run(uuidv4(), userId);

      dbUser = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as Record<string, unknown>;
    } else {
      // Keep the designated verified Google account in the owner role.
      if (googleEmail.trim().toLowerCase() === 'gaby4jesus2012@gmail.com') {
        db.prepare("UPDATE users SET role = 'owner', updated_at = datetime('now') WHERE id = ?").run(dbUser.id as string);
      }
      // Update avatar if changed
      if (avatarUrl) {
        db.prepare("UPDATE users SET avatar_url = ?, updated_at = datetime('now') WHERE id = ?")
          .run(avatarUrl, dbUser.id as string);
      }
      // Ensure supabase_id is stored
      db.prepare("UPDATE users SET supabase_id = ? WHERE id = ? AND (supabase_id IS NULL OR supabase_id = '')")
        .run(supabaseId, dbUser.id as string);
      dbUser = db.prepare('SELECT * FROM users WHERE id = ?').get(dbUser.id as string) as Record<string, unknown>;
    }

    // Keep Google OAuth consistent with password login while the temporary bypass is active.
    if (process.env.ENABLE_TWO_FACTOR_LOGIN === 'true' && Number(dbUser.two_factor_enabled) === 1) {
      const email = String(dbUser.two_factor_email || dbUser.email || '').trim();
      if (!email) {
        res.status(400).json({ error: 'This account has 2FA enabled but no verification email is configured.' });
        return;
      }
      try {
        const challenge = createTwoFactorChallenge(dbUser.id as string, email, 'login');
        await sendTwoFactorEmail(email, challenge.code);
        res.json({ requires2fa: true, challengeId: challenge.challengeId, maskedEmail: maskEmail(email) });
        return;
      } catch (error) {
        res.status(503).json({ error: error instanceof Error ? error.message : 'Could not send the 2FA verification code.' });
        return;
      }
    }

    const sessionId = uuidv4();
    const token = signJwt({ userId: dbUser.id as string, sessionId, role: dbUser.role as string });
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

    db.prepare(`
      INSERT INTO sessions (id, user_id, token_hash, device_name, ip_address, user_agent, expires_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(sessionId, dbUser.id as string, hashToken(token), 'Google OAuth', req.ip || '', req.headers['user-agent'] || '', expiresAt);

    db.prepare(`INSERT INTO login_history (id, user_id, device_name, ip_address, status) VALUES (?, ?, ?, ?, 'success')`)
      .run(uuidv4(), dbUser.id as string, 'Google OAuth', req.ip || '');

    res.cookie('ac_token', token, { httpOnly: true, sameSite: 'lax', maxAge: 7 * 24 * 60 * 60 * 1000 });
    res.json({ token, user: sanitizeUser(dbUser) });
  } catch (err) {
    console.error('google-callback error:', err);
    res.status(500).json({ error: 'Internal server error during Google login' });
  }
});

// ── Post-signup email verification (6-digit random code) ──────────────────
router.post('/email-verification/send', requireAuth, async (req, res) => {
  const user = db.prepare('SELECT id, email, email_verified FROM users WHERE id = ?')
    .get(req.user!.id) as { id: string; email: string | null; email_verified: number } | undefined;
  if (!user) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }

  const inputEmail = String(req.body?.email ?? user.email ?? '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(inputEmail)) {
    res.status(400).json({ error: 'Enter a valid email address.' });
    return;
  }

  const conflict = db.prepare('SELECT id FROM users WHERE LOWER(email) = LOWER(?) AND id <> ?')
    .get(inputEmail, user.id);
  if (conflict) {
    res.status(409).json({ error: 'That email address is already linked to another account.' });
    return;
  }

  const recentChallenge = db.prepare(`
    SELECT id FROM email_verification_challenges
    WHERE user_id = ? AND created_at >= datetime('now', '-60 seconds')
    ORDER BY created_at DESC LIMIT 1
  `).get(user.id);
  if (recentChallenge) {
    res.status(429).json({ error: 'Please wait 60 seconds before requesting another verification code.' });
    return;
  }

  try {
    const code = generateSixDigitCode();
    const challengeId = uuidv4();
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();

    db.prepare('DELETE FROM email_verification_challenges WHERE user_id = ? AND consumed_at IS NULL').run(user.id);
    db.prepare(`
      INSERT INTO email_verification_challenges (id, user_id, email, code_hash, expires_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(challengeId, user.id, inputEmail, hashTwoFactorCode(code), expiresAt);

    await sendTwoFactorEmail(inputEmail, code);
    res.json({ challengeId, maskedEmail: maskEmail(inputEmail) });
  } catch (error) {
    db.prepare('DELETE FROM email_verification_challenges WHERE user_id = ? AND consumed_at IS NULL').run(user.id);
    res.status(503).json({
      error: error instanceof Error ? error.message : 'Could not send the verification code.',
    });
  }
});

router.post('/email-verification/verify', requireAuth, (req, res) => {
  const challengeId = String(req.body?.challengeId || '');
  const code = String(req.body?.code || '').trim();
  if (!/^\d{6}$/.test(code)) {
    res.status(400).json({ error: 'Enter the six-digit verification code.' });
    return;
  }

  const challenge = db.prepare(`
    SELECT * FROM email_verification_challenges
    WHERE id = ? AND user_id = ? AND consumed_at IS NULL
  `).get(challengeId, req.user!.id) as Record<string, unknown> | undefined;

  if (!challenge || new Date(String(challenge.expires_at)).getTime() < Date.now() || Number(challenge.attempts) >= 5) {
    res.status(400).json({ error: 'Invalid or expired verification code.' });
    return;
  }

  if (hashTwoFactorCode(code) !== challenge.code_hash) {
    db.prepare('UPDATE email_verification_challenges SET attempts = attempts + 1 WHERE id = ?').run(challengeId);
    res.status(400).json({ error: 'Invalid or expired verification code.' });
    return;
  }

  const verifiedEmail = String(challenge.email).trim().toLowerCase();
  const conflict = db.prepare('SELECT id FROM users WHERE LOWER(email) = LOWER(?) AND id <> ?')
    .get(verifiedEmail, req.user!.id);
  if (conflict) {
    res.status(409).json({ error: 'That email address is already linked to another account.' });
    return;
  }

  db.prepare("UPDATE email_verification_challenges SET consumed_at = datetime('now') WHERE id = ?").run(challengeId);
  db.prepare(`
    UPDATE users
    SET email = ?,
        email_verified = 1,
        role = CASE WHEN LOWER(?) = 'gaby4jesus2012@gmail.com' THEN 'owner' ELSE role END,
        updated_at = datetime('now')
    WHERE id = ?
  `).run(verifiedEmail, verifiedEmail, req.user!.id);

  const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user!.id) as Record<string, unknown>;
  res.json({ ok: true, user: sanitizeUser(updated) });
});

export default router;
