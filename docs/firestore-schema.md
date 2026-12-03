# Firestore data model

All school-owned documents include `schoolId`. Times are Firestore `Timestamp`; attendance date is ISO `YYYY-MM-DD`; monetary amounts should be integer minor units with an ISO currency code. IDs are stable document IDs where client relationships refer to them.

## `schools/{schoolId}`

```json
{"name":"North School","active":true,"createdAt":"Timestamp"}
```

## Identity collections: `users`, `parents`, `teachers`

`users/{uid}` is the canonical Firebase profile checked by the API. Role claims are provisioned only by trusted code.

```json
{"uid":"auth-uid","schoolId":"school_001","displayName":"A. Parent","email":"parent@example.org","role":"parent","studentIds":["student_123"],"classIds":["grade-6-a"],"active":true,"createdAt":"Timestamp","updatedAt":"Timestamp"}
```

`parents/{uid}` and `teachers/{uid}` are small role-specific views, maintained alongside `users/{uid}` for admin-facing workflows; they are not separate authentication authorities. `parents` stores `studentIds`; `teachers` stores assigned `classIds`/`studentIds`.

For teacher authorization, `users/{uid}.classIds` is the canonical assignment list. It is read from the server-managed user profile after token verification and cannot be changed from the browser. `classes/{classId}.teacherIds` and `students/{studentId}.teacherIds` are denormalized compatibility/display fields, not independent grants. Teacher access requires a class ID in the verified user profile, an active class document in the same school, and the student's primary `classId` to match that class. Class and student copies must be maintained when trusted assignment workflows run, but a stale copy cannot grant access.

## `students/{studentId}`

```json
{"studentId":"student_example","schoolId":"school_example","admissionNumber":"EXAMPLE-0000","name":"Example Student","classId":"class_example","classIds":["class_example"],"section":"A","dateOfBirth":"YYYY-MM-DD","parentIds":["parent_example"],"teacherIds":["teacher_example"],"profilePhoto":null,"status":"active","createdAt":"Timestamp","updatedAt":"Timestamp"}
```

Do not put DOB, photos, or sensitive identifiers into AI context. Backend endpoints recheck parent ownership or the canonical teacher class assignment for each student record request.

## `classes/{classId}`

```json
{"schoolId":"school_001","name":"6 A","grade":"Grade 6","section":"A","teacherIds":["teacher-uid"],"active":true}
```

## `attendance/{recordId}`

```json
{"schoolId":"school_001","studentId":"student_123","date":"2026-10-05","status":"present","subject":null,"markedBy":"teacher-uid","updatedAt":"Timestamp"}
```

The API upserts on a deterministic hash of student/date/subject, making repeated attendance submission idempotent.

## `marks/{markId}`

```json
{"schoolId":"school_001","studentId":"student_123","examId":"term-2-2026","subject":"Mathematics","marksObtained":88,"maximumMarks":100,"grade":"A","teacherId":"teacher-uid","updatedAt":"Timestamp"}
```

The API enforces `0 <= marksObtained <= maximumMarks`.

## `announcements/{announcementId}` and `users/{uid}/announcementInbox/{announcementId}`

The school announcement carries audience and class targeting. The trusted API fans a compact copy into each intended user's inbox so realtime clients can query only their own rows without leaking another class's notice.

```json
{"schoolId":"school_001","title":"Term 2 examinations","content":"Examinations begin on ...","category":"exam","priority":"important","targetAudience":["parent","teacher"],"classIds":["grade-6-a"],"status":"published","publishedAt":"Timestamp","expiresAt":null,"createdBy":"admin-uid"}
```

Inbox copies include announcement ID, title/content, category, priority, published timestamp, `read`, and `schoolId`.

## `examSchedules/{examId}`

```json
{"schoolId":"school_001","title":"Term 2 Assessment","subject":"Mathematics","startsAt":"Timestamp","room":"Main Hall","syllabus":"Units 1–4","classIds":["grade-6-a"],"createdBy":"teacher-uid","status":"scheduled","createdAt":"Timestamp","updatedAt":"Timestamp"}
```

Admin cancellation sets `status` to `cancelled` rather than deleting the record. Parent/teacher schedule reads and assistant retrieval omit cancelled schedules; admins can review them.

## `schoolKnowledge/{documentId}`

