import asyncio

from fastapi import APIRouter
from google import genai

from app.core.config import get_settings
from app.core.firebase import firestore_client, initialize_firebase

router = APIRouter()


@router.get("/health")
async def health():
    settings = get_settings()
    checks = {"backend": "online", "firebase": "unconfigured", "firestore": "unavailable", "gemini": "unconfigured"}
    try:
        await asyncio.to_thread(initialize_firebase)
        await asyncio.to_thread(lambda: firestore_client().collection("schools").limit(1).get())
        checks["firebase"] = "connected"
        checks["firestore"] = "connected"
    except Exception:
        checks["firebase"] = "unavailable"
    if settings.gemini_api_key:
        client = None
        try:
            client = genai.Client(api_key=settings.gemini_api_key)
            await asyncio.wait_for(client.aio.models.get(model=settings.gemini_model), timeout=4)
            checks["gemini"] = "connected"
        except Exception:
            checks["gemini"] = "unavailable"
        finally:
            if client:
                await client.aio.aclose()
    degraded = any(checks[key] in {"unavailable", "unconfigured"} for key in ("firebase", "firestore", "gemini"))
    return {"status": "degraded" if degraded else "ok", "checks": checks}
