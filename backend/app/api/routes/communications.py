import asyncio
import hashlib
from datetime import datetime, timezone
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException
from firebase_admin import firestore

from app.api.deps import current_user, teacher_assigned_class_ids
from app.core.firebase import firestore_client
from app.schemas.auth import CurrentUser
from app.schemas.data import CommunicationMessageInput
from app.services.audit import record_audit

router = APIRouter(prefix="/communications", tags=["communications"])


def _thread_id(school_id: str, student_id: str, parent_id: str, teacher_id: str) -> str:
    identity = "\0".join((school_id, student_id, parent_id, teacher_id))
    return hashlib.sha256(identity.encode("utf-8")).hexdigest()


def _snapshot_data(snapshot):
    return snapshot.to_dict() if snapshot.exists else None


def _profile(db, uid: str) -> dict | None:
    snapshot = db.collection("users").document(uid).get()
    return _snapshot_data(snapshot)


def _active_class(db, class_id: str, school_id: str) -> bool:
    snapshot = db.collection("classes").document(class_id).get()
    data = _snapshot_data(snapshot)
    return bool(data and data.get("schoolId") == school_id and data.get("active", True) is not False)


def _contact(user: CurrentUser, student_id: str, student: dict, peer_id: str,
             peer: dict, peer_role: str) -> dict:
    parent_id, teacher_id = (user.uid, peer_id) if user.role == "parent" else (peer_id, user.uid)
    return {
        "thread_id": _thread_id(user.school_id, student_id, parent_id, teacher_id),
        "student_id": student_id,
        "student_name": student.get("name") or "Student",
        "class_id": student.get("classId", ""),
        "contact_user_id": peer_id,
        "contact_name": peer.get("displayName") or peer.get("email") or peer_role.title(),
        "contact_role": peer_role,
    }


def _eligible_contacts(db, user: CurrentUser) -> list[dict]:
    if user.role not in {"parent", "teacher"}:
        raise HTTPException(status_code=403, detail="Parent and teacher accounts can use school messaging")

    contacts: dict[str, dict] = {}
    if user.role == "parent":
        student_ids = list(dict.fromkeys(user.student_ids))[:20]
        if not student_ids:
            linked = db.collection("students").where("schoolId", "==", user.school_id).where(
                "parentIds", "array_contains", user.uid
            ).limit(20).stream()
            student_ids = [snapshot.id for snapshot in linked]

        teacher_snapshots = db.collection("users").where("schoolId", "==", user.school_id).where(
            "role", "==", "teacher"
        ).limit(500).stream()
        teachers = [(snapshot.id, snapshot.to_dict() or {}) for snapshot in teacher_snapshots]
        for student_id in student_ids:
            student_snapshot = db.collection("students").document(student_id).get()
            student = _snapshot_data(student_snapshot)
            if (not student or student.get("schoolId") != user.school_id
                    or user.uid not in student.get("parentIds", [])
                    or student.get("status") == "inactive"):
                continue
            class_id = student.get("classId")
            if not isinstance(class_id, str) or not _active_class(db, class_id, user.school_id):
                continue
            for teacher_id, teacher in teachers:
                if (teacher.get("schoolId") != user.school_id or teacher.get("role") != "teacher"
                        or teacher.get("active") is False
                        or class_id not in teacher.get("classIds", [])):
                    continue
                item = _contact(user, student_id, student, teacher_id, teacher, "teacher")
                contacts[item["thread_id"]] = item
                if len(contacts) >= 200:
                    break
            if len(contacts) >= 200:
                break
    else:
        class_ids = teacher_assigned_class_ids(db, user)[:20]
        parent_profiles: dict[str, dict | None] = {}
        inspected_parent_links = 0
        for class_id in class_ids:
            students = db.collection("students").where("schoolId", "==", user.school_id).where(
                "classId", "==", class_id
            ).limit(100).stream()
            for student_snapshot in students:
                student = student_snapshot.to_dict() or {}
                if student.get("status") == "inactive" or student.get("schoolId") != user.school_id:
                    continue
                for parent_id in list(dict.fromkeys(student.get("parentIds", [])))[:10]:
                    if inspected_parent_links >= 500:
                        break
                    inspected_parent_links += 1
                    if parent_id not in parent_profiles:
                        parent_profiles[parent_id] = _profile(db, parent_id)
                    parent = parent_profiles[parent_id]
                    if (not parent or parent.get("schoolId") != user.school_id
                            or parent.get("role") != "parent" or parent.get("active") is False):
                        continue
                    item = _contact(user, student_snapshot.id, student, parent_id, parent, "parent")
                    contacts[item["thread_id"]] = item
                    if len(contacts) >= 200:
                        break
                if len(contacts) >= 200:
                    break
            if len(contacts) >= 200 or inspected_parent_links >= 500:
                break

    return sorted(contacts.values(), key=lambda item: (
        str(item["student_name"]).casefold(), str(item["contact_name"]).casefold(), item["thread_id"]
    ))


def _as_iso(value) -> str | None:
    return value.isoformat() if hasattr(value, "isoformat") else None


