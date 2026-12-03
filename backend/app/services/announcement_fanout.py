"""Announcement delivery boundary; replace the inline adapter with a durable queue in production."""
from dataclasses import dataclass
from typing import Callable, Protocol

from firebase_admin import firestore

from app.core.firebase import firestore_client


@dataclass(frozen=True)
class AnnouncementFanoutEvent:
    announcement_id: str
    school_id: str


class AnnouncementFanoutQueue(Protocol):
    def enqueue(self, event: AnnouncementFanoutEvent) -> None: ...


class InlineAnnouncementFanoutQueue:
    """Development adapter that runs the worker inline; delivery is idempotent."""

    def __init__(self, handler: Callable[[AnnouncementFanoutEvent], None]):
        self._handler = handler

    def enqueue(self, event: AnnouncementFanoutEvent) -> None:
        self._handler(event)


def fanout_announcement(event: AnnouncementFanoutEvent) -> None:
    db = firestore_client()
    announcement_ref = db.collection("announcements").document(event.announcement_id)
    announcement_snapshot = announcement_ref.get()
    announcement = announcement_snapshot.to_dict() if announcement_snapshot.exists else None
    if not announcement or announcement.get("schoolId") != event.school_id:
        return

    target_roles = set(announcement.get("targetAudience", ["parent", "teacher", "admin"]))
    target_classes = set(announcement.get("classIds", []))
    user_collection = db.collection("users")
    page = user_collection.where("schoolId", "==", event.school_id).order_by(
        firestore.FieldPath.document_id()
    ).limit(200)
    last = None
    while True:
        query = page.start_after(last) if last else page
        recipients = list(query.stream())
        if not recipients:
            return
        for recipient in recipients:
            profile = recipient.to_dict() or {}
            role = str(profile.get("role", "")).lower()
            if role not in target_roles:
                continue
            recipient_classes = set(profile.get("classIds", []))
            if role == "parent" and not recipient_classes:
                linked = db.collection("students").where("schoolId", "==", event.school_id).where(
                    "parentIds", "array_contains", recipient.id
                ).limit(20).stream()
                recipient_classes = {
                    class_id
                    for student in linked
                    for class_id in (student.to_dict() or {}).get("classIds", [])
                }
            if target_classes and not target_classes.intersection(recipient_classes):
                continue

            delivery_ref = announcement_ref.collection("deliveries").document(recipient.id)
            inbox_ref = recipient.reference.collection("announcementInbox").document(event.announcement_id)
            notification_ref = db.collection("notifications").document(
                f"{event.announcement_id}-{recipient.id}"
            )
            values = {
                "schoolId": event.school_id,
                "announcementId": event.announcement_id,
                "title": announcement.get("title", "School update"),
                "content": announcement.get("content", ""),
                "category": announcement.get("category", "general"),
                "priority": announcement.get("priority", "normal"),
                "publishedAt": announcement.get("publishedAt", firestore.SERVER_TIMESTAMP),
            }
            transaction = db.transaction()

            @firestore.transactional
            def deliver(tx):
                if delivery_ref.get(transaction=tx).exists:
                    return
                tx.set(inbox_ref, {**values, "read": False})
                tx.set(notification_ref, {
                    "schoolId": event.school_id,
                    "userId": recipient.id,
                    "type": "ANNOUNCEMENT",
                    "title": values["title"],
                    "body": str(values["content"])[:240],
                    "resourceId": event.announcement_id,
                    "read": False,
                    "createdAt": firestore.SERVER_TIMESTAMP,
                })
                tx.create(delivery_ref, {"deliveredAt": firestore.SERVER_TIMESTAMP})

            deliver(transaction)
        last = recipients[-1]
        if len(recipients) < 200:
            return


fanout_queue: AnnouncementFanoutQueue = InlineAnnouncementFanoutQueue(fanout_announcement)
