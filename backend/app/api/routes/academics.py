import asyncio
import hashlib
from datetime import date, datetime, timezone
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query
from firebase_admin import firestore

from app.api.deps import current_user, parent_linked_active_class_ids, require_parent_student_access, require_roles, teacher_assigned_class_ids
from app.core.firebase import firestore_client
from app.schemas.auth import CurrentUser
from app.schemas.data import AttendanceInput, ExamInput, ExamPatch, MarkInput
from app.services.audit import record_audit

attendance_router = APIRouter(prefix="/attendance", tags=["attendance"])
marks_router = APIRouter(prefix="/marks", tags=["marks"])
exams_router = APIRouter(prefix="/exams", tags=["exams"])


def _read_student_records(collection: str, user: CurrentUser, student_id: str | None, limit: int,
                          from_date: str | None = None, to_date: str | None = None):
    db = firestore_client()
    def with_date_window(query):
        if collection == "attendance":
            if from_date:
                query = query.where("date", ">=", from_date)
            if to_date:
                query = query.where("date", "<=", to_date)
        return query

    if student_id:
        query = db.collection(collection).where("schoolId", "==", user.school_id).where("studentId", "==", student_id)
        return [row | {"id": snap.id} for snap in with_date_window(query).limit(limit).stream() if (row := snap.to_dict() or {})]
    if user.role == "teacher":
        student_ids = []
        for class_id in teacher_assigned_class_ids(db, user)[:20]:
            class_students = db.collection("students").where("schoolId", "==", user.school_id).where(
                "classId", "==", class_id
            ).limit(100).stream()
            student_ids.extend(snap.id for snap in class_students)
        student_ids = list(dict.fromkeys(student_ids))[:500]
        rows = []
        for start in range(0, len(student_ids), 30):
            query = db.collection(collection).where("schoolId", "==", user.school_id).where(
                "studentId", "in", student_ids[start:start + 30]
            )
            docs = with_date_window(query).limit(max(1, limit - len(rows))).stream()
            rows.extend({"id": item.id, **(item.to_dict() or {})} for item in docs)
            if len(rows) >= limit:
                break
        return rows[:limit]
    if user.role == "parent":
        student_ids = user.student_ids
        if not student_ids:
            # The linked student documents remain authoritative if a profile list was not synchronized.
            linked = db.collection("students").where("schoolId", "==", user.school_id).where("parentIds", "array_contains", user.uid).limit(20).stream()
            student_ids = [snap.id for snap in linked]
    else:
        query = with_date_window(db.collection(collection).where("schoolId", "==", user.school_id))
        return [row | {"id": snap.id} for snap in query.limit(limit).stream() if (row := snap.to_dict() or {})]
    rows = []
    for sid in student_ids[:20]:
        if user.role == "parent":
            snap = db.collection("students").document(sid).get()
            if not snap.exists or user.uid not in (snap.to_dict() or {}).get("parentIds", []):
                continue
        query = db.collection(collection).where("schoolId", "==", user.school_id).where("studentId", "==", sid)
        docs = with_date_window(query).limit(limit).stream()
        rows.extend({"id": item.id, **(item.to_dict() or {})} for item in docs)
    return rows[:limit]


@attendance_router.get("")
async def get_attendance(user: Annotated[CurrentUser, Depends(current_user)], student_id: str | None = None,
                         from_date: date | None = None, to_date: date | None = None,
                         limit: int = Query(200, ge=1, le=500)):
    if from_date and to_date and from_date > to_date:
        raise HTTPException(status_code=422, detail="from_date must be on or before to_date")
    if student_id:
        await require_parent_student_access(user, student_id)
    try:
        return await asyncio.to_thread(_read_student_records, "attendance", user, student_id, limit,
                                       from_date.isoformat() if from_date else None,
                                       to_date.isoformat() if to_date else None)
    except Exception as exc:
        if isinstance(exc, HTTPException): raise
        raise HTTPException(status_code=503, detail="Attendance is temporarily unavailable") from exc