@router.get("")
async def list_communications(user: Annotated[CurrentUser, Depends(current_user)]):
    def read():
        db = firestore_client()
        contacts = _eligible_contacts(db, user)
        by_id = {item["thread_id"]: item for item in contacts}
        if not by_id:
            return {"contacts": contacts, "conversations": []}
        snapshots = db.collection("communications").where("schoolId", "==", user.school_id).where(
            "participants", "array_contains", user.uid
        ).limit(200).stream()
        conversations = []
        for snapshot in snapshots:
            contact = by_id.get(snapshot.id)
            data = snapshot.to_dict() or {}
            if (not contact or data.get("hasMessages") is not True
                    or not _stored_thread_matches(data, user, contact)):
                continue
            conversations.append({
                **contact,
                "updated_at": _as_iso(data.get("lastMessageAt")),
                "last_sender_id": data.get("lastSenderUid"),
            })
        conversations.sort(key=lambda item: item.get("updated_at") or "", reverse=True)
        return {"contacts": contacts, "conversations": conversations}

    return await asyncio.to_thread(read)


def _require_contact(db, user: CurrentUser, thread_id: str) -> dict:
    contact = next((item for item in _eligible_contacts(db, user) if item["thread_id"] == thread_id), None)
    if not contact:
        raise HTTPException(status_code=404, detail="Conversation is not available")
    return contact


def _stored_thread_matches(data: dict, user: CurrentUser, contact: dict) -> bool:
    expected_parent = user.uid if user.role == "parent" else contact["contact_user_id"]
    expected_teacher = user.uid if user.role == "teacher" else contact["contact_user_id"]
    return (
        data.get("schoolId") == user.school_id
        and data.get("studentId") == contact["student_id"]
        and data.get("parentId") == expected_parent
        and data.get("teacherId") == expected_teacher
        and user.uid in data.get("participants", [])
    )


@router.get("/{thread_id}/messages")
async def list_messages(thread_id: str, user: Annotated[CurrentUser, Depends(current_user)]):
    def read():
        db = firestore_client()
        contact = _require_contact(db, user, thread_id)
        thread_ref = db.collection("communications").document(thread_id)
        thread_data = _snapshot_data(thread_ref.get())
        if not thread_data:
            return []
        if not _stored_thread_matches(thread_data, user, contact):
            raise HTTPException(status_code=404, detail="Conversation is not available")
        snapshots = thread_ref.collection("messages").order_by(
            "createdAt", direction=firestore.Query.DESCENDING
        ).limit(100).stream()
        messages = [{
            "id": snapshot.id,
            "sender_uid": (data := snapshot.to_dict() or {}).get("senderUid"),
            "body": data.get("body", ""),
            "created_at": _as_iso(data.get("createdAt")),
        } for snapshot in snapshots]
        return list(reversed(messages))

    return await asyncio.to_thread(read)


@router.post("/{thread_id}/messages", status_code=201)
async def send_message(thread_id: str, item: CommunicationMessageInput,
                       user: Annotated[CurrentUser, Depends(current_user)]):
    def write():
        db = firestore_client()
        contact = _require_contact(db, user, thread_id)
        if (item.student_id != contact["student_id"]
                or item.contact_user_id != contact["contact_user_id"]):
            raise HTTPException(status_code=404, detail="Conversation is not available")
        parent_id = user.uid if user.role == "parent" else item.contact_user_id
        teacher_id = user.uid if user.role == "teacher" else item.contact_user_id
        thread_ref = db.collection("communications").document(thread_id)
        existing = _snapshot_data(thread_ref.get())
        if existing and not _stored_thread_matches(existing, user, contact):
            raise HTTPException(status_code=409, detail="Conversation metadata is inconsistent")

        now = datetime.now(timezone.utc).isoformat()
        message_ref = thread_ref.collection("messages").document()
        notification_ref = db.collection("notifications").document()
        message_data = {
            "schoolId": user.school_id,
            "senderUid": user.uid,
            "recipientUid": item.contact_user_id,
            "body": item.body,
            "createdAt": firestore.SERVER_TIMESTAMP,
        }
        thread_data = {
            "schoolId": user.school_id,
            "studentId": contact["student_id"],
            "parentId": parent_id,
            "teacherId": teacher_id,
            "participants": [parent_id, teacher_id],
            "hasMessages": True,
            "lastSenderUid": user.uid,
            "lastMessageAt": firestore.SERVER_TIMESTAMP,
            "updatedAt": firestore.SERVER_TIMESTAMP,
            "messageCount": firestore.Increment(1),
        }
        if not existing:
            thread_data["createdAt"] = firestore.SERVER_TIMESTAMP
        notification_data = {
            "schoolId": user.school_id,
            "userId": item.contact_user_id,
            "type": "MESSAGE",
            "title": "New school message",
            "body": f"You have a new message from a {user.role}.",
            "read": False,
            "createdAt": firestore.SERVER_TIMESTAMP,
        }
        batch = db.batch()
        batch.set(thread_ref, thread_data, merge=True)
        batch.set(message_ref, message_data)
        batch.set(notification_ref, notification_data)
        batch.commit()
        record_audit(db, user, "communication.message_sent", "communications", thread_id)
        return {
            "id": message_ref.id,
            "sender_uid": user.uid,
            "body": item.body,
            "created_at": now,
        }

    return await asyncio.to_thread(write)
