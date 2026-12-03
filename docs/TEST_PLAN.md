# ParentConnect AI test plan

## Automated checks

From `frontend/`:

- `npm.cmd run lint` — ESLint, zero warnings allowed.
- `npm.cmd test -- --reporter=dot` — Vitest application/component tests.
- `npm.cmd run test:rules -- --reporter=dot` — Firestore rules tests; requires Firebase Firestore emulator at `127.0.0.1:8080`.
- `npm.cmd run build` — strict TypeScript project build and Vite production bundle.

From `backend/`:

- `venv\Scripts\python.exe -m pytest -q`
- `venv\Scripts\python.exe -m compileall -q app scripts tests`
- `venv\Scripts\python.exe -c "from app.main import app; print(len(app.openapi()['paths']))"`
- Run Uvicorn and request `/api/v1/health` when validating local startup/provider readiness.
- Backend tests verify production startup rejects missing Firebase/Gemini configuration, insecure CORS origins, and an unavailable configured credentials file.

## Authorization/security coverage

Existing backend tests cover missing/invalid token rejection, role/profile claim mismatch, parent cross-child denial, teacher unassigned-student denial, admin parent-student and teacher-class relationship updates (including cross-school denial), payload validation, and safe Gemini failure behavior. Add/retain tests for cross-school access, admin-only mutation, notification/conversation ownership, prompt injection, provider timeout, and request limiting. Firestore emulator tests cover client-side rules and must be run with the emulator available.

Frontend tests cover the primary admin list search/page behavior, notification activity, teacher announcement class targeting, schedule editing, and confirmation cancellation/acceptance for account status changes, announcement archiving, exam schedule cancellation, knowledge deletion, and saved-chat deletion. Backend tests cover admin school-scoped notification review, owner-only notification updates, active same-school exam/announcement classes, teacher class scoping, cross-school edit denial, live parent/teacher announcement visibility, audited soft cancellation, and hiding cancelled schedules from staff/assistant reads.

## Integration checks

When credentials are configured, verify Firebase Auth + Firestore connectivity, Gemini model connectivity and grounded responses, actual frontend/API authentication, role-specific reads/writes, and Firestore emulator rules. Do not infer integration success from compilation or mock tests.

## Reporting

Record exact command, exit status, summary, and blockers in `IMPLEMENTATION_STATUS.md` and `FINAL_VERIFICATION_REPORT.md`. Distinguish PASS, FAIL, and BLOCKED.


## Latest local verification ? 2026-12-04

- Frontend: lint PASS; 7 files / 31 tests PASS; production build PASS. Communication UI coverage verifies the user-facing messaging flow; staff attendance tests verify saved selected-date state and submit behavior.
- Backend: 66 pytest cases PASS; Python compilation PASS; OpenAPI import PASS (28 paths). Communication cases cover linked parent send/read, unlinked parent denial, assigned-teacher eligibility/reply, unassigned-teacher exclusion, and admin denial. Attendance coverage includes date filtering and batched reads.
- Firestore Rules: 6 emulator tests PASS, including denial of client reads/writes to communication thread/message data.
- Live Firebase Auth/Firestore, Gemini/RAG quality and Tamil/English provider responses, hosting, end-to-end browser workflows, and production smoke tests remain BLOCKED pending credentials/account access. Do not report emulator or mocked tests as live integration success.
