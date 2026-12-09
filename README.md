# Snap & Split

P0-first implementation of an AI-assisted bill-splitting mobile application.

## Workspace

- `apps/mobile`: Expo Router React Native application
- `apps/api`: NestJS REST API
- `AI_LOG.md`: implementation and verification log

## Backend setup

Requirements: Node.js 20.11+, MongoDB, and Redis. MongoDB stores users, bills, receipt records, assignment previews, and pending jobs. BullMQ uses Redis for workers; MongoDB-backed pending jobs are recovered when Redis returns.

```powershell
cd D:\download\splitWise
npm install
Copy-Item .env.example .env
npm run dev:api
```

Swagger: `http://localhost:3000/docs`

Set the JWT secrets before production. Add `GEMINI_API_KEY` and `GROQ_API_KEY` for receipt extraction and text assignments. `SARVAM_API_KEY` enables voice input. `GEMINI_MODEL` defaults to the stable `gemini-3.8-flash`; model names are configurable in `.env`.

## Mobile setup

```powershell
npm install
npm run dev:mobile
```

Set `EXPO_PUBLIC_API_URL` for the backend. Use a LAN address rather than `localhost` on physical devices.

## Brand and launch assets

- `brand-kit/` contains the editable logo, palette, and screenshot-caption draft. Expo icon and splash PNGs are generated with `node scripts/generate-brand-assets.js`.
- `apps/mobile/assets/sounds/` contains original generated WAV/MP3 UI sounds; app playback can be muted in a bill.
- `store-listing/listing.md` has English, Hindi, and Spanish draft copy.
- `landing/` is a responsive product page. Run it with `npm run dev:landing` and open `http://localhost:4173`.
- `promo/script.md` is the 30-second real-screen-recording shot list and voiceover.

Real device screenshots and a recorded MP4 are still pending. They are intentionally not mocked; capture them from the verified app before submission. The store listing also needs a verified support contact and privacy-policy URL.

## Status

- Implemented in source: password registration/login, short-lived JWT access tokens, rotating refresh tokens, guarded owner-only bill APIs, and mobile secure token storage.
- Implemented in source: private local receipt storage, image validation/compression, MongoDB receipt jobs, BullMQ processing/retries/recovery, status polling, manual item CRUD, and persistent upload/draft recovery.
- Implemented in source: validated Groq assignment previews with persisted expiry and explicit confirmation; ambiguity resolution requires item and participant selection.
- Implemented in source: Sarvam Saaras v4 transcription, typed fallback, paise-based deterministic calculations, discounts, tax, service charge, tip, reconciliation, breakdown, and native sharing.
- Implemented in source: per-participant settlement tracking after finalization, with original tap and settled sound effects and a persistent mute preference.
- Implemented: responsive landing page, English/Hindi/Spanish store-copy drafts, teal/amber brand kit and Expo icon/splash art, original sound assets, and promo-video script.
- Verification pending: the current API test run failed during test compilation (Nest ESM/CommonJS mismatch and missing `@nestjs/mongoose` declarations), so 0 test cases ran. The API manifest specifies Nest 11 while the lockfile still records Nest 12 and the removed Gemini SDK; dependency setup must be reconciled before rerunning. No build has been run.
- Landing page preview: HTTP 200 and no horizontal overflow at a 375 px viewport. Mobile native app and real provider flows remain unverified.
- Architecture still incomplete: the bill flow is a 772-line screen and has not been decomposed into the required small components/hooks. NativeWind, Zustand, and React Hook Form are not integrated.
- Not verified with external services: Gemini, Groq, Sarvam, MongoDB, Redis, and mobile-device camera/microphone flows. No credentials or real receipt images were provided.
- Production limitation: receipt files use private local filesystem storage; configure a private persistent volume or add a cloud object-storage adapter before multi-instance production deployment.

## Core flow status

- 1. Authentication and bills: implemented in source; untested.
- 2. Receipt upload, processing, editing: implemented in source; real extraction unverified.
- 3. Assignment preview, clarification, and confirmation: implemented in source; Groq unverified.
- 4. Sarvam voice with typed fallback: implemented in source; provider/device recording unverified.
- 5. Deterministic calculation and reconciliation: implemented in source; unit test suite not yet run.
- 6. Final per-person breakdown and native share: implemented in source; device behavior unverified.
- 7. Durable jobs, retry/recovery, local private storage, and drafts: implemented in source; Redis outage/recovery not yet tested.
- 8. Tests and launch verification: pending until feature work is complete; no external receipt dataset was supplied.

Supporting assessment assets: brand kit and app icons are created; sound assets and UI integration are implemented; English/Hindi/Spanish store-copy drafts and responsive landing page are present; promo storyboard is ready. Genuine app screenshots and the MP4 recording remain blocked on a real device session. These assets have not yet been reviewed or tested.

## API routes

- `POST /api/v1/auth/register`, `/login`, `/refresh`; authenticated `/me`, `/logout`
- `GET/POST /api/v1/bills`, `GET/PATCH /api/v1/bills/:id`, `POST /api/v1/bills/:id/calculate`
- `POST /api/v1/bills/:id/participants/:participantId/settled`
- `POST /api/v1/receipts/:billId/upload` (`Idempotency-Key` required)
- `GET /api/v1/receipts/jobs/:jobId`, `POST .../:jobId/retry`, authenticated image route at `.../:jobId/image`
- `POST /api/v1/receipts/:billId/assign/preview` then `/assign/confirm`
- `POST /api/v1/voice/transcribe`
