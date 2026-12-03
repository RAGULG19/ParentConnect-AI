# Security and privacy controls

## Implemented controls

- Verify Firebase ID-token signature, expiry and revocation; compare role/school claims with active server-managed profile documents.
- Check school scope and parent/teacher ownership on server endpoints. Frontend role routing is convenience only.
- Admin relationship updates validate linked students and assigned classes against the caller's school; trusted profile links, relationship fields, and denormalized display copies are updated together and audited.
- Firestore client rules are default deny, permit narrowly scoped read-only realtime subscriptions, and deny client writes to school records, role data, AI logs, and audit logs.
- Gemini credentials exist only in backend environment; frontend `.env` contains public Firebase web configuration.
- AI context is selected by school, role, effective dates, and parent-student links. Prompt content and chat history are treated as untrusted instructions.
- Raw user questions and AI answers are not copied to `aiQueryLogs`. User-visible conversation messages are persisted separately and are owner-scoped.
- API responses sanitize unhandled exceptions and validation errors. Request-size and per-IP rate guards are enabled.
- Request logs include generated/correlated request ID, authenticated user ID and role when available, route template, status, latency, and coarse error category. Request bodies and query strings are not logged.
- Sensitive user/student, attendance, marks, announcement, knowledge, and exam changes produce minimal audit records.
- Admin notification activity reads are limited to the verified administrator's school; read-state changes remain restricted to the notification owner.
- Announcement targets are checked against active classes in the caller's school; teachers are limited to active assigned classes, and parent/teacher reads recheck current links and assignments.
- Parent-teacher conversations are API-only. Every contact list, history read, and send rechecks the active same-school student/class relationship and canonical teacher assignment; admins cannot read message bodies. Notifications contain no message text, and audit events record only the conversation identifier.

## Deployment requirements

- Use workload identity/ADC on hosts that support it. For Render, keep the Firebase Admin credential file in Render Secret Files, scope its service account to required operations, and rotate it; never commit it or bake it into a build. Keep development credentials outside source control.
- Set Firebase custom claims only from trusted admin code. Changing role/school should revoke tokens and update the server profile. Never grant `admin` in client code.
- Deploy `firestore.rules` and `firestore.indexes.json`; validate queries against emulator rules. Server Admin SDK bypasses Rules, so maintain API-side checks.
- Replace the in-process rate limiter with a shared limiter/API gateway for multiple workers, add per-user/model quota, and configure abuse detection.
- The accepted `X-Request-ID` is constrained to a short alphanumeric/hyphen value; log correlation IDs are not authentication data.
- Set message/log retention periods, deletion behavior, parental notice/consent, regional processing requirements, backups, incident response, and school data agreements before live student data.
- Add CSRF/CSP/security headers, TLS-only ingress, secret rotation, dependency scanning, monitoring/alerts and a recovery drill.
- Review announcement fan-out thresholds and use a queue for large tenant audiences.

This project is an implementation foundation; a security review and emulator/production integration review remain required before processing real student data.

The repository `.gitignore` excludes environment files, service-account JSON, Firebase CLI local configuration, and generated build state. Review it before connecting source control; ignoring a file does not undo a credential that was committed previously.
