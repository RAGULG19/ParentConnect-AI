import firebase_admin
from firebase_admin import credentials, firestore

from app.core.config import get_settings


def initialize_firebase() -> None:
    try:
        firebase_admin.get_app()
    except ValueError:
        project_id = get_settings().firebase_project_id
        if not project_id:
            raise RuntimeError("FIREBASE_PROJECT_ID is required for Firebase access")
        # ADC is preferred. GOOGLE_APPLICATION_CREDENTIALS may point to a local
        # development key; never commit or bake that key into an image.
        firebase_admin.initialize_app(
            credentials.ApplicationDefault(),
            {"projectId": project_id},
        )


def firestore_client():
    initialize_firebase()
    return firestore.client()
