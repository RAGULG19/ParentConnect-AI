from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi import Request
from fastapi.responses import JSONResponse
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware

from app.api.routes import academics, analytics, announcements, assistant, classes, communications, health, knowledge, notifications, profile, students, users
from app.core.config import get_settings, validate_startup_settings
from app.core.logging_config import configure_logging
from app.middleware.security import RequestGuardMiddleware


@asynccontextmanager
async def lifespan(_: FastAPI):
    configure_logging()
    validate_startup_settings(settings)
    yield


settings = get_settings()
app = FastAPI(title="ParentConnect AI API", version="1.0.0", lifespan=lifespan)
app.add_middleware(RequestGuardMiddleware)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.allowed_origins,
    allow_origin_regex=settings.cors_origin_regex,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "X-Request-ID"],
)
v1 = "/api/v1"
for route in (health.router, profile.router, students.router, classes.router, academics.attendance_router,
              academics.marks_router, academics.exams_router, announcements.router,
              knowledge.router, notifications.router, communications.router, analytics.router, users.router,
              assistant.router):
    app.include_router(route, prefix=v1)


@app.exception_handler(Exception)
async def unhandled_error(_: Request, exc: Exception):
    import logging
    logging.getLogger("parentconnect.errors").exception("Unhandled API exception", exc_info=exc)
    return JSONResponse({"detail": "An unexpected server error occurred"}, status_code=500)


@app.exception_handler(RequestValidationError)
async def validation_error(_: Request, exc: RequestValidationError):
    return JSONResponse({"detail": [{"location": error.get("loc", []), "message": error.get("msg", "Invalid value"),
                                     "type": error.get("type", "value_error")} for error in exc.errors()]}, status_code=422)
