import asyncio
from typing import Annotated

from fastapi import APIRouter, Depends

from app.api.deps import current_user, require_roles
from app.core.firebase import firestore_client
from app.schemas.auth import CurrentUser

router = APIRouter(prefix="/analytics", tags=["analytics"])


@router.get("")
async def get_analytics(user: Annotated[CurrentUser, Depends(require_roles("admin"))]):
    def read():
        db = firestore_client()
        def count(collection):
            return len(list(db.collection(collection).where("schoolId", "==", user.school_id).limit(2000).stream()))
        users = list(db.collection("users").where("schoolId", "==", user.school_id).limit(2000).stream())
        role_counts = {role: sum(1 for doc in users if str((doc.to_dict() or {}).get("role", "")).lower() == role)
                       for role in ("parent", "teacher", "admin")}
        attendance = list(db.collection("attendance").where("schoolId", "==", user.school_id).limit(2000).stream())
        statuses = [str((doc.to_dict() or {}).get("status", "")) for doc in attendance]
        students_count = count("students")
        announcements_count = count("announcements")
        ai_queries_count = count("aiQueryLogs")
        return {"students": students_count, "users": role_counts, "announcements": announcements_count,
                "aiQueries": ai_queries_count, "attendanceSampleSize": len(statuses),
                "attendanceRate": round(sum(status == "present" for status in statuses) / len(statuses) * 100, 1) if statuses else None,
                "isSampled": any(total >= 2000 for total in (students_count, len(statuses), ai_queries_count))}
    return await asyncio.to_thread(read)


@router.get("/ai-queries")
async def ai_query_logs(user: Annotated[CurrentUser, Depends(require_roles("admin"))]):
    def read():
        docs = firestore_client().collection("aiQueryLogs").where("schoolId", "==", user.school_id).limit(100).stream()
        rows = [{"id": doc.id, **(doc.to_dict() or {})} for doc in docs]
        rows.sort(key=lambda row: row.get("createdAt") or 0, reverse=True)
        return rows
    return await asyncio.to_thread(read)


@router.get("/audit-logs")
async def audit_logs(user: Annotated[CurrentUser, Depends(require_roles("admin"))]):
    def read():
        docs = firestore_client().collection("auditLogs").where("schoolId", "==", user.school_id).limit(100).stream()
        rows = [{"id": doc.id, **(doc.to_dict() or {})} for doc in docs]
        rows.sort(key=lambda row: row.get("timestamp") or 0, reverse=True)
        return rows
    return await asyncio.to_thread(read)
