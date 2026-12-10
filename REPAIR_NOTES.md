# AfriConnect Repair Notes (2026-11-29)

## Changes made
- System theme mode now reacts to OS light/dark preference changes while active.
- Marketplace country filtering is wired through the existing backend country query; All Africa remains the unfiltered option.
- Marketplace creation derives listing currency from the selected country on the server rather than accepting a client-supplied currency.
- Marketplace price validation rejects non-numeric and negative values.
- Profile edit now supports image upload previews for avatar and cover images and persists uploaded URLs using the existing profile API.
- Marketplace and business list views show useful empty states rather than blank areas.
- Interface-language choices that are not marked complete are disabled and labelled as incomplete; English is the only selectable complete language in this build.
- Two-factor authentication is clearly marked unavailable and the API no longer falsely enables a flag without a verification flow.
- FIRO has a server-side connection/model status endpoint and the chat landing view displays its status.
- FIRO streaming parser processes any trailing NDJSON content after the stream closes.
- Uploads are restricted to supported image, audio/video, and PDF MIME types; invalid types and oversized uploads return a client error.
- Preference saves now display feedback/error messages.

## Verification performed
- Original project archive copied to `original_backup.zip` outside the project before edits.
- Source archive contained 64 entries and was extracted without errors.
- SQLite database integrity check passed (`PRAGMA integrity_check` = `ok`); original database file was not modified.
- TypeScript transpilation syntax check passed for 42 TS/TSX files with 0 syntax diagnostics.
- `npm run build` and `npm run test:backend` could not run successfully because dependency installation timed out and the environment had incomplete `node_modules` (missing TypeScript type packages, Vite client types, and `tsx`). Attempts to install dependencies timed out. Therefore no claim of full runtime/build or integration-test verification is made.

## Remaining work / limitations
- Complete interface localization is not implemented; non-English options are disabled until translation dictionaries are complete.
- 2FA remains unavailable until an actual challenge, recovery, and verification flow is implemented.
- FIRO live responses require the local/server Ollama service and configured model to be available. Runtime chat was not testable here.
- The broader application audit (all buttons, routes, admin/support, media upload, and mobile runtime) remains partially unverified because dependencies could not be installed and the app could not be run.
