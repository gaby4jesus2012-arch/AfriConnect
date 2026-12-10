# AfriConnect

## Start AfriConnect on Windows

1. Install Node.js 22 or newer.
2. Open PowerShell in the AfriConnect folder.
3. Run `npm install`.
4. Copy `backend/.env.example` to `backend/.env`. Keep this file private.
5. Start the app with `npm run dev`.
6. Open the local website shown in the terminal (normally `http://localhost:5173`).

## FIRO

FIRO is configured privately by the AfriConnect server. The browser does not receive the AI service address, model name, or provider configuration. For local development, the private server settings in `backend/.env` must point to an AI service running on the same computer as the backend, and the selected model must be available there. Start that service before testing FIRO.

When the AI service is unavailable, FIRO displays a friendly message instead of technical diagnostics. A live AI response cannot be guaranteed until the server-side AI service is running and the configured model is available.

## Voice and video calls

Direct and group chats support voice and video calls with up to 8 people total. Group calls use peer-to-peer WebRTC mesh connections, so each participant sends media directly to the other participants. Calls need microphone/camera permission and a secure browser context (HTTPS, or localhost during development). AfriConnect uses STUN for direct connections by default; some NATs and firewalls require a TURN relay. Configure `AFRICONNECT_TURN_URL` and `AFRICONNECT_TURN_SHARED_SECRET` in the private backend `.env` using a TURN server with Coturn REST-style time-limited credentials. The shared secret stays on the server; short-lived TURN credentials are returned only to an authenticated user.

## Friends and AfriConnect IDs

Each account receives a permanent, unique 8-character AfriConnect ID. Users can send friend requests or start a direct chat by entering another person's ID. ID-based messaging and calling still follow the recipient's privacy settings. Group chats and calls are limited to 8 people, including the person who creates or starts them.

## Build and tests

- `npm run build` builds the backend and frontend.
- `npm run test:backend` runs backend tests.

The frontend proxies API, uploads and live connections to the backend on port 4000 during development.

## Project data and privacy

- Local database files are stored in `backend/data/`. Back them up before replacing or migrating the project.
- Keep `.env` files, private keys, and database files out of shared archives.
- Do not put private AI service settings in frontend environment variables.
- External sign-in, payment, messaging and streaming services require their own valid server-side configuration.
