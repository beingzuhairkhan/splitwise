# Snap & Split AI Log

## 2026-12-09

### Task
- Inspected the workspace and assessment content before implementation.
- Initialized the architecture and execution checklist.

### Tool
- Copilot SDK coding assistant.
- Gemini, Groq, and Sarvam documentation references were consulted for provider planning.

### Prompt
- Implement the supplied Snap & Split assessment as a complete P0-first end-to-end application.

### AI output/issues
- The repository was empty.
- The attached brief was the only assessment artifact; separate deliverables 2-8 and real receipt image files were not present.
- No external provider keys or running MongoDB/Redis services were provided.

### Verification
- Confirmed the workspace directory has no existing source files.
- Confirmed Node.js, npm, and Git are available.

### Manual corrections
- Architecture and requirements were inferred only from the supplied assessment brief.
- External-provider success is explicitly left as "not yet verified" until keys and real services are available.

### Result
- Completed: repository inspection and architecture planning.
- Pending: implementation and real-service verification.

### Task
- Created an initial Expo + NestJS workspace, P0 bill and receipt APIs, and mobile receipt-to-summary screens.
- Added Zod receipt/assignment response schemas and deterministic paise-based reconciliation.

### Tool
- Copilot SDK coding assistant.
- Official provider documentation was used only for model/API planning; no live provider calls were made.

### Prompt
- Build a working P0-first vertical slice and document incomplete P1/P2 work honestly.

### AI output/issues
- Initial dependency installation used package versions not compatible with npm registry expectations and was interrupted at user request.
- The repository source was created, but no successful build, test, or live service verification could be claimed.

### Verification
- Reviewed workspace file structure and Git status.
- Dependency installation and build verification remain pending.

### Manual corrections
- Documented package installation as not completed.
- Preserved missing-provider, missing-MongoDB/Redis, and missing-real-receipt states as unverified.

### Result
- Completed: source implementation and initial documentation.
- Partial: tests and build were intentionally deferred until feature implementation is complete, per user instruction.
- Blocked: external AI verification and real receipt testing until credentials, services, and receipt images are available.

### Task
- Implemented the requested seven features in sequence: authentication, receipt processing/editor, preview/confirm assignments, durable queue recovery, voice, private storage/drafts, deterministic calculation/share.
- Reviewed official Sarvam Saaras v4 REST documentation and used its documented `/speech-to-text` endpoint, `api-subscription-key` header, and `saaras:v4` model.

### Tool
- Copilot SDK coding assistant; official Gemini, Groq, and Sarvam API documentation for implementation details.

### Prompt
- Complete all features first. Do not run tests or builds until the feature phase is done.

### AI output/issues
- No API credentials, MongoDB/Redis services, test receipt images, or mobile device were available for live verification.
- Local filesystem storage is private and development-ready; production cloud object storage remains a deployment limitation.

### Verification
- Source and call sites were inspected directly.
- Tests and builds have not been run during this feature phase, as requested.
- Provider models and requests have not been verified against live credentials.

### Manual corrections
- Added MongoDB recovery records for Redis-outage receipt processing.
- Added optimistic bill versions, owner authorization, server-persisted assignment previews, and strict confirmation validation.
- Preserved null extraction values rather than converting missing prices into zero.

### Result
- Feature implementation: completed in source, pending tests/build and live verification.

## Additional assessment deliverables

### Completed in source
- Added a teal/amber brand kit with editable SVG logo, palette/theme tokens, Expo app/adaptive icons, and splash image.
- Added responsive landing-page source and `npm run dev:landing`; no email signup or download links are represented as live.
- Added English, Hindi, and Spanish store-listing copy drafts.
- Generated original short tap and settlement sound effects as WAV and MP3, integrated sound playback and a persisted mute control, and added owner-controlled settlement status to finalized bill participants.
- Added a 30-second promo storyboard and voiceover script.

### Pending / not verified
- Real-device screenshots and the MP4 promo recording require a running app and real-screen capture; no fabricated screenshots or video were added.
- Brand rendering used local Sharp; sound synthesis used Python's standard library and local LAME.
- After the additional source work, `npm test --workspace apps/api` was attempted: 3 suites failed before test execution (0 tests ran). The installed Nest packages resolve as ESM while Jest is configured for CommonJS, and the installed `@nestjs/mongoose` package is missing its declaration file. The API manifest targets Nest 11 but the lockfile still records Nest 12 and the removed Gemini SDK. Per the instruction to leave package installation aside, dependencies and lockfile were not changed to work around the environment.
- The landing page returned HTTP 200 and rendered at a 375 px viewport with no horizontal overflow. Native app/device behavior and real provider calls remain unverified.
- No build or Expo export has been run; tests did not pass.
- The new sound playback, settlement API, landing-page rendering, store-copy character constraints, and generated assets still require validation in the testing phase.
- The mobile bill flow remains in a 772-line screen file and still needs the required component/hook decomposition. NativeWind, Zustand, and React Hook Form are also not integrated; these need a dependency/setup decision before the architecture requirement can be closed.

## 2026-12-10 - Text split assistant clarification

### Task
- Tightened the plain-language assignment flow so an instruction the AI cannot map to any item/person gets a direct clarification question, not an empty preview that appears successful.

### Tool
- Copilot SDK coding assistant; repository source and focused existing tests were inspected directly.
- Chose the existing Groq assignment preview/confirm flow to keep bill writes behind explicit user confirmation.

### Prompt summary
- Make the AI split assistant understand typed natural-language instructions and ask rather than guess when they are unclear.

### AI output/issues
- Existing flow already accepted typed instructions and provided structured ambiguity selection, but an instruction producing no assignments and no ambiguity could still be confirmed as an empty successful update.

### Manual changes
- Added a strict clarification-question field to the model response and persisted preview.
- Added a deterministic fallback question for empty/no-match instructions and rejected clarification-needed or empty previews at confirmation.
- Updated the mobile assistant label/reply and added a focused regression test.

### Verification
- `apps/api`: targeted `receipts.service.spec.ts` passed (3 tests); production TypeScript entry-point check passed.
- `apps/mobile`: `npx tsc --noEmit` passed.
- Full API `npm run build` remains blocked by a pre-existing compile error in `receipt-queue.service.spec.ts`: its service constructor call omits the required storage argument. This is unrelated to the split-assistant change and was left untouched.