```json
{"schoolId":"school_001","title":"Fee payment dates","content":"Term fees are due by ...","category":"fees","source":null,"language":"en","tags":["fees"],"allowedRoles":["parent","teacher","admin"],"status":"published","effectiveFrom":"Timestamp","effectiveUntil":null,"embedding":[0.012,-0.023],"embeddingModel":"gemini-embedding-001","createdBy":"admin-uid","updatedAt":"Timestamp"}
```

The production embedding contains 768 numbers. The abbreviated vector is illustrative. Current bounded retrieval scans up to `KNOWLEDGE_QUERY_LIMIT` school-published chunks and performs lexical plus cosine ranking. Exclude expired and not-yet-effective documents.

## `aiConversations/{conversationId}/messages/{messageId}`

Conversation metadata stores `schoolId`, `userId`, role, title, timestamps and count. Message documents store `role`, `content`, source IDs and created timestamp. Messages contain user-entered content because saved history is an explicit product feature; they are owner-only and subject to retention/deletion policy.

## `communications/{threadId}/messages/{messageId}`

Parent-teacher threads are keyed by a server-derived hash of the school, student, parent, and teacher IDs. Thread metadata contains `schoolId`, `studentId`, `parentId`, `teacherId`, `participants`, `messageCount`, `lastSenderUid`, and timestamps. Message rows contain `schoolId`, `senderUid`, `recipientUid`, `body`, and `createdAt`. These private records are read and written only through authenticated FastAPI endpoints, which recheck the current linked-parent and assigned-teacher relationship. Firestore client rules deny direct access, and notification/audit rows contain no message body.

## `aiQueryLogs/{logId}`

```json
{"schoolId":"school_001","uid":"auth-uid","role":"parent","conversationId":"client-generated-id","questionLength":22,"sourceIds":["knowledge_doc_1"],"model":"gemini-3.8-flash","language":"en","status":"completed","latencyMs":842,"createdAt":"Timestamp"}
```

No raw question/answer or student fields are written into query logs. Token usage can be added when the selected Gemini stream exposes it reliably.

## `notifications/{notificationId}`

```json
{"schoolId":"school_001","userId":"auth-uid","type":"ANNOUNCEMENT","title":"Term 2 examinations","body":"Examinations begin ...","resourceId":"notice-id","read":false,"createdAt":"Timestamp","readAt":null}
```

## `auditLogs/{logId}`

```json
{"schoolId":"school_001","actorId":"admin-uid","actorRole":"admin","action":"announcement.published","resource":"announcements","resourceId":"notice-id","timestamp":"Timestamp"}
```

Audit records contain action metadata only, never old/new sensitive field values.

## Rules and indexes

`firestore.rules` defaults to deny. Parent student/attendance/marks reads require both the matching `schoolId` and a parent UID in the student's `parentIds`. Teacher reads require the trusted `users/{uid}.classIds` assignment, a same-school active class, and the student's primary `classId`; the `teacherIds` copies are not authorization grants. Parent student roster queries must constrain by `schoolId` and `parentIds`; teacher roster queries must constrain by `schoolId` and `classId`. Firestore rules are not result filters: a query that could return an unauthorized document is denied as a whole.

Client access is read-only for school records, including attendance and marks. Client attendance/marks writes are denied for every role and must go through the FastAPI endpoints, which perform ownership/assignment and school checks before using the Admin SDK. Role/profile, classes, students, announcements, AI conversations, parent-teacher communications, AI logs, and audit log writes are similarly server-only; direct communication reads are also denied. Own notifications permit only `read`/`readAt` updates. School knowledge reads require matching school, `published` status, and the caller's role in `allowedRoles`. The Admin SDK bypasses Rules, so backend authorization remains mandatory. `firestore.indexes.json` contains the composite indexes for these constrained reads.

The actual rules test suite uses `firebase.rules-test.json`, binds Firestore to `127.0.0.1:8080`, disables the optional Emulator UI, and is run with a `demo-` project ID. Example (PowerShell from the repository root):

```powershell
$env:FIREBASE_CLI_DISABLE_UPDATE_CHECK = '1'
$env:FIREBASE_CLI_DISABLE_ANALYTICS = '1'
$env:FIREBASE_EMULATORS_PATH = (Join-Path (Get-Location) '.firebase\emulators')
.\frontend\node_modules\.bin\firebase.cmd emulators:exec --config firebase.rules-test.json --project demo-parentconnect-rules-test --only firestore "npm.cmd --prefix frontend run test:rules -- --reporter=dot"
```
