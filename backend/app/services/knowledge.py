import asyncio
import math
import re
from datetime import datetime, timezone

from google.genai import types

from app.api.deps import parent_linked_active_class_ids, teacher_assigned_class_ids
from app.core.config import get_settings
from app.core.firebase import firestore_client
from app.schemas.auth import CurrentUser
from app.services.gemini import get_client


def _terms(text: str) -> list[str]:
    return [term for term in re.findall(r"[\w\u0B80-\u0BFF]+", text.lower()) if len(term) > 1]


async def embed_text(text: str, task: str) -> list[float] | None:
    if not get_settings().gemini_api_key:
        return None
    response = await get_client().aio.models.embed_content(
        model=get_settings().gemini_embedding_model,
        contents=text[:8000],
        config=types.EmbedContentConfig(task_type=task, output_dimensionality=768),
    )
    return list(response.embeddings[0].values or []) if response.embeddings else None


def _cosine(left: list[float], right: list[float]) -> float:
    if not left or len(left) != len(right): return 0.0
    dot = sum(a * b for a, b in zip(left, right))
    norm_left = math.sqrt(sum(a * a for a in left)); norm_right = math.sqrt(sum(b * b for b in right))
    return dot / (norm_left * norm_right) if norm_left and norm_right else 0.0


def _bm25(query: list[str], document: list[str], avg_len: float) -> float:
    if not query or not document: return 0.0
    counts = {word: document.count(word) for word in set(document)}
    score = 0.0
    length = len(document)
    for word in set(query):
        frequency = counts.get(word, 0)
        if frequency:
            score += math.log(1 + (len(document) - frequency + 0.5) / (frequency + 0.5)) * (frequency * 2.2) / (frequency + 1.2 * (0.25 + 0.75 * length / max(avg_len, 1)))
    return score


