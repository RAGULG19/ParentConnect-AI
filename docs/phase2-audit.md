# Phase 2 implementation audit

Audit date: 2026-10-05. This report distinguishes source-code inspection from live integration verification. No Firebase, Gemini, or school account credentials were available in this workspace.

> Historical snapshot only. Its test counts and environment findings describe 2026-10-05 and are superseded by the current checks in [the final verification report](FINAL_VERIFICATION_REPORT.md) and [implementation status](IMPLEMENTATION_STATUS.md).

## Working components (locally verified)

- FastAPI imports, registers `/api/v1` routes, and generates OpenAPI without cloud credentials.
- Backend compiles and its existing 7 `unittest` cases pass. A local Uvicorn process returned HTTP 200 from `/api/v1/health`; service status was correctly `degraded` without Firebase/Gemini credentials.
- Firebase Auth token verification is server-side; the user profile's active status, role, and school are checked against token claims. Parent/teacher student access is checked in backend operations.
- Frontend Firebase configuration reads only public `VITE_FIREBASE_*` values. Gemini and Admin credentials are backend-only. Firebase sign-in and bearer-token API client code is present.
- Firestore Rules default-deny unmatched paths and restrict client writes. The Admin SDK paths repeat authorization checks because server SDK access bypasses Rules.
- Knowledge retrieval is bounded and filters by school and allowed role; student attendance and marks context is selected only from authenticated linked children. Chat is owner-scoped and the query log schema stores metadata rather than prompts.
- Frontend role portals, parent views, staff forms, Firestore subscriptions, notification list, AI conversation history, and chat streaming are present in source.

## Broken or absent verification

- Frontend dependencies were unavailable in the previous environment. `frontend/node_modules` and a lock file are absent; no successful Vite/TypeScript build has been recorded. Retry `npm install` in an environment with registry access, then run the build.
- Frontend lint and Vitest scripts/configuration and smoke tests have now been added, but cannot be run until npm registry dependencies install successfully.
- The original backend tests used `unittest`; `backend/requirements-dev.txt` now adds pytest as a development dependency so CI can run the requested pytest command.
- No Firebase Emulator authorization tests, signed-token role tests, Gemini integration tests, complete user-flow tests, accessibility audit, or load tests have been executed.
- Actual `/docs` and `/openapi.json` were not yet fetched over HTTP during the initial audit; OpenAPI generation in-process succeeded.

## Incomplete features / operational gaps

- Auth/RBAC and Firestore access are implemented but depend on trusted user documents and role/school claims being provisioned consistently.
- Gemini streaming is implemented, but API-key validation, retry/timeout behavior, quotas, and provider failure UX need automated verification.
- Parent and staff interfaces exist; profile editing, class/exam selectors in teacher forms, mark-by-exam workflows, confirmation prompts, mark-all-read, conversation regenerate, and several loading/error/empty cases need completion or explicit product decisions.
- Announcement delivery now uses a queue interface with an idempotent inline development adapter. The inline adapter still blocks the publish request; production needs a durable queue worker.
- Rate limiting is in-memory per worker and keyed by remote IP/path. It is not distributed or user-scoped.
- Several collection reads are capped but do not expose cursor pagination. Analytics performs bounded collection scans and is suitable only for small tenants.
- No production Firebase emulator project, staging project, school timezone, retention policy, or audience cap has been configured.

## Configuration required

- Backend `.env`: `FIREBASE_PROJECT_ID`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `GEMINI_EMBEDDING_MODEL`, and `CORS_ORIGINS`; Firebase Admin credentials via ADC/workload identity or local `GOOGLE_APPLICATION_CREDENTIALS` outside the repo.
- Frontend `.env.local`: public Firebase Web App values in `VITE_FIREBASE_*` plus `VITE_API_BASE_URL`.
- Trusted Firebase provisioning: user documents and matching custom claims (`role`, `school_id`), with parent/student and teacher/class links.
- Emulator tests: Firebase CLI and Auth/Firestore emulators, emulator host variables, and a `*-dev` project ID.

## Security concerns to resolve before live student data

- Deploy and test Firestore rules/indexes in the Emulator Suite; rules have not been compiler- or emulator-validated here.
- Confirm least-privilege service identity, secret rotation, TLS, CSP/security headers, CORS allowlist, retention/deletion, and school privacy/consent requirements.
- Replace in-process rate limiting with a shared gateway/Redis limiter and add per-user/model quotas.
- Move announcement fan-out to a durable queue with idempotent jobs and bounded recipients.
- Add audit/log retention and ensure operational logs never contain prompts, tokens, or student fields.
- Use stable record pagination and avoid analytics full scans as school sizes grow.

## Build and runtime findings

- Backend can start without credentials and exposes degraded health. Protected data routes require Firebase Admin credentials; assistant generation also requires `GEMINI_API_KEY`.
- The frontend build and lint remain unverified until npm dependencies can be installed. The absence of a lint script is a project configuration gap, not a passed lint check.
- The documented seed script is explicitly emulator-only and requires both emulator host variables and a `*-dev` project ID.
