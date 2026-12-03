# ParentConnect AI architecture

## Audited implementation

- Frontend: React 18, TypeScript, Vite, Tailwind CSS, Framer Motion, Lucide, Recharts, Firebase Auth, and Firestore listeners.
- Backend: FastAPI, Pydantic Settings, Firebase Admin SDK, Google GenAI SDK, structured logging, request guard middleware, and pytest.
- Persistence: Firestore collections described in `firestore-schema.md`; browser rules default-deny writes and permit scoped reads; API uses Admin SDK and repeats authorization checks. Parent-teacher message threads are API-only and revalidate live links and assignments on every request.
- AI: bounded school knowledge retrieval with lexical/optional semantic ranking; role and effective-date filtering; authorized student record context; SSE chat; source IDs; privacy-minimal query metadata.
- Deployment: Firebase config, rules/indexes, Vercel-compatible Vite output, and generic ASGI hosting instructions are documented. No deployment was attempted.

## Request boundaries

Browser authentication supplies Firebase ID tokens. Protected API handlers verify the token and compare trusted claims with the active server-side user profile, then enforce role, school, parent-child, or teacher-class scope. Direct parent-teacher messages use a server-derived thread ID and recheck the current student/class relationship before reads or writes. Firestore Admin SDK bypasses client rules; API checks therefore remain essential. Browser Firestore listeners are separately constrained by `firestore.rules`.

## Reliability and scaling constraints

The current rate guard and announcement fan-out adapter are process-local. The latter is inline/idempotent for development; it is not a durable distributed queue. Knowledge retrieval scans a bounded school corpus and is intended for small deployments. Production scale requires shared rate limiting, durable queue/retries/dead-letter handling, retrieval indexing, monitoring, and operational controls.

## Runtime configuration

Backend settings are in `backend/.env.example`; frontend public Firebase settings and API base URL are in `frontend/.env.example`. Real backend Firebase/Gemini credentials and frontend Firebase web configuration are absent in this workspace. The API is designed to report degraded health when provider configuration is unavailable.

See `api.md`, `firestore-schema.md`, `security.md`, and `deployment.md` for details.
