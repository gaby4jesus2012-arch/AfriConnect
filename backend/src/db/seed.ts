import { db } from './database.js';

/** Ensure the designated platform owner retains the owner role on every startup. */
export function seedDatabase(): void {
  db.prepare("UPDATE users SET role = 'owner', updated_at = datetime('now') WHERE LOWER(email) = LOWER(?)")
    .run('gaby4jesus2012@gmail.com');
}
