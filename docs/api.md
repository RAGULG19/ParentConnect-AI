# API reference

Protected routes require `Authorization: Bearer <Firebase ID token>`. Role names in tokens and profiles are lowercase `admin`, `teacher`, and `parent`. All school records are restricted by `schoolId` from verified claims.

| Method | Route | Access | Purpose |
|---|---|---|---|
| GET | `/api/v1/health` | Public | Backend/Firebase/Firestore/Gemini readiness labels |
| GET | `/api/v1/me` | Signed-in | Verified role and school profile |
| GET / POST | `/api/v1/students` | School roles / admin | List linked or assigned students; create student |
| GET / PATCH / DELETE | `/api/v1/students/{id}` | Linked / admin | Read, update, or deactivate a student |
| GET / POST | `/api/v1/attendance` | School roles / teacher/admin | Read permitted attendance (optional `from_date`/`to_date` filters); bulk upsert (max 200) |
| GET / POST | `/api/v1/marks` | School roles / teacher/admin | Read permitted marks; validated create |
| PUT | `/api/v1/marks/{mark_id}` | Admin / assigned teacher | Update a mark without changing its student |
| GET / POST | `/api/v1/exams` | School roles / teacher/admin | List visible schedules; publish schedule with active same-school classes (teachers must select an assigned class) |
| PATCH | `/api/v1/exams/{exam_id}` | Admin | Edit a same-school schedule and validate its class assignments |
| DELETE | `/api/v1/exams/{exam_id}` | Admin | Soft-cancel a schedule; cancelled schedules are hidden from parents, teachers, and assistant retrieval |
| GET / POST / DELETE | `/api/v1/announcements` | School roles / teacher/admin | List visible items; publish to active same-school classes (teachers must select assigned classes; admins may publish schoolwide); archive (admin) |
| GET / POST / PUT / DELETE | `/api/v1/knowledge` | Role filtered / admin | Search/read, publish, update or delete RAG source |
| GET | `/api/v1/users?role=parent|teacher` | Admin | List school accounts |
| POST | `/api/v1/users` | Admin | Invite parent/teacher with Firebase password setup link |
| PATCH | `/api/v1/users/{uid}` | Admin | Enable/disable an account or update same-school parent-student / teacher-class assignments |
| GET | `/api/v1/notifications` | Signed-in; admin sees own school activity | List own notifications, or the admin's school-scoped delivery activity |
| PATCH | `/api/v1/notifications/{notification_id}/read` | Notification owner | Mark own notification as read |
| GET | `/api/v1/analytics` | Admin | Bounded, sampled school counts |
| GET | `/api/v1/analytics/ai-queries` | Admin | Latest privacy-minimal AI query metadata |
| GET | `/api/v1/analytics/audit-logs` | Admin | Latest school audit events |
| GET / PATCH / DELETE | `/api/v1/assistant/conversations` | Owner | List/rename/delete own conversations; nested message route reads history |
| POST | `/api/v1/assistant/chat` | Signed-in | Grounded, streamed SSE answer |
| GET | `/api/v1/communications` | Parent / teacher | List eligible school contacts and existing conversation summaries; admins cannot read private messages |
| GET | `/api/v1/communications/{thread_id}/messages` | Linked parent / assigned teacher | Read the latest 100 messages after rechecking the live relationship |
| POST | `/api/v1/communications/{thread_id}/messages` | Linked parent / assigned teacher | Send a validated message, create a neutral recipient notification, and audit the send without logging its body |

The chat body is `{ "question": "...", "conversation_id": "client-generated-id", "locale": "en" }`; use `ta` for Tamil. SSE events are `sources`, `token`, `done`, and `error`.

Student, attendance, marks, exam, announcement, knowledge, and invite inputs are Pydantic validated. Mark writes reject scores above their maximum. Exam schedule classes must exist, be active, and belong to the caller’s school; teachers must scope a schedule to at least one class assigned to them. Announcement targets must be active and in the caller’s school; teachers cannot publish schoolwide or target administrators. Announcement reads check current parent-child links and active teacher assignments. Teacher reads and writes require the student’s primary `classId` to be in the verified teacher profile’s `classIds` and the class document to be active and in the same school. A mark update cannot retarget a different student. Parent records require explicit student linkage.

Communication contacts are derived from active linked students and the canonical `users/{uid}.classIds` teacher assignment. Each message read or send repeats these checks, and the thread ID is derived server-side from the school/student/parent/teacher tuple. Message bodies are limited to 5,000 characters and are never copied into audit events or notifications. Attendance date windows are applied in the Firestore query before the result limit.
