# AfriConnect Verification System Update

This update is layered onto the existing AfriConnect project and retains the owner badge and owner-only test-follower tools from the previous update.

## User application flow
- A signed-in user opens **Verification** from the main navigation.
- The user selects Individual, Creator, Business, Organization, or Public Figure verification.
- The form collects legal/registered name, country, relevant details, a public profile/website, a written explanation, independent HTTPS evidence links, and optional supporting files.
- Evidence uploads accept PDF, JPG, PNG, and WebP up to 10 MB each (maximum five files per application).
- Evidence files are stored in `private-verification/`, not the public `/uploads` directory. Downloads require authentication and are limited to the applicant or an admin/owner.
- A user can have one active application at a time. They can withdraw a pending application, or respond when an administrator requests more information.

## Admin review flow
- Admins and the platform owner can filter applications by pending, more information required, approved, rejected, withdrawn, or all.
- Reviewers can approve, reject, or request more information, with a required explanatory note for non-approval decisions.
- Approval assigns the requested verification type to the applicant's account.
- Rejection does not grant a badge. Approved verification can be revoked; the platform owner badge is protected from this workflow.
- Decisions create audit-log entries and notify the applicant.

## API routes
- `GET /api/verification/applications/mine`
- `POST /api/verification/applications`
- `POST /api/verification/applications/:id/respond`
- `POST /api/verification/applications/:id/withdraw`
- `POST /api/verification-documents` (private authenticated upload)
- `GET /api/verification-documents/:file` (private authorized download)
- `GET /api/admin/verification-applications?status=pending`
- `POST /api/admin/verification-applications/:id/review`
- `POST /api/admin/verification-applications/:id/revoke`

## Badge placement
Verified status and the protected owner badge are displayed on profiles, feed posts and comments, global-search people and post results, and direct-message headers/messages.

## Security notes
- User application endpoints require authentication and bind all application operations to the signed-in user.
- Review and revocation endpoints require strict admin/owner authorization on the server.
- Uploaded documents are not publicly served. The file retrieval endpoint checks that the file is attached to an application and that the requester is the applicant or an admin/owner.
- Verification is a manual review decision. Follower count is not used as an automatic verification rule.
- Existing owner badge and synthetic test-follower tools remain owner-only.

## Database
`verification_applications` is created idempotently during database initialization. Existing databases receive the table automatically on the next backend start; no manual SQL migration is required.

## Validation performed
- TypeScript/TSX transpile syntax checks passed for all changed TypeScript files.
- A fresh SQLite database was initialized through the project's database initializer; the verification table and test-account migration were present, and `PRAGMA integrity_check` returned `ok`.
- Full dependency-backed frontend/backend builds and HTTP integration tests were not run in this environment because project dependencies are not installed in the working copy. Run `npm install` followed by the project build/test scripts in your development environment before production deployment.
