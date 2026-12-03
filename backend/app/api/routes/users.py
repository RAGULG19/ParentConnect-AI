import asyncio
import secrets
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query
from firebase_admin import auth, firestore

from app.api.deps import current_user, require_roles
from app.core.firebase import firestore_client
from app.schemas.auth import CurrentUser
from app.schemas.data import UserInvite, UserPatch

router = APIRouter(prefix="/users", tags=["users"])


@router.get("")
async def list_school_users(user: Annotated[CurrentUser, Depends(require_roles("admin"))], role: str | None = Query(None, pattern="^(parent|teacher|admin)$")):
    def read():
        snapshots = firestore_client().collection("users").where("schoolId", "==", user.school_id).limit(500).stream()
        rows = []
        for snap in snapshots:
            data = snap.to_dict() or {}; data_role = str(data.get("role", "")).lower()
            if role and role != data_role: continue
            rows.append({"uid": snap.id, "displayName": data.get("displayName"), "email": data.get("email"),
                         "role": data_role, "classIds": data.get("classIds", []),
                         "studentIds": data.get("studentIds", []), "active": data.get("active", True)})
        return rows
    return await asyncio.to_thread(read)


@router.post("", status_code=201)
async def invite_user(item: UserInvite, user: Annotated[CurrentUser, Depends(require_roles("admin"))]):
    def create():
        db = firestore_client(); linked_students = []
        linked_classes = []
        if item.role == "parent":
            for student_id in item.student_ids:
                ref = db.collection("students").document(student_id); snap = ref.get(); data = snap.to_dict() if snap.exists else None
                if not data or data.get("schoolId") != user.school_id: raise HTTPException(status_code=422, detail="A linked student is not in this school")
                linked_students.append((ref, data))
        if item.role == "teacher":
            for class_id in item.class_ids:
                class_ref = db.collection("classes").document(class_id); class_snap = class_ref.get()
                class_data = class_snap.to_dict() if class_snap.exists else None
                if not class_data or class_data.get("schoolId") != user.school_id:
                    raise HTTPException(status_code=422, detail="A class assignment is not in this school")
                linked_classes.append(class_id)
        try:
            account = auth.create_user(email=item.email, display_name=item.display_name,
                                       password=secrets.token_urlsafe(40), disabled=False)
        except auth.EmailAlreadyExistsError as exc:
            raise HTTPException(status_code=409, detail="An account already exists for this email") from exc
        try:
            auth.set_custom_user_claims(account.uid, {"role": item.role, "school_id": user.school_id})
            reset_link = auth.generate_password_reset_link(item.email)
            profile = {"uid": account.uid, "schoolId": user.school_id, "displayName": item.display_name,
                       "email": item.email, "role": item.role, "studentIds": item.student_ids,
                "classIds": linked_classes, "active": True, "createdBy": user.uid,
                       "createdAt": firestore.SERVER_TIMESTAMP, "updatedAt": firestore.SERVER_TIMESTAMP}
            batch = db.batch(); batch.set(db.collection("users").document(account.uid), profile)
            role_collection = "parents" if item.role == "parent" else "teachers"
            batch.set(db.collection(role_collection).document(account.uid), {
                "uid": account.uid, "schoolId": user.school_id, "displayName": item.display_name,
                "studentIds": item.student_ids, "classIds": linked_classes, "active": True,
                "createdAt": firestore.SERVER_TIMESTAMP,
            })
            for ref, data in linked_students:
                parents = list(data.get("parentIds", [])); parents.append(account.uid)
                batch.update(ref, {"parentIds": list(dict.fromkeys(parents)), "updatedAt": firestore.SERVER_TIMESTAMP})
            if item.role == "teacher":
                affected = []
                affected_by_id = {}
                for class_id in item.class_ids:
                    remaining = max(1, 400 - len(affected_by_id))
                    for snap in db.collection("students").where("schoolId", "==", user.school_id).where("classId", "==", class_id).limit(remaining).stream():
                        affected_by_id[snap.id] = snap
                affected = list(affected_by_id.values())
                if len(affected) >= 400: raise HTTPException(status_code=422, detail="Class assignment exceeds 399 students")
                for snap in affected:
                    teachers = list((snap.to_dict() or {}).get("teacherIds", [])); teachers.append(account.uid)
                    batch.update(snap.reference, {"teacherIds": list(dict.fromkeys(teachers)), "updatedAt": firestore.SERVER_TIMESTAMP})
                for class_id in linked_classes:
                    batch.update(db.collection("classes").document(class_id), {"teacherIds": firestore.ArrayUnion([account.uid]), "updatedAt": firestore.SERVER_TIMESTAMP})
            audit_ref = db.collection("auditLogs").document()
            batch.set(audit_ref, {"schoolId": user.school_id, "actorId": user.uid, "actorRole": user.role,
                           "action": "user.invited", "resource": "users", "resourceId": account.uid,
                           "timestamp": firestore.SERVER_TIMESTAMP})
            batch.commit()
            return {"uid": account.uid, "role": item.role, "email": item.email,
                    "passwordSetupLink": reset_link}
        except Exception:
            auth.delete_user(account.uid)
            raise
    try:
        return await asyncio.to_thread(create)
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=503, detail="Could not create school account") from exc


