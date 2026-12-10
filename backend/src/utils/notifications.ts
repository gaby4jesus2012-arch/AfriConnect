import { v4 as uuidv4 } from 'uuid';
import { db } from '../db/database.js';

export type NotificationPreference = 'notify_messages' | 'notify_calls' | 'notify_followed_posts' | 'notify_social' | 'notify_live';

interface NotificationInput {
  userId: string;
  actorId?: string | null;
  category: string;
  title: string;
  body: string;
  linkUrl?: string;
  preference: NotificationPreference;
}

export function createNotification(notification: NotificationInput): boolean {
  const preference = db.prepare(`SELECT ${notification.preference} AS enabled FROM users WHERE id = ?`)
    .get(notification.userId) as { enabled: number } | undefined;
  if (!preference?.enabled) return false;

  db.prepare(`
    INSERT INTO notifications (id, user_id, actor_id, category, title, body, link_url)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    uuidv4(),
    notification.userId,
    notification.actorId ?? null,
    notification.category,
    notification.title,
    notification.body,
    notification.linkUrl ?? '',
  );
  return true;
}