@attendance_router.post("", status_code=201)
async def save_attendance(items: list[AttendanceInput], user: Annotated[CurrentUser, Depends(require_roles("admin", "teacher"))]):
    if not items or len(items) > 200: raise HTTPException(status_code=422, detail="Submit between 1 and 200 records")
    for item in items: await require_parent_student_access(user, item.student_id)
    def write():
        db = firestore_client(); batch = db.batch()
        for item in items:
            key = f"{item.student_id}|{item.date.isoformat()}|{item.subject or ''}"
            record_id = hashlib.sha256(key.encode()).hexdigest()
            batch.set(db.collection("attendance").document(record_id), {
                "schoolId": user.school_id, "studentId": item.student_id, "date": item.date.isoformat(),
                "status": item.status, "subject": item.subject, "markedBy": user.uid,
                "updatedAt": firestore.SERVER_TIMESTAMP,
            }, merge=True)
        batch.commit()
        record_audit(db, user, "attendance.updated", "attendance", f"{len(items)} records")
        return {"saved": len(items)}
    return await asyncio.to_thread(write)


@marks_router.get("")
async def get_marks(user: Annotated[CurrentUser, Depends(current_user)], student_id: str | None = None,
                    limit: int = Query(200, ge=1, le=500)):
    if student_id: await require_parent_student_access(user, student_id)
    try:
        return await asyncio.to_thread(_read_student_records, "marks", user, student_id, limit)
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=503, detail="Marks are temporarily unavailable") from exc


@marks_router.post("", status_code=201)
async def save_mark(item: MarkInput, user: Annotated[CurrentUser, Depends(require_roles("admin", "teacher"))]):
    await require_parent_student_access(user, item.student_id)
    def write():
        db = firestore_client(); ref = db.collection("marks").document()
        data = {"schoolId": user.school_id, "studentId": item.student_id, "examId": item.exam_id,
                "subject": item.subject, "marksObtained": item.marks_obtained,
                "maximumMarks": item.maximum_marks, "grade": item.grade, "teacherId": user.uid,
                "updatedAt": firestore.SERVER_TIMESTAMP}
        ref.set(data); record_audit(db, user, "marks.created", "marks", ref.id); return {"id": ref.id, "schoolId": user.school_id, "studentId": item.student_id,
                               "examId": item.exam_id, "subject": item.subject,
                               "marksObtained": item.marks_obtained, "maximumMarks": item.maximum_marks,
                               "grade": item.grade, "teacherId": user.uid}
    return await asyncio.to_thread(write)


@marks_router.put("/{mark_id}")
async def update_mark(mark_id: str, item: MarkInput,
                      user: Annotated[CurrentUser, Depends(require_roles("admin", "teacher"))]):
    def read():
        snapshot = firestore_client().collection("marks").document(mark_id).get()
        return snapshot.to_dict() if snapshot.exists else None

    existing = await asyncio.to_thread(read)
    if not existing or existing.get("schoolId") != user.school_id:
        raise HTTPException(status_code=404, detail="Mark not found")
    student_id = existing.get("studentId")
    if item.student_id != student_id:
        raise HTTPException(status_code=422, detail="A mark cannot be moved to another student")
    await require_parent_student_access(user, student_id)

    def write():
        db = firestore_client()
        ref = db.collection("marks").document(mark_id)
        changes = {"examId": item.exam_id, "subject": item.subject,
                   "marksObtained": item.marks_obtained, "maximumMarks": item.maximum_marks,
                   "grade": item.grade, "updatedBy": user.uid,
                   "updatedAt": firestore.SERVER_TIMESTAMP}
        ref.update(changes)
        record_audit(db, user, "marks.updated", "marks", mark_id)
        return {"id": mark_id, "schoolId": user.school_id, "studentId": student_id,
                **changes, "updatedAt": datetime.now(timezone.utc).isoformat()}

    return await asyncio.to_thread(write)


@exams_router.get("")
async def get_exams(user: Annotated[CurrentUser, Depends(current_user)], limit: int = Query(100, ge=1, le=200)):
    def read():
        db = firestore_client()
        docs = db.collection("examSchedules").where("schoolId", "==", user.school_id).limit(limit).stream()
        rows = [{"id": d.id, **(d.to_dict() or {})} for d in docs]
        if user.role != "admin":
            rows = [row for row in rows if row.get("status") != "cancelled"]
        if user.role == "parent":
            student_classes = set(parent_linked_active_class_ids(db, user))
            rows = [r for r in rows if not r.get("classIds") or student_classes.intersection(r["classIds"])]
        if user.role == "teacher":
            assigned = set(teacher_assigned_class_ids(db, user))
            rows = [r for r in rows if not r.get("classIds") or set(r["classIds"]) & assigned]
        return rows
    try:
        return await asyncio.to_thread(read)
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=503, detail="Exam schedules are temporarily unavailable") from exc


