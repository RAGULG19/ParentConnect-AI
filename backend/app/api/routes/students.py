import asyncio
from datetime import datetime, timezone
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query
from firebase_admin import firestore

from app.api.deps import current_user, require_parent_student_access, require_roles, teacher_assigned_class_ids
from app.core.firebase import firestore_client
from app.schemas.auth import CurrentUser
from app.schemas.data import StudentCreate, StudentPatch
from app.services.audit import record_audit

router = APIRouter(prefix="/students", tags=["students"])


def _student_doc(snapshot):
    return {"id": snapshot.id, **(snapshot.to_dict() or {})}


@router.get("")
async def list_students(user: Annotated[CurrentUser, Depends(current_user)], limit: int = Query(50, ge=1, le=100)):
    def read():
        db = firestore_client()
        if user.role == "teacher":
            rows = []
            for class_id in teacher_assigned_class_ids(db, user):
                docs = (db.collection("students").where("schoolId", "==", user.school_id)
                        .where("classId", "==", class_id).limit(limit).stream())
                rows.extend(_student_doc(doc) for doc in docs)
                if len(rows) >= limit:
                    break
            return list({row["id"]: row for row in rows}.values())[:limit]

        query = db.collection("students").where("schoolId", "==", user.school_id)
        if user.role == "parent": query = query.where("parentIds", "array_contains", user.uid)
        return [_student_doc(doc) for doc in query.limit(limit).stream()]
    return await asyncio.to_thread(read)


@router.get("/{student_id}")
async def get_student(student_id: str, user: Annotated[CurrentUser, Depends(current_user)]):
    student = await require_parent_student_access(user, student_id)
    return {"id": student_id, **student}


@router.post("", dependencies=[Depends(require_roles("admin"))], status_code=201)
async def create_student(payload: StudentCreate, user: Annotated[CurrentUser, Depends(current_user)]):
    def write():
        db = firestore_client()
        class_ref = db.collection("classes").document(payload.class_id)
        class_doc = class_ref.get()
        class_data = class_doc.to_dict() if class_doc.exists else None
        if (not class_data or class_data.get("schoolId") != user.school_id
                or class_data.get("active", True) is False):
            raise HTTPException(status_code=422, detail="Class must be active and belong to this school")
        duplicate = list(db.collection("students").where("schoolId", "==", user.school_id).where("admissionNumber", "==", payload.admission_number).limit(1).stream())
        if duplicate: raise HTTPException(status_code=409, detail="Admission number already exists")
        student_id = db.collection("students").document().id
        data = {"studentId": student_id, "schoolId": user.school_id, "admissionNumber": payload.admission_number,
                "name": payload.name, "classId": payload.class_id, "classIds": [payload.class_id],
                "section": payload.section, "dateOfBirth": payload.date_of_birth.isoformat() if payload.date_of_birth else None,
                "parentIds": payload.parent_ids, "teacherIds": payload.teacher_ids, "profilePhoto": payload.profile_photo,
                "status": "active", "createdAt": firestore.SERVER_TIMESTAMP, "updatedAt": firestore.SERVER_TIMESTAMP}
        for uid, role in [(uid, "parent") for uid in payload.parent_ids] + [(uid, "teacher") for uid in payload.teacher_ids]:
            account = db.collection("users").document(uid).get()
            account_data = account.to_dict() if account.exists else {}
            if account_data.get("schoolId") != user.school_id or str(account_data.get("role", "")).lower() != role:
                raise HTTPException(status_code=422, detail=f"Linked {role} account is invalid")
        db.collection("students").document(student_id).set(data)
        record_audit(db, user, "student.created", "students", student_id)
        return {"id": student_id, **data, "createdAt": datetime.now(timezone.utc).isoformat(), "updatedAt": datetime.now(timezone.utc).isoformat()}
    return await asyncio.to_thread(write)


@router.patch("/{student_id}")
async def update_student(student_id: str, payload: StudentPatch, user: Annotated[CurrentUser, Depends(require_roles("admin"))]):
    changes = payload.model_dump(exclude_unset=True)
    fields = {"name": "name", "class_id": "classId", "section": "section", "parent_ids": "parentIds",
              "teacher_ids": "teacherIds", "profile_photo": "profilePhoto", "status": "status"}
    data = {fields[key]: value for key, value in changes.items()}
    if not data:
        raise HTTPException(status_code=422, detail="No changes provided")
    def write():
        db = firestore_client()
        ref = db.collection("students").document(student_id)
        snap = ref.get()
        if not snap.exists or snap.to_dict().get("schoolId") != user.school_id:
            raise HTTPException(status_code=404, detail="Student not found")
        if "classId" in data:
            class_snap = db.collection("classes").document(data["classId"]).get()
            class_data = class_snap.to_dict() if class_snap.exists else None
            if (not class_data or class_data.get("schoolId") != user.school_id
                    or class_data.get("active", True) is False):
                raise HTTPException(status_code=422, detail="Class must be active and belong to this school")
            data["classIds"] = [data["classId"]]
        for field, expected_role in (("parentIds", "parent"), ("teacherIds", "teacher")):
            if field not in data:
                continue
            linked_ids = list(dict.fromkeys(data[field]))
            for linked_uid in linked_ids:
                account = db.collection("users").document(linked_uid).get()
                account_data = account.to_dict() if account.exists else None
                if (not account_data or account_data.get("schoolId") != user.school_id
                        or str(account_data.get("role", "")).lower() != expected_role):
                    raise HTTPException(status_code=422, detail=f"Linked {expected_role} account is invalid")
            data[field] = linked_ids
        ref.update({**data, "updatedAt": firestore.SERVER_TIMESTAMP})
        record_audit(db, user, "student.updated", "students", student_id)
        return {"id": student_id, **(ref.get().to_dict() or {})}
    return await asyncio.to_thread(write)


@router.delete("/{student_id}", status_code=204)
async def deactivate_student(student_id: str, user: Annotated[CurrentUser, Depends(require_roles("admin"))]):
    def write():
        ref = firestore_client().collection("students").document(student_id)
        snap = ref.get()
        if not snap.exists or snap.to_dict().get("schoolId") != user.school_id:
            raise HTTPException(status_code=404, detail="Student not found")
        ref.update({"status": "inactive", "updatedAt": firestore.SERVER_TIMESTAMP})
        record_audit(firestore_client(), user, "student.deactivated", "students", student_id)
    await asyncio.to_thread(write)
