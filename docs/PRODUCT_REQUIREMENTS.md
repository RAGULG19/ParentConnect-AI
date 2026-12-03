# ParentConnect AI product requirements

Last audited: 2026-12-04

## Product scope

Secure school-specific communication and student information for parent, teacher, and admin roles, with English/Tamil school-context assistance. Server authorization and school isolation are authoritative; frontend guards and Firestore rules are additional layers.

## Requirements checklist

- [x] React, TypeScript, Vite, Tailwind, Firebase Auth/Firestore client, FastAPI, Firebase Admin, Gemini SDK foundations are present.
- [x] Parent portal surfaces linked students, attendance, marks, exams, announcements, notifications, and assistant entry point.
- [x] Parents can message active teachers assigned to a currently linked child's active class; teachers can reply to that linked parent through a private, role-checked conversation.
- [x] Teacher attendance editing loads saved records for the selected date before writes and upserts edits by student/date.
- [x] Teacher/admin workspaces and API route groups exist for classes, students, academic records, announcements, users, knowledge, analytics, and audit metadata.
- [x] Admin can invite users and update existing parent-student links and teacher-class assignments with same-school server validation.
- [x] Admin can edit student profiles and activate/deactivate students; class moves and linked parent/teacher accounts are checked against active same-school records.
- [x] Admin can edit classes and exam schedules and soft-cancel schedules after confirmation; schedule class assignments must reference active classes in the same school.
- [x] Admin can review school-scoped notification delivery activity; recipients retain control of their own read state.
- [x] Teachers can publish announcements only to active assigned classes; admins can target selected classes or the whole school, with live audience checks when reading.
- [x] Main admin account, student, class, exam, announcement, knowledge, and log lists provide client-side search and pagination within the loaded API result bounds; account status changes, announcement archive, and knowledge deletion require confirmation.
- [ ] Add domain-specific filters and server cursor pagination for larger result sets; review remaining admin list views.
- [x] Backend token verification, profile/role/school checks, parent ownership, and teacher assignment checks exist.
- [x] Gemini assistant includes English/Tamil locale handling, role-filtered retrieval, source metadata, conversation history, and unavailable fallback.
- [x] Firestore rules, indexes, emulator seed utility, environment examples, and deployment notes exist.
- [x] Frontend production build, lint, and application tests pass; see implementation status for remaining warnings.
- [x] Current local verification includes admin schedule editing/cancellation coverage; cancelled schedules are omitted from parent/staff and assistant results.
- [x] Parent-teacher messages are API-only, with server-side live-link validation; Firestore client rules deny communication reads and writes.
- [x] Firestore rules/emulator behavior verified against a running local emulator (6 tests passed on 2026-12-04); deployed rules remain unverified.
- [ ] Firebase and Gemini provider integrations verified with configured credentials.
- [ ] Complete deployment preparation and final route/accessibility/security review verified.

## Scope notes

The existing implementation is being preserved and extended. No live school data or production credentials are present in the repository. Development seed data is emulator-only.
