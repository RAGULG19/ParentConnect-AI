import asyncio
import json
import logging
import time
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from google.cloud.firestore_v1 import SERVER_TIMESTAMP
from pydantic import BaseModel, Field

from app.api.deps import current_user
from app.core.config import get_settings
from app.core.firebase import firestore_client
from app.schemas.auth import CurrentUser
from app.schemas.chat import ChatRequest
from app.services.gemini import stream_answer
from app.services.knowledge import retrieve_context

router = APIRouter()
logger = logging.getLogger(__name__)


class RenameConversation(BaseModel):
    title: str = Field(min_length=1, max_length=100)


def event(name: str, payload: dict) -> str:
    return f"event: {name}\ndata: {json.dumps(payload, ensure_ascii=False)}\n\n"


def _log_query(user: CurrentUser, request: ChatRequest, source_ids: list[str], status: str, latency_ms: int):
    # Keep operational logs minimal; do not persist model output or student records.
    firestore_client().collection("aiQueryLogs").add({
        "schoolId": user.school_id,
        "uid": user.uid,
        "role": user.role,
        "conversationId": request.conversation_id,
        "questionLength": len(request.question),
        "language": request.locale,
        "model": get_settings().gemini_model,
        "sourceIds": source_ids,
        "status": status,
        "latencyMs": latency_ms,
        "createdAt": SERVER_TIMESTAMP,
    })


def _prepare_conversation(user: CurrentUser, request: ChatRequest):
    db = firestore_client(); ref = db.collection("aiConversations").document(request.conversation_id)
    snap = ref.get()
    if snap.exists:
        data = snap.to_dict() or {}
        if data.get("schoolId") != user.school_id or data.get("userId") != user.uid:
            raise HTTPException(status_code=404, detail="Conversation not found")
    else:
        ref.set({"schoolId": user.school_id, "userId": user.uid, "role": user.role,
                 "title": request.question[:72], "createdAt": SERVER_TIMESTAMP,
                 "updatedAt": SERVER_TIMESTAMP, "messageCount": 0})
    history = ref.collection("messages").order_by("createdAt").limit_to_last(12).stream()
    previous = [doc.to_dict() or {} for doc in history]
    ref.collection("messages").add({"role": "user", "content": request.question,
                                    "createdAt": SERVER_TIMESTAMP, "sourceIds": []})
    ref.update({"updatedAt": SERVER_TIMESTAMP, "messageCount": int((snap.to_dict() or {}).get("messageCount", 0)) + 1 if snap.exists else 1})
    from app.schemas.chat import ChatTurn
    return [ChatTurn(role=message["role"], text=message.get("content", ""))
            for message in previous if message.get("role") in {"user", "assistant"} and message.get("content")]


@router.get("/assistant/conversations")
async def list_conversations(user: Annotated[CurrentUser, Depends(current_user)]):
    def read():
        docs = firestore_client().collection("aiConversations").where("schoolId", "==", user.school_id).where("userId", "==", user.uid).limit(100).stream()
        rows = [{"id": doc.id, **(doc.to_dict() or {})} for doc in docs]
        rows.sort(key=lambda row: row.get("updatedAt") or 0, reverse=True)
        return rows
    return await asyncio.to_thread(read)


@router.get("/assistant/conversations/{conversation_id}/messages")
async def get_conversation_messages(conversation_id: str, user: Annotated[CurrentUser, Depends(current_user)]):
    def read():
        db = firestore_client(); ref = db.collection("aiConversations").document(conversation_id); snap = ref.get()
        data = snap.to_dict() if snap.exists else None
        if not data or data.get("schoolId") != user.school_id or data.get("userId") != user.uid:
            raise HTTPException(status_code=404, detail="Conversation not found")
        return [{"id": doc.id, **(doc.to_dict() or {})} for doc in ref.collection("messages").order_by("createdAt").limit(200).stream()]
    return await asyncio.to_thread(read)


@router.patch("/assistant/conversations/{conversation_id}")
async def rename_conversation(conversation_id: str, body: RenameConversation, user: Annotated[CurrentUser, Depends(current_user)]):
    def write():
        ref = firestore_client().collection("aiConversations").document(conversation_id); snap = ref.get(); data = snap.to_dict() if snap.exists else None
        if not data or data.get("schoolId") != user.school_id or data.get("userId") != user.uid: raise HTTPException(status_code=404, detail="Conversation not found")
        ref.update({"title": body.title, "updatedAt": SERVER_TIMESTAMP}); return {"id": conversation_id, "title": body.title}
    return await asyncio.to_thread(write)


@router.delete("/assistant/conversations/{conversation_id}", status_code=204)
async def delete_conversation(conversation_id: str, user: Annotated[CurrentUser, Depends(current_user)]):
    def delete():
        db = firestore_client(); ref = db.collection("aiConversations").document(conversation_id); snap = ref.get(); data = snap.to_dict() if snap.exists else None
        if not data or data.get("schoolId") != user.school_id or data.get("userId") != user.uid: raise HTTPException(status_code=404, detail="Conversation not found")
        messages = ref.collection("messages")
        while True:
            batch = list(messages.limit(400).stream())
            if not batch:
                break
            for message in batch:
                message.reference.delete()
        ref.delete()
    await asyncio.to_thread(delete)


@router.post("/assistant/chat")
async def chat(request: ChatRequest, user: Annotated[CurrentUser, Depends(current_user)]):
    started = time.perf_counter()
    try:
        history = await asyncio.to_thread(_prepare_conversation, user, request)
    except HTTPException:
        raise
    except Exception as exc:
        logger.exception("Conversation could not be prepared")
        raise HTTPException(status_code=503, detail="Conversation storage is temporarily unavailable") from exc
    try:
        sources = await retrieve_context(user, request.question)
    except Exception as exc:
        logger.exception("School knowledge retrieval failed")
        raise HTTPException(status_code=503, detail="School information is temporarily unavailable") from exc

    async def response_stream():
        status = "completed"
        answer = ""
        try:
            yield event("sources", {"sources": [{"id": s["id"], "title": s["title"]} for s in sources]})
            async for token in stream_answer(request.question, request.locale, sources, history):
                answer += token
                yield event("token", {"text": token})
            await asyncio.to_thread(_save_answer, user, request.conversation_id, answer, [s["id"] for s in sources])
            yield event("done", {})
        except Exception:
            status = "failed"
            logger.exception("Gemini response failed")
            yield event("error", {"message": "AI Assistant is temporarily unavailable."})
        finally:
            try:
                await asyncio.to_thread(
                    _log_query, user, request, [s["id"] for s in sources], status,
                    int((time.perf_counter() - started) * 1000),
                )
            except Exception:
                logger.exception("Could not persist assistant query metadata")

    return StreamingResponse(
        response_stream(), media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


def _save_answer(user: CurrentUser, conversation_id: str, answer: str, source_ids: list[str]):
    db = firestore_client(); ref = db.collection("aiConversations").document(conversation_id)
    ref.collection("messages").add({"role": "assistant", "content": answer, "sourceIds": source_ids,
                                    "createdAt": SERVER_TIMESTAMP})
    current = ref.get().to_dict() or {}
    ref.update({"updatedAt": SERVER_TIMESTAMP, "messageCount": int(current.get("messageCount", 0)) + 1})
