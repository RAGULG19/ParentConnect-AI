# ParentConnect AI — TODO

Prioritized work inferred from the current implementation and its existing audit documents. Items are open unless explicitly marked otherwise; historical verification should be rerun before release.

## P0 — Before connecting real student data

- [ ] Configure an isolated staging Firebase project, Firebase Auth, Firestore, Gemini, frontend public configuration, and backend secrets/identity.
- [x] Run frontend lint/tests/build, backend pytest/compile/OpenAPI, and Firestore Rules emulator checks; results are recorded in `docs/IMPLEMENTATION_STATUS.md` (2026-12-04).
- [x] Validate required production Firebase/Gemini/CORS configuration at startup and point Render at its Firebase Admin secret file; the service-account secret still must be configured in Render.
- [ ] Verify end-to-end sign-in and parent, teacher, and admin flows with representative test accounts, including cross-school and unauthorized-record denial.
- [ ] Verify Gemini streaming, retrieval/source quality, timeout/provider failure behavior, Tamil and English handling, and conversation ownership with configured credentials.
- [x] Reconcile current status/verification/limitations/product-requirements docs with the fresh 6/6 Rules emulator run. Historical `docs/phase2-audit.md` remains explicitly dated and contains older environment claims.
- [x] Mark `docs/phase2-audit.md` as historical and point readers to the fresh verification report so its earlier environment results are not mistaken for current state.
- [x] Extend `.gitignore` to exclude environment files, service-account keys, Firebase CLI local state, and generated build artifacts while retaining `.env.example` templates.
- [x] Implement the teacher “My classes” route with assigned class metadata, rosters, loading/error/retry states, and component tests.
- [x] Connect teacher mark editing to the existing authorized `PUT /marks/{mark_id}` endpoint and cover the interaction with a frontend regression test.
- [x] Split the parent dashboard, staff workspace, and AI drawer into on-demand frontend chunks; remove the duplicate Firebase static/dynamic import warning.
- [x] Add a frontend test verifying sign-in form credentials are passed to the auth provider (Firebase provider integration remains unverified without credentials).
- [x] Connect the staff exam schedule page to the role-scoped `GET /exams` endpoint and test the displayed schedule data.
- [x] Add admin exam schedule editing and confirmed soft cancellation; require active same-school classes on create/edit and exclude cancelled schedules from parent/staff views and assistant retrieval.
- [x] Add an admin school-scoped notification activity page while keeping recipient read-state changes owner-only.
- [x] Add private parent-teacher messaging with active linked-student/assigned-teacher checks, authenticated API reads/writes, recipient notifications without message text, and content-free audit events.
- [x] Load saved selected-date attendance before editing; apply date filters in Firestore and batch teacher reads across assigned student IDs.
- [x] Restrict teacher announcements to active assigned classes and validate same-school class targets; retain schoolwide/selected-class publishing for admins.
- [x] Improve accessible contrast, focus visibility, mobile navigation focus management, reduced-motion support, touch targets, and text alternatives for chart/announcement cues.
- [x] Allow admins to update existing parent-student links and teacher-class assignments with server-side school validation, audit records, and regression tests.
- [x] Add admin student profile editing and active/inactive status changes with confirmation; validate class moves and linked parent/teacher accounts against active same-school records.
- [x] Require confirmation before account status changes, announcement archiving, and knowledge deletion; cover canceled and accepted actions in frontend tests.
- [x] Add client-side search and pagination to the main admin account, student, class, exam, announcement, knowledge, and log lists; test the student list search and page boundary.
- [ ] Complete security review for API authorization and Firestore Rules; validate deployed rules/indexes before any real student data.
- [ ] Decide and document retention/deletion, backups, consent/notice, regional processing, incident response, and least-privilege production identity.
- [ ] Add and verify CSP/security headers, HTTPS-only ingress, production CORS restrictions, secret rotation, and monitoring/alerts.

## P1 — Reliability and scale

- [ ] Replace process-local request/chat rate limiting with a shared limiter or API gateway; add per-user/model quotas.
- [ ] Replace inline announcement fan-out with a durable worker/queue, retries, idempotency, dead-letter handling, and bounded audiences.
- [ ] Add Firestore cursor pagination to growing list endpoints; replace bounded client-side paging as dataset sizes require and review bounded scans in analytics and retrieval.
- [ ] Plan managed/vector indexing and add retrieval-quality evaluation for larger knowledge corpora.
- [ ] Load-test key workflows and document capacity, failure recovery, backup restoration, and rollback procedures.

## P1 — Product and UX completeness

- [ ] Add domain-specific filters to admin lists and audit remaining list views; verify confirmation behavior for any remaining high-impact actions.
- [ ] Review all roles for complete loading, empty, validation, permission, and error states; compare against `docs/PRODUCT_REQUIREMENTS.md`.
- [ ] Complete route-by-route keyboard, semantic-label, screen-reader, color-vision, and text-zoom verification; remediate findings. Local focus, contrast, target-size, reduced-motion, and mobile-navigation improvements are implemented.
- [ ] Verify responsive/mobile behavior and complete route-by-route browser smoke tests for parent, teacher, and admin journeys.

## P2 — Maintenance and release

- [ ] Review and remediate the dependency advisories recorded in `docs/IMPLEMENTATION_STATUS.md`; rerun checks after upgrades.
- [ ] Continue reducing the initial frontend bundle (currently 772.39 kB minified; Vite's 500 kB warning remains).
- [ ] Re-run dependency advisory scanning when npm registry access is available; `npm.cmd audit --json` could not reach the audit endpoint in this environment.
- [ ] Address the recorded Starlette/httpx deprecation warning through a compatible dependency update.
- [ ] Establish staging/production release checklist and deployment verification for Vercel, Render, Firebase rules, and indexes.
- [ ] Execute the user-authorized GitHub publication for `RAGULG19/ParentConnect-AI`. The profile is readable, but the current connector has no create-repository operation, `gh` is not installed, and no local `.git` metadata exists. Resume when a repo-creation and push workflow is available; use the exact public visibility/description and review the file list before pushing.
- [ ] Keep the status, roadmap, and verification docs current after material changes and releases.

## Code-search notes

- No application-source `TODO`, `FIXME`, or `XXX` markers were found in `backend/app` or `frontend/src` during this scan. This list therefore tracks documented product, verification, and operational gaps rather than unfinished inline comments.
- `backend/app/services/knowledge.py` intentionally catches embedding failures and falls back to lexical retrieval; that `pass` is a fallback path, not an unimplemented feature.