@router.patch("/{uid}")
async def update_user(uid: str, item: UserPatch, user: Annotated[CurrentUser, Depends(require_roles("admin"))]):
    def update():
        db = firestore_client(); ref = db.collection("users").document(uid); snap = ref.get(); data = snap.to_dict() if snap.exists else None
        if not data or data.get("schoolId") != user.school_id: raise HTTPException(status_code=404, detail="User not found")
        role = str(data.get("role", "")).lower()
        if role == "admin": raise HTTPException(status_code=403, detail="Admin account status must be managed through the trusted console")
        if role not in {"parent", "teacher"}: raise HTTPException(status_code=409, detail="User role cannot be managed here")
        if role == "parent" and item.class_ids is not None: raise HTTPException(status_code=422, detail="Parent accounts can only be assigned students")
        if role == "teacher" and item.student_ids is not None: raise HTTPException(status_code=422, detail="Teacher accounts can only be assigned classes")

        active = bool(data.get("active", True)) if item.active is None else item.active
        active_changed = item.active is not None and active != bool(data.get("active", True))
        profile_changes = {"updatedAt": firestore.SERVER_TIMESTAMP}
        role_changes = {"updatedAt": firestore.SERVER_TIMESTAMP}
        batch = db.batch()
        assignment_changed = False

        if role == "parent" and item.student_ids is not None:
            new_ids = list(dict.fromkeys(item.student_ids))
            old_ids = list(dict.fromkeys(data.get("studentIds") or []))
            linked_students = {}
            for student_id in new_ids:
                student_ref = db.collection("students").document(student_id)
                student_snap = student_ref.get()
                student_data = student_snap.to_dict() if student_snap.exists else None
                if not student_data or student_data.get("schoolId") != user.school_id:
                    raise HTTPException(status_code=422, detail="A linked student is not in this school")
                linked_students[student_id] = (student_ref, student_data)
            for student_id in set(old_ids) | set(new_ids):
                if student_id in linked_students:
                    student_ref, student_data = linked_students[student_id]
                else:
                    student_ref = db.collection("students").document(student_id)
                    student_snap = student_ref.get()
                    if not student_snap.exists: continue
                    student_data = student_snap.to_dict() or {}
                    if student_data.get("schoolId") != user.school_id: continue
                parents = list(student_data.get("parentIds", []))
                updated = [parent_id for parent_id in parents if parent_id != uid]
                if student_id in new_ids and uid not in updated: updated.append(uid)
                if updated != parents:
                    batch.update(student_ref, {"parentIds": updated, "updatedAt": firestore.SERVER_TIMESTAMP})
            profile_changes["studentIds"] = new_ids
            role_changes["studentIds"] = new_ids
            assignment_changed = set(old_ids) != set(new_ids)

        if role == "teacher" and item.class_ids is not None:
            new_ids = list(dict.fromkeys(item.class_ids))
            old_ids = list(dict.fromkeys(data.get("classIds") or []))
            classes_by_id = {}
            for class_id in new_ids:
                class_ref = db.collection("classes").document(class_id)
                class_snap = class_ref.get()
                class_data = class_snap.to_dict() if class_snap.exists else None
                if not class_data or class_data.get("schoolId") != user.school_id or class_data.get("active", True) is False:
                    raise HTTPException(status_code=422, detail="A class assignment is not an active class in this school")
                classes_by_id[class_id] = (class_ref, class_data)

            affected_students = {}
            changed_ids = set(old_ids) | set(new_ids)
            for class_id in changed_ids:
                remaining = 400 - len(affected_students)
                if remaining <= 0: break
                query = db.collection("students").where("schoolId", "==", user.school_id).where("classId", "==", class_id).limit(remaining + 1)
                for student_snap in query.stream():
                    affected_students[student_snap.id] = student_snap
                    if len(affected_students) > 399:
                        raise HTTPException(status_code=422, detail="Class reassignment exceeds 399 students; split the change into smaller operations")
            for class_id in changed_ids:
                if class_id in classes_by_id:
                    class_ref, class_data = classes_by_id[class_id]
                else:
                    class_ref = db.collection("classes").document(class_id)
                    class_snap = class_ref.get()
                    if not class_snap.exists: continue
                    class_data = class_snap.to_dict() or {}
                    if class_data.get("schoolId") != user.school_id: continue
                teachers = list(class_data.get("teacherIds", []))
                updated = [teacher_id for teacher_id in teachers if teacher_id != uid]
                if class_id in new_ids and uid not in updated: updated.append(uid)
                if updated != teachers:
                    batch.update(class_ref, {"teacherIds": updated, "updatedAt": firestore.SERVER_TIMESTAMP})
            for student_snap in affected_students.values():
                student_data = student_snap.to_dict() or {}
                teachers = list(student_data.get("teacherIds", []))
                updated = [teacher_id for teacher_id in teachers if teacher_id != uid]
                if student_data.get("classId") in new_ids and uid not in updated: updated.append(uid)
                if updated != teachers:
                    batch.update(student_snap.reference, {"teacherIds": updated, "updatedAt": firestore.SERVER_TIMESTAMP})
            profile_changes["classIds"] = new_ids
            role_changes["classIds"] = new_ids
            assignment_changed = set(old_ids) != set(new_ids)

        if active_changed:
            auth.update_user(uid, disabled=not active)
            if not active: auth.revoke_refresh_tokens(uid)
            profile_changes["active"] = active
            role_changes["active"] = active

        if len(profile_changes) > 1:
            batch.update(ref, profile_changes)
            batch.set(db.collection("parents" if role == "parent" else "teachers").document(uid), role_changes, merge=True)
            action = "user.assignments_updated" if assignment_changed else (
                "user.assignment_reconciled" if item.student_ids is not None or item.class_ids is not None
                else "user.status_changed"
            )
            batch.set(db.collection("auditLogs").document(), {
                "schoolId": user.school_id, "actorId": user.uid, "actorRole": user.role,
                "action": action, "resource": "users", "resourceId": uid,
                "timestamp": firestore.SERVER_TIMESTAMP,
            })
            batch.commit()
        return {"uid": uid, "active": active,
                "studentIds": profile_changes.get("studentIds", data.get("studentIds", [])),
                "classIds": profile_changes.get("classIds", data.get("classIds", []))}
    return await asyncio.to_thread(update)
