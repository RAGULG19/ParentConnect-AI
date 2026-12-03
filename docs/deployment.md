# Local and production configuration

## Firebase project

1. Create a Firebase project; enable Email/Password sign-in and Cloud Firestore.
2. Create `schools/{schoolId}` and provision users through a trusted Firebase Admin workflow.
3. Store `users/{uid}` with `schoolId`, lowercase `role`, `active`, `studentIds`, and/or `classIds`.
4. Set custom claims `{ "role": "parent|teacher|admin", "school_id": "school-id" }`. Keep role changes server-side.
5. Deploy rules/indexes: `firebase deploy --only firestore:rules,firestore:indexes`.

For local real project development, use Google Application Default Credentials. Keep any local credential material outside this repository. For emulator development, start Firebase Auth/Firestore emulators from the project root and provide `FIREBASE_AUTH_EMULATOR_HOST`, `FIRESTORE_EMULATOR_HOST`, and a `*-dev` `FIREBASE_PROJECT_ID`.

## Gemini

Create a Gemini API key in Google AI Studio and put it in `backend/.env` as `GEMINI_API_KEY`. Set `GEMINI_MODEL` and `GEMINI_EMBEDDING_MODEL` there to approved stable model identifiers. Never add this key to `frontend/.env.local`.

## Local PowerShell

Backend from project root:

```powershell
cd "D:\DOCUMENTS\ParentConnect AI\backend"
py -3.11 -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env
# Set ADC in this shell if it is not configured already.
$env:GOOGLE_APPLICATION_CREDENTIALS = 'C:\secure\firebase-service-account.json'
uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

Frontend in another terminal:

```powershell
cd "D:\DOCUMENTS\ParentConnect AI\frontend"
npm install
Copy-Item .env.example .env.local
npm run dev
```

Health: `http://127.0.0.1:8000/api/v1/health`; API docs: `http://127.0.0.1:8000/docs`; Vite prints its development URL.

## Emulator seed

Run Firebase emulators with the root `firebase.json`, set project and emulator variables, then run `backend/scripts/seed_dev.py` from `backend`. It refuses to run unless the project ends with `-dev`, both emulator hosts are set, and `SEED_DEV_PASSWORD` is provided. Demo accounts share that development-only password. Never use it with a production Firebase project.

## Production deployment shape

- Serve the frontend as static assets over HTTPS and set only public Firebase web config in its build environment.
- The Render blueprint points `GOOGLE_APPLICATION_CREDENTIALS` at `/etc/secrets/firebase-service-account.json`. In the Render service settings, add a Secret File named `firebase-service-account.json` containing the Firebase Admin service-account JSON. Keep that file out of the repository and build artifacts. Other Google Cloud hosts should use workload identity where available.
- Set Render's `FIREBASE_PROJECT_ID`, `GEMINI_API_KEY`, and `CORS_ORIGINS` to the intended project, server-side model key, and explicit HTTPS frontend origin(s). Production startup rejects missing Firebase/Gemini settings, insecure or wildcard CORS origins, and a configured credential-file path that does not exist.
- Deploy FastAPI with a secret manager-backed Gemini key, fixed production CORS allowlist, and one or more Uvicorn workers.
- Add a shared Redis/API-gateway rate limiter before increasing worker count.
- Set Firestore indexes/rules, budget alerts, retention, backups and monitoring before connecting real student records.
