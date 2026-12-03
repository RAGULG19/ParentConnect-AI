import asyncio
from typing import Annotated

from fastapi import Depends, HTTPException, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from firebase_admin import auth
from firebase_admin import firestore

from app.core.firebase import initialize_firebase
from app.schemas.auth import CurrentUser, Role

bearer = HTTPBearer(auto_error=False)


async def current_user(
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)],
    request: Request,
) -> CurrentUser:
    if credentials is None:
        raise HTTPException(status_code=401, detail="Sign-in required")
    await asyncio.to_thread(initialize_firebase)
    try:
        decoded = await asyncio.to_thread(auth.verify_id_token, credentials.credentials, True)
        role = str(decoded.get("role", "")).lower()
        school_id = decoded.get("school_id")
        if role not in {"parent", "teacher", "admin"} or not school_id:
            raise HTTPException(status_code=403, detail="Account has no school role")
        profile = await asyncio.to_thread(firestore.client().collection("users").document(decoded["uid"]).get)
        if not profile.exists:
            raise HTTPException(status_code=403, detail="Account is not registered with a school")
        profile_data = profile.to_dict() or {}
        if profile_data.get("active") is False:
            raise HTTPException(status_code=403, detail="Account is disabled")
        profile_role = str(profile_data.get("role", "")).lower()
        if profile_data.get("schoolId") != school_id or profile_role != role:
            raise HTTPException(status_code=403, detail="Account access has changed; sign in again")
        linked_ids = profile_data.get("studentIds", [])
        class_ids = profile_data.get("classIds", [])
        if role == "parent":
            def load_parent_links():
                return [(snap.id, (snap.to_dict() or {}).get("classIds", [])) for snap in
                        firestore.client().collection("students").where("schoolId", "==", school_id)
                        .where("parentIds", "array_contains", decoded["uid"]).limit(20).stream()]
            linked = await asyncio.to_thread(load_parent_links)
            linked_ids = [student_id for student_id, _ in linked]
            class_ids = list({class_id for _, ids in linked for class_id in ids})
        user = CurrentUser(
            uid=decoded["uid"], role=role, school_id=school_id, email=decoded.get("email"),
            student_ids=linked_ids, class_ids=class_ids,
        )
        request.state.user_id = user.uid
        request.state.role = user.role
        return user
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=401, detail="Invalid or expired sign-in token") from exc


def require_roles(*roles: Role):
    async def check(user: Annotated[CurrentUser, Depends(current_user)]) -> CurrentUser:
        if user.role not in roles:
            raise HTTPException(status_code=403, detail="Insufficient role")
        return user

    return check


def teacher_assigned_class_ids(db, user: CurrentUser) -> list[str]:
    """Return active, same-school classes from the trusted users/{uid}.classIds profile."""
    if user.role != "teacher" or not user.class_ids:
        return []
    assigned = set(user.class_ids)
    classes = db.collection("classes").where("schoolId", "==", user.school_id).limit(200).stream()
    return [snapshot.id for snapshot in classes
            if snapshot.id in assigned and (snapshot.to_dict() or {}).get("active", True) is not False]


def parent_linked_active_class_ids(db, user: CurrentUser) -> list[str]:
    """Return active same-school classes for currently linked, active students."""
    if user.role != "parent":
        return []
    student_ids = user.student_ids
    if not student_ids:
        student_ids = [snapshot.id for snapshot in db.collection("students").where(
            "schoolId", "==", user.school_id
        ).where("parentIds", "array_contains", user.uid).limit(20).stream()]
    linked_class_ids: set[str] = set()
    for student_id in student_ids[:20]:
        snapshot = db.collection("students").document(student_id).get()
        student = snapshot.to_dict() if snapshot.exists else None
        if (not student or student.get("schoolId") != user.school_id
                or user.uid not in student.get("parentIds", [])
                or student.get("status") == "inactive"):
            continue
        linked_class_ids.update(student.get("classIds", []) or [])
        if student.get("classId"):
            linked_class_ids.add(student["classId"])
    active_class_ids = []
    for class_id in linked_class_ids:
        snapshot = db.collection("classes").document(class_id).get()
        school_class = snapshot.to_dict() if snapshot.exists else None
        if (school_class and school_class.get("schoolId") == user.school_id
                and school_class.get("active", True) is not False):
            active_class_ids.append(class_id)
    return active_class_ids


async def require_teacher_class_access(user: CurrentUser, class_id: str) -> dict:
    """Require a trusted profile assignment and a live class document in the user's school."""
    if user.role != "teacher" or class_id not in user.class_ids:
        raise HTTPException(status_code=403, detail="Class is outside your assigned classes")

    def fetch():
        from app.core.firebase import firestore_client

        snapshot = firestore_client().collection("classes").document(class_id).get()
        return snapshot.to_dict() if snapshot.exists else None

    class_data = await asyncio.to_thread(fetch)
    if (not class_data or class_data.get("schoolId") != user.school_id
            or class_data.get("active", True) is False):
        raise HTTPException(status_code=403, detail="Class is outside your assigned school")
    return class_data


async def require_parent_student_access(user: CurrentUser, student_id: str) -> dict:
    """Fetch only a same-school student and enforce explicit parent/teacher linkage."""
    from app.core.firebase import firestore_client

    def fetch():
        snapshot = firestore_client().collection("students").document(student_id).get()
        return snapshot.to_dict() if snapshot.exists else None

    student = await asyncio.to_thread(fetch)
    if not student or student.get("schoolId") != user.school_id:
        raise HTTPException(status_code=404, detail="Student not found")
    if user.role == "parent" and user.uid not in student.get("parentIds", []):
        raise HTTPException(status_code=403, detail="You are not linked to this student")
    if user.role == "teacher":
        class_id = student.get("classId")
        if not isinstance(class_id, str):
            raise HTTPException(status_code=403, detail="Student is outside your assigned classes")
        await require_teacher_class_access(user, class_id)
    return student