def _retrieve_sync(user: CurrentUser, question: str, query_vector: list[float] | None) -> list[dict[str, str]]:
    db = firestore_client()
    docs = db.collection("schoolKnowledge").where("schoolId", "==", user.school_id).where("status", "==", "published").limit(get_settings().knowledge_query_limit).stream()
    query_terms = _terms(question); now = datetime.now(timezone.utc)
    documents: list[tuple[list[str], dict, list[float]]] = []
    for doc in docs:
        data = doc.to_dict() or {}
        if user.role not in data.get("allowedRoles", ["parent", "teacher", "admin"]): continue
        if data.get("language") not in {None, "", "en", "ta"}: continue
        expiry = data.get("effectiveUntil")
        if expiry and hasattr(expiry, "astimezone") and expiry.astimezone(timezone.utc) < now: continue
        effective_from = data.get("effectiveFrom")
        if effective_from and hasattr(effective_from, "astimezone") and effective_from.astimezone(timezone.utc) > now: continue
        body = str(data.get("content", ""))[:6000]; title = str(data.get("title", "Untitled source"))[:200]
        terms = _terms(f"{title} {data.get('category', '')} {' '.join(data.get('tags', []))} {body}")
        source = {"id": doc.id, "title": title, "content": body}
        documents.append((terms, source, data.get("embedding", [])))
    avg_len = sum(len(row[0]) for row in documents) / max(len(documents), 1)
    ranked = []
    for terms, source, vector in documents:
        lexical = _bm25(query_terms, terms, avg_len)
        semantic = _cosine(query_vector or [], vector) if query_vector and vector else 0.0
        score = (0.55 * lexical / (lexical + 2.0) if lexical else 0.0) + (0.45 * max(semantic, 0))
        if score >= 0.12:
            ranked.append((score, source))
    ranked.sort(key=lambda item: item[0], reverse=True)
    results = [row for _, row in ranked[:get_settings().knowledge_result_limit]]

    # Add narrowly scoped live school records only when the query intent asks for them.
    intent_text = question.lower()
    wants_attendance = any(word in intent_text for word in ("attendance", "present", "absent", "leave", "வருகை", "வருகைப்"))
    wants_marks = any(word in intent_text for word in ("mark", "marks", "grade", "score", "result", "மதிப்பெண்", "மதிப்பெண்கள்"))
    wants_exam = any(word in intent_text for word in ("exam", "exams", "test", "தேர்வு", "தேர்வுகள்"))
    wants_announcement = any(word in intent_text for word in ("announcement", "holiday", "tomorrow", "event", "notice", "அறிவிப்பு", "விடுமுறை"))
    if user.role == "parent" and (wants_attendance or wants_marks):
        for student_id in user.student_ids[:10]:
            student_snap = db.collection("students").document(student_id).get()
            student = student_snap.to_dict() or {} if student_snap.exists else {}
            if user.uid not in student.get("parentIds", []): continue
            name = str(student.get("name", "Your child"))[:100]
            if wants_attendance:
                attendance = list(db.collection("attendance").where("schoolId", "==", user.school_id).where("studentId", "==", student_id).limit(200).stream())
                statuses = [str((r.to_dict() or {}).get("status", "")) for r in attendance]
                total = sum(value in {"present", "absent", "leave"} for value in statuses)
                present = sum(value == "present" for value in statuses)
                if total:
                    results.insert(0, {"id": f"attendance-{student_id}", "title": f"Attendance for {name}",
                                       "content": f"Across {total} recorded attendance entries, present: {present}, absent: {sum(v == 'absent' for v in statuses)}, leave: {sum(v == 'leave' for v in statuses)}. Present rate: {present / total * 100:.1f}%. This is based on the latest {len(statuses)} records."})
            if wants_marks:
                marks = list(db.collection("marks").where("schoolId", "==", user.school_id).where("studentId", "==", student_id).limit(100).stream())
                summary = [f"{(r.to_dict() or {}).get('subject', 'Subject')}: {(r.to_dict() or {}).get('marksObtained')}/{(r.to_dict() or {}).get('maximumMarks')} (grade {(r.to_dict() or {}).get('grade') or 'not recorded'})" for r in marks]
                if summary:
                    results.insert(0, {"id": f"marks-{student_id}", "title": f"Marks for {name}", "content": "; ".join(summary)})
    if wants_exam:
        exams = list(db.collection("examSchedules").where("schoolId", "==", user.school_id).limit(100).stream())
        parent_classes = set(parent_linked_active_class_ids(db, user))
        teacher_classes = set(teacher_assigned_class_ids(db, user)) if user.role == "teacher" else set()
        for exam in exams:
            data = exam.to_dict() or {}; classes = data.get("classIds", [])
            if data.get("status") == "cancelled": continue
            if user.role == "parent" and classes and not set(classes).intersection(parent_classes): continue
            if user.role == "teacher" and classes and not set(classes).intersection(teacher_classes): continue
            starts_at = data.get("startsAt")
            if hasattr(starts_at, "astimezone") and starts_at.astimezone(timezone.utc) < now: continue
            results.append({"id": exam.id, "title": data.get("title", "Exam schedule"),
                            "content": f"Subject: {data.get('subject', 'Not provided')}; starts at: {data.get('startsAt', 'Not provided')}; room: {data.get('room', 'Not provided')}; syllabus: {data.get('syllabus', 'Not provided')}"})
    if wants_announcement:
        announcements = db.collection("announcements").where("schoolId", "==", user.school_id).where("status", "==", "published").limit(50).stream()
        for announcement in announcements:
            data = announcement.to_dict() or {}
            if user.role not in data.get("targetAudience", ["parent", "teacher", "admin"]): continue
            classes = data.get("classIds", [])
            if classes and user.role != "admin" and not set(classes).intersection(user.class_ids): continue
            expiry = data.get("expiresAt")
            if expiry and hasattr(expiry, "astimezone") and expiry.astimezone(timezone.utc) < now: continue
            results.append({"id": announcement.id, "title": data.get("title", "School announcement"),
                            "content": f"{data.get('content', '')} (Priority: {data.get('priority', 'normal')}; published: {data.get('publishedAt', 'date not provided')})"})
    return results[:get_settings().knowledge_result_limit + 10]


async def retrieve_context(user: CurrentUser, question: str) -> list[dict[str, str]]:
    query_vector = None
    try:
        query_vector = await embed_text(question, "RETRIEVAL_QUERY")
    except Exception:
        # Lexical retrieval remains available if embeddings are temporarily down.
        pass
    return await asyncio.to_thread(_retrieve_sync, user, question, query_vector)
