# ParentConnect AI — Roadmap

This roadmap is an evidence-based sequence inferred from the current code and documented gaps. It has no committed dates or owners.

The latest local verification baseline is in `docs/FINAL_VERIFICATION_REPORT.md`; the older Phase 2 audit is marked as historical.

## 1. Close the production-readiness verification gap

- Configure a non-production Firebase/Auth/Firestore environment and Gemini credentials, then verify sign-in, role-specific workflows, authorized data access, assistant streaming/grounding, and provider failure handling end to end.
- Complete a route-by-route browser smoke test for parent, teacher, and admin flows.

## 2. Complete security and privacy operations

- Review and remediate the dependency advisories noted in the latest status record; keep Firebase and React Router upgrades deliberate and regression-tested.
- Define student-data retention, deletion, backup, consent/notice, regional processing, and incident-response policies.
- Add and verify CSP and other security headers, HTTPS-only ingress, production CORS allowlists, secret handling/rotation, IAM scope, and monitoring/alerts.
- Review authorization across all API routes and rules, including cross-school and role boundaries, using a repeatable integration test matrix.

## 3. Finish admin and family/staff workflow quality

- Admin class editing and exam schedule editing/cancellation are implemented with same-school checks; exam cancellation is confirmed and removed from parent/staff and assistant results. Admins can review school-scoped notification activity. Teacher announcements are limited to active assigned classes; admins may target the full school or selected classes. Parents and assigned teachers can exchange private messages through live-relationship-checked API routes. Teacher attendance editing loads the selected date before updating it. Main admin lists have client-side search and pagination within bounded API results. Add domain-specific filters and server cursor pagination for growth; remaining destructive workflows still need review.
- Review loading, empty, validation, and error states across all role workflows; finish missing interaction details against product requirements.
- Complete route-by-route keyboard, semantic-label, screen-reader, and responsive/mobile verification; remediate any findings. Local focus, contrast, target-size, reduced-motion, and mobile navigation improvements are already implemented.

## 4. Prepare for multi-instance and larger-school operation

- Move request/chat limiting to a shared gateway or distributed store and add user/model quotas.
- Move announcement fan-out to a durable queue with retries, idempotency, dead-letter handling, and recipient bounds.
- Replace bounded full scans where growth requires it with cursor pagination and suitable indexes; add managed/vector retrieval indexing and retrieval-quality evaluation.
- Load-test critical API and realtime workflows and set operational budgets/alerts.

## 5. Release and operate

- Establish staging and production environments with trusted identity provisioning, Firebase rules/index deployment, secrets, backups, and monitoring.
- Use a GitHub workflow that supports repository creation and push to create the requested public repository without an initial README, then publish the reviewed local project. The user has authorized this; the current connector does not expose the required create-repository operation.
- Deploy frontend and API only after the previous gates pass; verify health, auth, school isolation, and rollback procedure in the deployed environment.
- Maintain a release checklist and update `PROJECT_STATUS.md` and verification records after each release.
