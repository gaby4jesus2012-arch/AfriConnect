import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';

const JWT_SECRET = process.env.AFRICONNECT_JWT_SECRET || 'africonnect_dev_secret_change_in_prod_2026';

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const [salt, key] = storedHash.split(':');
  if (!salt || !key) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(key, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export interface JwtPayload {
  userId: string;
  sessionId: string;
  role: string;
}

export function signJwt(payload: JwtPayload, expiresInSeconds = 60 * 60 * 24 * 7): string {
  return jwt.sign(payload, JWT_SECRET, { expiresIn: expiresInSeconds });
}

export function verifyJwt(token: string): JwtPayload | null {
  try {
    return jwt.verify(token, JWT_SECRET) as JwtPayload;
  } catch {
    return null;
  }
}

export interface LiveRoomTokenPayload {
  roomId: string;
  userId: string;
  purpose: 'live_room';
}

export function signLiveRoomToken(roomId: string, userId: string, expiresInSeconds = 60 * 60 * 12): string {
  return jwt.sign({ roomId, userId, purpose: 'live_room' } satisfies LiveRoomTokenPayload, JWT_SECRET, {
    expiresIn: expiresInSeconds,
  });
}

export function verifyLiveRoomToken(token: string): LiveRoomTokenPayload | null {
  try {
    const decoded = jwt.verify(token, JWT_SECRET) as Partial<LiveRoomTokenPayload>;
    if (decoded?.purpose !== 'live_room' || !decoded.roomId || !decoded.userId) return null;
    return decoded as LiveRoomTokenPayload;
  } catch {
    return null;
  }
}
