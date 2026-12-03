"""Seed the Firebase Auth and Firestore emulators with ParentConnect demo records."""
import os
import sys
from datetime import date, datetime, timedelta, timezone

import firebase_admin
from firebase_admin import auth, credentials, firestore


def main() -> None:
    project_id = os.getenv("FIREBASE_PROJECT_ID", "")
    password = os.getenv("SEED_DEV_PASSWORD", "")
    auth_emulator = os.getenv("FIREBASE_AUTH_EMULATOR_HOST", "")
    firestore_emulator = os.getenv("FIRESTORE_EMULATOR_HOST", "")
    if not project_id.endswith("-dev") or not auth_emulator or not firestore_emulator:
        sys.exit("Refusing to seed: set a *-dev project ID and both Firebase emulator host variables.")
    if len(password) < 12:
        sys.exit("Set SEED_DEV_PASSWORD to a development-only password of at least 12 characters.")
    app = firebase_admin.initialize_app(credentials.ApplicationDefault(), {"projectId": project_id})
    db = firestore.client(app=app)
    school_id = project_id
    db.collection("schools").document(school_id).set({"name": "ParentConnect Demo School", "active": True, "createdAt": firestore.SERVER_TIMESTAMP}, merge=True)

    accounts = {
        "admin": [("admin@parentconnect.test", "Demo Admin")],
        "teacher": [("teacher1@parentconnect.test", "Asha Teacher", ["class-6a"]), ("teacher2@parentconnect.test", "Arun Teacher", ["class-7a"])],
        "parent": [("parent1@parentconnect.test", "Meena Parent", ["student-001", "student-002"]), ("parent2@parentconnect.test", "Kumar Parent", ["student-003", "student-004"]), ("parent3@parentconnect.test", "Priya Parent", ["student-005"])],
    }
    user_ids: dict[str, str] = {}
    for role, rows in accounts.items():
        for row in rows:
            email, name = row[0], row[1]
            try:
                user = auth.get_user_by_email(email, app=app)
                user = auth.update_user(user.uid, password=password, display_name=name, disabled=False, app=app)
            except auth.UserNotFoundError:
                user = auth.create_user(email=email, password=password, display_name=name, app=app)
            auth.set_custom_user_claims(user.uid, {"role": role, "school_id": school_id}, app=app)
            user_ids[email] = user.uid
            profile = {"uid": user.uid, "schoolId": school_id, "displayName": name, "email": email,
                       "role": role, "active": True, "studentIds": row[2] if role == "parent" else [],
                       "classIds": row[2] if role == "teacher" else [], "updatedAt": firestore.SERVER_TIMESTAMP}
            db.collection("users").document(user.uid).set(profile, merge=True)
            if role in {"parent", "teacher"}:
                role_collection = "parents" if role == "parent" else "teachers"
                db.collection(role_collection).document(user.uid).set({"uid": user.uid, "schoolId": school_id,
                    "displayName": name, "studentIds": profile["studentIds"], "classIds": profile["classIds"], "active": True}, merge=True)

    p1, p2, p3 = (user_ids[f"parent{i}@parentconnect.test"] for i in range(1, 4))
    t1, t2 = user_ids["teacher1@parentconnect.test"], user_ids["teacher2@parentconnect.test"]
    for class_id, grade, teacher in (("class-6a", "Grade 6", t1), ("class-7a", "Grade 7", t2)):
        db.collection("classes").document(class_id).set({"schoolId": school_id, "name": class_id[-2:].upper(), "grade": grade, "teacherIds": [teacher], "active": True}, merge=True)
    family = [("student-001", "PC-001", "Isha Kumar", "class-6a", p1, t1), ("student-002", "PC-002", "Nila Kumar", "class-6a", p1, t1),
              ("student-003", "PC-003", "Ravi Kumar", "class-6a", p2, t1), ("student-004", "PC-004", "Anu Kumar", "class-7a", p2, t2),
              ("student-005", "PC-005", "Vikram Raj", "class-7a", p3, t2)]
    for sid, admission, name, class_id, parent, teacher in family:
        db.collection("students").document(sid).set({"studentId": sid, "schoolId": school_id, "admissionNumber": admission,
            "name": name, "classId": class_id, "classIds": [class_id], "section": class_id[-1].upper(),
            "dateOfBirth": "2014-06-15", "parentIds": [parent], "teacherIds": [teacher], "profilePhoto": None,
            "status": "active", "createdAt": firestore.SERVER_TIMESTAMP, "updatedAt": firestore.SERVER_TIMESTAMP}, merge=True)

    today = date.today()
    for sid, _, _, class_id, _, teacher in family:
        for offset in range(10):
            day = today - timedelta(days=offset)
            status = "absent" if offset == 4 and sid == "student-003" else "present"
            record_id = f"seed-{sid}-{day.isoformat()}"
            db.collection("attendance").document(record_id).set({"schoolId": school_id, "studentId": sid,
                "date": day.isoformat(), "status": status, "subject": None, "markedBy": teacher})
        for subject, score in (("Mathematics", 82), ("Science", 91), ("English", 76)):
            db.collection("marks").document(f"seed-{sid}-{subject.lower()}").set({"schoolId": school_id, "studentId": sid,
                "examId": "term-1-2026", "subject": subject, "marksObtained": score, "maximumMarks": 100,
                "grade": "A" if score >= 80 else "B", "teacherId": teacher})

    exams = [{"id": "exam-math-2026", "title": "Term 2 Assessment", "subject": "Mathematics", "days": 18, "classIds": ["class-6a", "class-7a"]},
             {"id": "exam-science-2026", "title": "Science Practical", "subject": "Science", "days": 25, "classIds": ["class-6a"]}]
    for exam in exams:
        db.collection("examSchedules").document(exam["id"]).set({"schoolId": school_id, "title": exam["title"], "subject": exam["subject"],
            "startsAt": datetime.now(timezone.utc) + timedelta(days=exam["days"]), "room": "Main Hall", "syllabus": "Units 1–4", "classIds": exam["classIds"]})

    announcements = [{"id": "notice-term-exams", "title": "Term 2 examinations", "content": "Term 2 examinations begin in the third week of this month.", "category": "exam", "priority": "important"},
                     {"id": "notice-holiday", "title": "School holiday", "content": "The school will be closed next Friday for the regional holiday.", "category": "holiday", "priority": "normal"},
                     {"id": "notice-fees", "title": "Fee payment reminder", "content": "Please review the term fee schedule in the school information centre.", "category": "fee", "priority": "normal"}]
    recipients = [p1, p2, p3, t1, t2, user_ids["admin@parentconnect.test"]]
    for notice in announcements:
        doc = {"schoolId": school_id, "title": notice["title"], "content": notice["content"], "category": notice["category"],
               "priority": notice["priority"], "targetAudience": ["parent", "teacher", "admin"], "classIds": [],
               "status": "published", "publishedAt": firestore.SERVER_TIMESTAMP, "createdBy": user_ids["admin@parentconnect.test"]}
        db.collection("announcements").document(notice["id"]).set(doc)
        for uid in recipients:
            db.collection("users").document(uid).collection("announcementInbox").document(notice["id"]).set({
                "schoolId": school_id, "announcementId": notice["id"], "title": notice["title"], "content": notice["content"],
                "category": notice["category"], "priority": notice["priority"], "publishedAt": firestore.SERVER_TIMESTAMP, "read": False})
            db.collection("notifications").document(f"seed-{uid}-{notice['id']}").set({"schoolId": school_id, "userId": uid,
                "type": "ANNOUNCEMENT", "title": notice["title"], "body": notice["content"], "resourceId": notice["id"], "read": False,
                "createdAt": firestore.SERVER_TIMESTAMP})

    knowledge = [
        ("kb-fees", "Term fee schedule", "fees", "Term 2 fees are due by 30 October. Contact the school office for the current fee notice and payment instructions."),
        ("kb-holidays", "School holiday calendar", "holidays", "The school is closed on the regional holiday next Friday. Confirm school calendar updates with the administration."),
        ("kb-attendance", "Attendance policy", "attendance", "Parents should report an absence to the school office before 9 AM on the day of absence."),
        ("kb-transport", "Transport contacts", "transport", "For route changes, contact the transport office during school hours."),
    ]
    for doc_id, title, category, content in knowledge:
        db.collection("schoolKnowledge").document(doc_id).set({"schoolId": school_id, "title": title, "content": content,
            "category": category, "language": "en", "tags": [category], "allowedRoles": ["parent", "teacher", "admin"],
            "status": "published", "createdBy": user_ids["admin@parentconnect.test"], "updatedAt": firestore.SERVER_TIMESTAMP}, merge=True)
    print("Development seed complete. Auth users share the password provided through SEED_DEV_PASSWORD.")
    print("Accounts: admin@parentconnect.test, teacher1/2@parentconnect.test, parent1/2/3@parentconnect.test")


if __name__ == "__main__":
    main()
