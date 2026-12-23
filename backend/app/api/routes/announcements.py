import asyncio
import logging
from datetime import datetime, timezone
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query
from firebase_admin import firestore

from app.api.deps import current_user, parent_linked_active_class_ids, require_roles, teacher_assigned_class_ids
from app.core.firebase import firestore_client
from app.schemas.auth import CurrentUser
from app.schemas.data import AnnouncementInput
from app.services.audit import record_audit
from app.services.announcement_fanout import AnnouncementFanoutEvent, fanout_queue

router = APIRouter(prefix="/announcements", tags=["announcements"])
logger = logging.getLogger(__name__)


@router.get("")
async def list_announcements(user: Annotated[CurrentUser, Depends(current_user)], limit: int = Query(50, ge=1, le=100)):
    def read():
        db = firestore_client()
        docs = db.collection("announcements").where("schoolId", "==", user.school_id).where("status", "==", "published").limit(limit).stream()
        now = datetime.now(timezone.utc)
        rows = []
        if user.role == "parent":
            visible_classes = set(parent_linked_active_class_ids(db, user))
        elif user.role == "teacher":
            visible_classes = set(teacher_assigned_class_ids(db, user))
        else:
            visible_classes = set()
        for doc in docs:
            row = {"id": doc.id, **(doc.to_dict() or {})}
            audience = row.get("targetAudience", ["parent", "teacher", "admin"])
            classes = row.get("classIds", [])
            if user.role not in audience: continue
            if classes and user.role in {"parent", "teacher"} and not set(classes).intersection(visible_classes): continue
            expiry = row.get("expiresAt")
            if expiry and hasattr(expiry, "astimezone") and expiry.astimezone(timezone.utc) < now: continue
            rows.append(row)
        rows.sort(key=lambda row: row.get("publishedAt") or datetime.min.replace(tzinfo=timezone.utc), reverse=True)
        return rows
    return await asyncio.to_thread(read)


@router.post("", status_code=201)
async def create_announcement(item: AnnouncementInput, user: Annotated[CurrentUser, Depends(require_roles("admin", "teacher"))]):
    if user.role == "teacher":
        if not item.class_ids:
            raise HTTPException(status_code=422, detail="Teachers must target an assigned class")
        if not set(item.class_ids).issubset(set(user.class_ids)):
            raise HTTPException(status_code=403, detail="Announcement includes an unassigned class")
        if "admin" in item.target_audience:
            raise HTTPException(status_code=403, detail="Teachers cannot target the admin audience")
    await _validate_announcement_classes(item.class_ids, user)
    def write():
        db = firestore_client(); ref = db.collection("announcements").document()
        data = {"schoolId": user.school_id, "title": item.title, "content": item.content,
                "category": item.category, "priority": item.priority, "targetAudience": item.target_audience,
                "classIds": item.class_ids, "createdBy": user.uid, "status": "published",
                "publishedAt": firestore.SERVER_TIMESTAMP, "expiresAt": item.expires_at,
                "createdAt": firestore.SERVER_TIMESTAMP}
        ref.set(data)
        try:
            fanout_queue.enqueue(AnnouncementFanoutEvent(ref.id, user.school_id))
        except Exception:
            logger.exception("Announcement fan-out failed for %s", ref.id)
        record_audit(db, user, "announcement.published", "announcements", ref.id)
        return {"id": ref.id, "schoolId": user.school_id, "title": item.title, "content": item.content,
                "category": item.category, "priority": item.priority, "targetAudience": item.target_audience,
                "classIds": item.class_ids, "status": "published", "createdBy": user.uid}
    return await asyncio.to_thread(write)


async def _validate_announcement_classes(class_ids: list[str], user: CurrentUser) -> None:
    if not class_ids:
        return

    def check():
        db = firestore_client()
        for class_id in dict.fromkeys(class_ids):
            snapshot = db.collection("classes").document(class_id).get()
            data = snapshot.to_dict() if snapshot.exists else None
            if (not data or data.get("schoolId") != user.school_id
                    or data.get("active", True) is False):
                raise HTTPException(status_code=422, detail="Every announcement class must be active and belong to this school")

    await asyncio.to_thread(check)


@router.delete("/{announcement_id}", status_code=204)
async def delete_announcement(announcement_id: str, user: Annotated[CurrentUser, Depends(require_roles("admin"))]):
    def write():
        ref = firestore_client().collection("announcements").document(announcement_id); snap = ref.get()
        if not snap.exists or snap.to_dict().get("schoolId") != user.school_id:
            raise HTTPException(status_code=404, detail="Announcement not found")
        ref.update({"status": "archived", "updatedAt": firestore.SERVER_TIMESTAMP})
        record_audit(firestore_client(), user, "announcement.archived", "announcements", announcement_id)
    await asyncio.to_thread(write)
