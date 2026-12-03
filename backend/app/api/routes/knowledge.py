import asyncio
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query
from firebase_admin import firestore

from app.api.deps import current_user, require_roles
from app.core.firebase import firestore_client
from app.schemas.auth import CurrentUser
from app.schemas.data import KnowledgeInput
from app.services.knowledge import embed_text
from app.services.audit import record_audit

router = APIRouter(prefix="/knowledge", tags=["knowledge"])


@router.get("")
async def list_knowledge(user: Annotated[CurrentUser, Depends(current_user)], search: str = "", limit: int = Query(50, ge=1, le=100)):
    def read():
        docs = firestore_client().collection("schoolKnowledge").where("schoolId", "==", user.school_id).limit(limit).stream()
        rows = []
        for doc in docs:
            row = {"id": doc.id, **(doc.to_dict() or {})}
            if row.get("status") != "published" and user.role != "admin": continue
            if user.role not in row.get("allowedRoles", ["parent", "teacher", "admin"]): continue
            if search and search.lower() not in (row.get("title", "") + " " + row.get("content", "")).lower(): continue
            rows.append(row)
        return rows
    return await asyncio.to_thread(read)


@router.post("", status_code=201)
async def create_knowledge(item: KnowledgeInput, user: Annotated[CurrentUser, Depends(require_roles("admin"))]):
    try:
        embedding = await embed_text(f"{item.title}\n{item.category}\n{' '.join(item.tags)}\n{item.content}", "RETRIEVAL_DOCUMENT")
    except Exception:
        embedding = None
    def write():
        db = firestore_client(); ref = db.collection("schoolKnowledge").document()
        data = {"schoolId": user.school_id, "title": item.title, "content": item.content,
                "category": item.category, "language": item.language, "tags": item.tags,
                "allowedRoles": item.allowed_roles, "status": item.status,
                "embedding": embedding or [],
                "effectiveUntil": item.effective_until, "createdBy": user.uid,
                "createdAt": firestore.SERVER_TIMESTAMP, "updatedAt": firestore.SERVER_TIMESTAMP}
        ref.set(data)
        record_audit(db, user, "knowledge.published" if item.status == "published" else "knowledge.drafted", "schoolKnowledge", ref.id)
        return {"id": ref.id, "schoolId": user.school_id, "title": item.title, "content": item.content,
                "category": item.category, "language": item.language, "tags": item.tags,
                "allowedRoles": item.allowed_roles, "status": item.status, "createdBy": user.uid}
    return await asyncio.to_thread(write)


@router.put("/{document_id}")
async def replace_knowledge(document_id: str, item: KnowledgeInput, user: Annotated[CurrentUser, Depends(require_roles("admin"))]):
    try:
        embedding = await embed_text(f"{item.title}\n{item.category}\n{' '.join(item.tags)}\n{item.content}", "RETRIEVAL_DOCUMENT")
    except Exception:
        embedding = None
    def write():
        db = firestore_client(); ref = db.collection("schoolKnowledge").document(document_id); snap = ref.get()
        if not snap.exists or snap.to_dict().get("schoolId") != user.school_id: raise HTTPException(status_code=404, detail="Knowledge document not found")
        data = {"title": item.title, "content": item.content, "category": item.category,
                "language": item.language, "tags": item.tags, "allowedRoles": item.allowed_roles,
                "status": item.status, "effectiveUntil": item.effective_until,
                "embedding": embedding or [],
                "updatedAt": firestore.SERVER_TIMESTAMP}
        ref.update(data); record_audit(db, user, "knowledge.updated", "schoolKnowledge", document_id); return {"id": document_id, **(ref.get().to_dict() or {})}
    return await asyncio.to_thread(write)


@router.delete("/{document_id}", status_code=204)
async def delete_knowledge(document_id: str, user: Annotated[CurrentUser, Depends(require_roles("admin"))]):
    def write():
        ref = firestore_client().collection("schoolKnowledge").document(document_id); snap = ref.get()
        if not snap.exists or snap.to_dict().get("schoolId") != user.school_id: raise HTTPException(status_code=404, detail="Knowledge document not found")
        ref.delete(); record_audit(firestore_client(), user, "knowledge.deleted", "schoolKnowledge", document_id)
    await asyncio.to_thread(write)