@exams_router.post("", status_code=201)
async def create_exam(item: ExamInput, user: Annotated[CurrentUser, Depends(require_roles("admin", "teacher"))]):
    if user.role == "teacher":
        if not item.class_ids:
            raise HTTPException(status_code=422, detail="Teachers must assign an exam schedule to at least one class")
        if not set(item.class_ids).issubset(set(user.class_ids)):
            raise HTTPException(status_code=403, detail="Exam includes an unassigned class")
    await _validate_exam_classes(item.class_ids, user)
    def write():
        db = firestore_client(); ref = db.collection("examSchedules").document()
        data = {"schoolId": user.school_id, "title": item.title, "subject": item.subject,
                "startsAt": item.starts_at, "room": item.room, "syllabus": item.syllabus,
                "classIds": item.class_ids, "createdBy": user.uid, "status": "scheduled",
                "createdAt": firestore.SERVER_TIMESTAMP}
        ref.set(data); record_audit(db, user, "exam.created", "examSchedules", ref.id); return {"id": ref.id, "schoolId": user.school_id, "title": item.title,
                               "subject": item.subject, "startsAt": item.starts_at, "room": item.room,
                               "syllabus": item.syllabus, "classIds": item.class_ids, "createdBy": user.uid,
                               "status": "scheduled"}
    return await asyncio.to_thread(write)


async def _validate_exam_classes(class_ids: list[str], user: CurrentUser) -> None:
    if not class_ids:
        return

    def check():
        db = firestore_client()
        for class_id in dict.fromkeys(class_ids):
            snapshot = db.collection("classes").document(class_id).get()
            data = snapshot.to_dict() if snapshot.exists else None
            if (not data or data.get("schoolId") != user.school_id
                    or data.get("active", True) is False):
                raise HTTPException(status_code=422, detail="Every exam class must be active and belong to this school")

    await asyncio.to_thread(check)


@exams_router.patch("/{exam_id}")
async def update_exam(exam_id: str, item: ExamPatch,
                      user: Annotated[CurrentUser, Depends(require_roles("admin"))]):
    changes = item.model_dump(exclude_unset=True, exclude_none=True)
    if not changes:
        raise HTTPException(status_code=422, detail="No exam changes provided")
    if "class_ids" in changes:
        await _validate_exam_classes(changes["class_ids"], user)
        changes["classIds"] = changes.pop("class_ids")
    if "starts_at" in changes:
        changes["startsAt"] = changes.pop("starts_at")

    def write():
        db = firestore_client()
        ref = db.collection("examSchedules").document(exam_id)
        snapshot = ref.get()
        data = snapshot.to_dict() if snapshot.exists else None
        if not data or data.get("schoolId") != user.school_id:
            raise HTTPException(status_code=404, detail="Exam schedule not found")
        if data.get("status") == "cancelled":
            raise HTTPException(status_code=409, detail="Cancelled schedules cannot be edited")
        changes["updatedAt"] = firestore.SERVER_TIMESTAMP
        ref.update(changes)
        record_audit(db, user, "exam.updated", "examSchedules", exam_id)
        updated = {key: value for key, value in changes.items() if key != "updatedAt"}
        return {"id": exam_id, **data, **updated}

    return await asyncio.to_thread(write)


@exams_router.delete("/{exam_id}", status_code=204)
async def cancel_exam(exam_id: str,
                      user: Annotated[CurrentUser, Depends(require_roles("admin"))]):
    def write():
        db = firestore_client()
        ref = db.collection("examSchedules").document(exam_id)
        snapshot = ref.get()
        data = snapshot.to_dict() if snapshot.exists else None
        if not data or data.get("schoolId") != user.school_id:
            raise HTTPException(status_code=404, detail="Exam schedule not found")
        ref.update({"status": "cancelled", "updatedAt": firestore.SERVER_TIMESTAMP})
        record_audit(db, user, "exam.cancelled", "examSchedules", exam_id)

    await asyncio.to_thread(write)
