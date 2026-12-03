import asyncio
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query
from firebase_admin import firestore

from app.api.deps import current_user
from app.core.firebase import firestore_client
from app.schemas.auth import CurrentUser

router = APIRouter(prefix="/notifications", tags=["notifications"])


@router.get("")
async def list_notifications(user: Annotated[CurrentUser, Depends(current_user)], limit: int = Query(50, ge=1, le=100)):
    def read():
        query = firestore_client().collection("notifications").where("schoolId", "==", user.school_id)
        if user.role != "admin":
            query = query.where("userId", "==", user.uid)
        docs = query.limit(limit).stream()
        rows = [{"id": doc.id, **(doc.to_dict() or {})} for doc in docs]
        rows.sort(key=lambda row: row.get("createdAt") or 0, reverse=True)
        return rows
    return await asyncio.to_thread(read)


@router.patch("/{notification_id}/read")
async def mark_read(notification_id: str, user: Annotated[CurrentUser, Depends(current_user)]):
    def write():
        ref = firestore_client().collection("notifications").document(notification_id); snap = ref.get()
        data = snap.to_dict() if snap.exists else None
        if not data or data.get("schoolId") != user.school_id or data.get("userId") != user.uid:
            raise HTTPException(status_code=404, detail="Notification not found")
        ref.update({"read": True, "readAt": firestore.SERVER_TIMESTAMP})
        return {"id": notification_id, "read": True}
    return await asyncio.to_thread(write)
