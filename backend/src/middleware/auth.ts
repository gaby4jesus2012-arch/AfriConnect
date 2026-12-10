import { Request, Response, NextFunction } from 'express';
import { db } from '../db/database.js';
import { verifyJwt, hashToken } from '../utils/crypto.js';

export interface AuthUser {
  id: string;
  username: string;
  email: string | null;
  display_name: string;
  role: string;
  owner_badge: number;
  verification_type: string;
  country_code: string;
  status: string;
  sessionId: string;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

function extractToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  if (req.cookies?.ac_token) {
    return req.cookies.ac_token;
  }
  return null;
}

export function loadUserFromToken(token: string): AuthUser | null {
  const payload = verifyJwt(token);
  if (!payload) return null;

  const tokenHash = hashToken(token);
  const session = db.prepare(`
    SELECT id, user_id, is_active, expires_at
    FROM sessions
    WHERE id = ? AND token_hash = ? AND is_active = 1
  `).get(payload.sessionId, tokenHash) as { id: string; user_id: string; is_active: number; expires_at: string } | undefined;

  if (!session) return null;
  if (new Date(session.expires_at).getTime() < Date.now()) {
    db.prepare('UPDATE sessions SET is_active = 0 WHERE id = ?').run(session.id);
    return null;
  }

  const user = db.prepare(`
    SELECT id, username, email, display_name, role, owner_badge, verification_type, country_code, status
    FROM users WHERE id = ?
  `).get(session.user_id) as Omit<AuthUser, 'sessionId'> | undefined;

  if (!user || user.status === 'banned' || user.status === 'deactivated') return null;

  db.prepare("UPDATE sessions SET last_active_at = datetime('now') WHERE id = ?").run(session.id);
  return { ...user, sessionId: session.id };
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const token = extractToken(req);
  if (!token) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  const user = loadUserFromToken(token);
  if (!user) {
    res.status(401).json({ error: 'Invalid or expired session' });
    return;
  }
  req.user = user;
  next();
}

export function optionalAuth(req: Request, _res: Response, next: NextFunction): void {
  const token = extractToken(req);
  if (token) {
    const user = loadUserFromToken(token);
    if (user) req.user = user;
  }
  next();
}

export function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  if (!['admin', 'owner', 'moderator'].includes(req.user.role)) {
    res.status(403).json({ error: 'Forbidden: elevated platform permissions required' });
    return;
  }
  next();
}

export function requireStrictAdmin(req: Request, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  if (!['admin', 'owner'].includes(req.user.role)) {
    res.status(403).json({ error: 'Forbidden: administrator access required' });
    return;
  }
  next();
}
