import asyncio
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException
from firebase_admin import firestore

from app.api.deps import current_user, require_roles, teacher_assigned_class_ids
from app.core.firebase import firestore_client
from app.schemas.auth import CurrentUser
from app.schemas.data import ClassInput, ClassPatch
from app.services.audit import record_audit

router = APIRouter(prefix="/classes", tags=["classes"])


@router.get("")
async def list_classes(user: Annotated[CurrentUser, Depends(current_user)]):
    def read():
        rows = [{"id": doc.id, **(doc.to_dict() or {})} for doc in firestore_client().collection("classes").where("schoolId", "==", user.school_id).limit(200).stream()]
        if user.role == "teacher":
            assigned_ids = set(teacher_assigned_class_ids(firestore_client(), user))
            rows = [row for row in rows if row.get("id") in assigned_ids]
        if user.role == "parent": rows = [row for row in rows if row.get("id") in user.class_ids]
        return rows
    return await asyncio.to_thread(read)


@router.post("", status_code=201)
async def create_class(item: ClassInput, user: Annotated[CurrentUser, Depends(require_roles("admin"))]):
    def write():
        db = firestore_client(); ref = db.collection("classes").document(item.class_id)
        if ref.get().exists: raise HTTPException(status_code=409, detail="Class ID already exists")
        data = {"schoolId": user.school_id, "name": item.name, "grade": item.grade,
                "section": item.section, "teacherIds": [], "active": True,
                "createdAt": firestore.SERVER_TIMESTAMP, "updatedAt": firestore.SERVER_TIMESTAMP}
        ref.set(data)
        db.collection("auditLogs").add({"schoolId": user.school_id, "actorId": user.uid, "actorRole": user.role,
                                         "action": "class.created", "resource": "classes", "resourceId": item.class_id,
                                         "timestamp": firestore.SERVER_TIMESTAMP})
        return {"id": item.class_id, "classId": item.class_id, "schoolId": user.school_id,
                "name": item.name, "grade": item.grade, "section": item.section}
    return await asyncio.to_thread(write)


@router.patch("/{class_id}")
async def update_class(class_id: str, item: ClassPatch,
                       user: Annotated[CurrentUser, Depends(require_roles("admin"))]):
    changes = item.model_dump(exclude_unset=True, exclude_none=True)
    if not changes:
        raise HTTPException(status_code=422, detail="No class changes provided")

    def write():
        db = firestore_client()
        ref = db.collection("classes").document(class_id)
        snapshot = ref.get()
        data = snapshot.to_dict() if snapshot.exists else None
        if not data or data.get("schoolId") != user.school_id:
            raise HTTPException(status_code=404, detail="Class not found")
        changes["updatedAt"] = firestore.SERVER_TIMESTAMP
        ref.update(changes)
        record_audit(db, user, "class.updated", "classes", class_id)
        return {"id": class_id, **data, **item.model_dump(exclude_unset=True, exclude_none=True)}

    return await asyncio.to_thread(write)
