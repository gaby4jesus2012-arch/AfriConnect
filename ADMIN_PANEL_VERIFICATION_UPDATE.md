# AfriConnect Admin Panel — Verification & Owner Testing Update

## Implemented
- Added an owner-only control in the admin panel to enable or disable the logged-in platform owner's exclusive purple OWNER badge.
- Owner badge changes are enforced server-side against the authenticated account's `role = 'owner'`; an admin cannot assign the owner badge to another account.
- Badge changes are written to `audit_logs`.
- Kept the existing verification categories (`individual`, `creator`, `business`, `organization`, `public_figure`, `none`) in the admin user manager.
- Added follower totals to the admin user table and ensure the current owner account appears in the returned user list.
- Added owner-only synthetic test followers in batches of 1, 5, 10, 25, 50, or 100, with a maximum of 500.
- Test followers are synthetic accounts with random unusable passwords, explicit `is_test_account = 1`, and `searchable = 0`; they are not presented as real people and do not appear in discovery/search.
- Added a one-click cleanup endpoint that deletes only the synthetic test follower accounts following the authenticated owner. Foreign-key cascades clean up their follow rows and related records.
- Test follower creation and deletion are transactional and audited.

## New database field
`users.is_test_account INTEGER NOT NULL DEFAULT 0` is added idempotently for existing databases and included in the fresh-install schema. Existing users default to `0`.

## New API endpoints
- `POST /api/admin/owner-badge` — owner only; `{ "enabled": true|false }`.
- `GET /api/admin/test-followers` — owner only; returns the synthetic follower count.
- `POST /api/admin/test-followers` — owner only; `{ "count": 1..100 }`.
- `DELETE /api/admin/test-followers` — owner only; removes only test followers created for the current owner.

All test-follower endpoints require an authenticated strict administrator and independently check `role = 'owner'` on the server.

## Verification performed
- TypeScript/TSX transpile syntax checks passed for the modified admin route, database module, and AdminPage component.
- SQLite integrity check passed on the included project database.
- Verified the new database field and follower-count query against SQLite.
- Full application build and HTTP integration tests were not run because project dependencies are not installed in this working copy.
