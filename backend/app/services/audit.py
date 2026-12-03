import logging

from firebase_admin import firestore

logger = logging.getLogger(__name__)


def record_audit(db, user, action: str, resource: str, resource_id: str) -> None:
    """Append a minimal, school-scoped audit event; never include private field values."""
    try:
        db.collection("auditLogs").add({
            "schoolId": user.school_id,
            "actorId": user.uid,
            "actorRole": user.role,
            "action": action,
            "resource": resource,
            "resourceId": resource_id,
            "timestamp": firestore.SERVER_TIMESTAMP,
        })
    except Exception:
        logger.exception("Audit event write failed for %s/%s", resource, resource_id)
