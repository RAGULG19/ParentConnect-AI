# ParentConnect AI known limitations

Updated: 2026-12-04

- No Firebase or Gemini credentials are configured. Live sign-in, Firestore reads/writes, provider-backed AI/RAG, and production health are unverified.
- Local verification passed on 2026-12-04: frontend lint, 31 frontend tests, production build, 66 backend tests, compile/OpenAPI checks (28 paths), and all 6 Firestore Rules emulator tests. React Router future-flag and Starlette/httpx deprecation warnings remain.
- No `.git` directory exists, so there is no local history to compare or preserve. GitHub profile read confirms the connected account is `RAGULG19`; the user authorized repository creation/push on 2026-12-04. The available connector exposes no create-repository operation and `gh` is absent, so no repository or push exists yet.
- Vercel/Render credentials and production configuration are absent. No deployment or production smoke test has been performed.
- The in-process rate guard is not shared across backend instances. Announcement fan-out is inline rather than a durable distributed queue.
- Knowledge retrieval scans a bounded Firestore corpus. Larger deployments need managed/vector indexing and retrieval evaluation.
- Main admin lists use client-side search/pagination within bounded API results. Domain-specific filters and server cursor pagination remain open.
- The initial production JavaScript is 772.39 kB minified (209.63 kB gzip), and Vite warns it exceeds the 500 kB chunk threshold. The CommunicationPage lazy chunk is 6.39 kB.
- Local accessibility improvements cover focus, contrast, touch targets, reduced motion, mobile navigation, and text alternatives. Full route-by-route keyboard, screen-reader, color-vision, text-zoom, browser, and mobile verification remains outstanding.
- Dependency vulnerability status is not current: npm audit previously could not retrieve the advisory database. CSP/security headers, retention/deletion, consent/notice, regional processing, incident response, monitoring, backup/recovery, and production identity scope need review before real student data is used.
