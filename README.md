# ParentConnect AI

ParentConnect AI is a school-family communication portal built with FastAPI, React/TypeScript, Firebase Authentication and Firestore, and Gemini. It includes parent dashboards, staff administration workflows, scoped live Firestore reads, and a grounded English/Tamil AI assistant.

Source repository: [RAGULG19/ParentConnect-AI](https://github.com/RAGULG19/ParentConnect-AI).

Project tracking: [current status](PROJECT_STATUS.md), [roadmap](ROADMAP.md), and [open work](TODO.md). The detailed local verification record is in [docs/IMPLEMENTATION_STATUS.md](docs/IMPLEMENTATION_STATUS.md); it distinguishes local emulator checks from live provider and deployment verification.

## What is implemented

- Verified Firebase ID tokens, server-side role and school checks, parent-to-student ownership checks, and trusted Admin SDK writes.
- Parent attendance, marks, exams, announcements, notifications, verified profile, and private messages with currently assigned teachers; teacher class workspaces, attendance/marks, assigned-class announcements, and private messages with linked parents; admin student profile/status, class, user, announcement, exam schedule edit/cancellation, notification activity, and knowledge workflows. Admins can publish schoolwide or class-targeted announcements. All three roles can open the school assistant.
- Account registration is invitation-based: a school administrator creates the parent/teacher account and shares its Firebase password-setup link. Public self-registration is disabled so accounts cannot assign themselves a school or role.
- Gemini streaming chat with hybrid retrieval over published school knowledge plus authorized live school records. Conversation ownership is enforced by the API. Query logs store metadata, not question or answer text.
- Firestore realtime listeners for school data and default-deny Firestore Rules for browser reads.
- API health checks, request-correlated structured logs, request-size and per-process rate guards, schema/index definitions, docs, and emulator-only development seed data.
- An announcement fan-out queue interface with an idempotent inline development adapter; production still needs a durable background queue.

The retrieval implementation scans a bounded set of Firestore knowledge documents and ranks them lexically and, when Gemini embeddings are configured, semantically. For a large corpus, use a managed vector index, background indexing, retention policies, distributed rate limiting, and load testing before production rollout. Admin SDK calls bypass Firestore Rules, so API authorization checks remain mandatory.

Parent-teacher messages are stored in `communications/{threadId}/messages/{messageId}` and are available only through the authenticated API. Contacts, reads, and sends recheck the current parent-student link, active same-school class, and trusted teacher assignment. Firestore client rules deny direct message reads and writes.

## Repository layout

```text
backend/app/api/routes/     Versioned FastAPI endpoints
backend/app/core/           Configuration and Firebase initialization
backend/app/services/       Gemini, retrieval, and audit services
backend/scripts/            Emulator-only seed utility
backend/tests/              Focused unittest coverage
frontend/src/app/           Auth provider and role router
frontend/src/features/      Dashboards, staff workflows, and AI chat
firestore.rules             Browser access policy
firestore.indexes.json      Composite index definitions
docs/                       Architecture, schema, API, security, deployment
```

## Local development

Prerequisites: Python 3.11+, Node.js 20+, npm, a Firebase project (Authentication and Firestore), and a Gemini API key for assistant responses. The API can start without cloud credentials; health reports unavailable services as degraded.

### Backend (PowerShell)

```powershell
cd backend
py -3.11 -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env
```

Set `FIREBASE_PROJECT_ID`, `GEMINI_API_KEY`, and `CORS_ORIGINS` in `backend/.env`. Configure Firebase Admin credentials with `GOOGLE_APPLICATION_CREDENTIALS` pointing to a service-account file kept outside the repository, or use Application Default Credentials. Then run:

```powershell
uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

Health: `http://127.0.0.1:8000/api/v1/health`. OpenAPI: `http://127.0.0.1:8000/docs`.

### Frontend (second PowerShell terminal)

```powershell
cd frontend
npm install
Copy-Item .env.example .env.local
npm run dev
```

Fill in the Firebase Web App values in `frontend/.env.local`. Set `VITE_API_BASE_URL=http://127.0.0.1:8000/api/v1`. Vite normally serves `http://localhost:5173`.

### Identity and data setup

Create users through a trusted provisioning workflow. The API verifies Firebase ID tokens and reads `role` (`parent`, `teacher`, or `admin`) and `school_id` custom claims; never accept role or school identity from a browser request body. Configure Firestore Rules and indexes before enabling browser realtime access. See [architecture](docs/architecture.md), [Firestore schema](docs/firestore-schema.md), [API](docs/api.md), [security](docs/security.md), and [deployment](docs/deployment.md).

Development-only seed data requires the Firebase Auth and Firestore emulators, a project ID ending in `-dev`, and `SEED_DEV_PASSWORD` of at least 12 characters:

```powershell
cd backend
$env:FIREBASE_AUTH_EMULATOR_HOST = '127.0.0.1:9099'
$env:FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080'
$env:FIREBASE_PROJECT_ID = 'parentconnect-dev'
$env:SEED_DEV_PASSWORD = 'local-only-password-change-me'
python scripts/seed_dev.py
```

Never point the seed script at a production project.

## Checks

From `frontend/`, run lint, unit tests, and the production build:

```powershell
npm.cmd run lint
npm.cmd test -- --reporter=dot
npm.cmd run build
```

Firestore rules tests require the Firestore emulator configured on `127.0.0.1:8080`:

```powershell
npm.cmd run test:rules -- --reporter=dot
```

Vercel SPA/build settings are in `vercel.json`; the Render FastAPI service blueprint is in `render.yaml`. These prepare deployment but do not deploy the application.

For Render, configure a `firebase-service-account.json` Secret File and the `FIREBASE_PROJECT_ID`, `GEMINI_API_KEY`, and HTTPS `CORS_ORIGINS` values in the service settings. Production startup validates the required project, Gemini, and CORS configuration. See [deployment setup](docs/deployment.md) for the secret-file path and host-specific identity guidance.

From `backend/`, install the development test dependency and run the backend tests and import/schema checks:

```powershell
pip install -r requirements-dev.txt
python -m pytest -q
python -m compileall app scripts tests
python -c "from app.main import app; print(len(app.openapi()['paths']))"
```

From `frontend/`, run `npm run build` after installing dependencies. The frontend build requires the npm dependencies and Firebase web configuration.
