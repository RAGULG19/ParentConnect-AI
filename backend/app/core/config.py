import os
from functools import lru_cache
from pathlib import Path
from urllib.parse import urlsplit

from dotenv import load_dotenv
from pydantic_settings import BaseSettings, SettingsConfigDict

ENV_FILE = Path(__file__).resolve().parents[2] / ".env"
# Load backend/.env into os.environ (without overriding shell vars) so libraries
# like firebase-admin that use os.getenv("GOOGLE_APPLICATION_CREDENTIALS") work
# regardless of the current working directory.
load_dotenv(ENV_FILE, override=False)


class Settings(BaseSettings):
    app_env: str = "development"
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"
    cors_origin_regex: str | None = None
    firebase_project_id: str = ""
    gemini_api_key: str = ""
    gemini_model: str = "gemini-3.8-flash"
    gemini_embedding_model: str = "gemini-embedding-001"
    knowledge_query_limit: int = 100
    knowledge_result_limit: int = 5
    request_rate_per_minute: int = 120
    chat_rate_per_minute: int = 12
    max_request_bytes: int = 1_048_576
    log_level: str = "INFO"

    model_config = SettingsConfigDict(env_file=ENV_FILE, extra="ignore")

    @property
    def allowed_origins(self) -> list[str]:
        return [origin.strip().rstrip("/") for origin in self.cors_origins.split(",") if origin.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()


def validate_startup_settings(settings: Settings | None = None) -> None:
    """Reject incomplete production configuration while allowing local degraded mode."""
    settings = settings or get_settings()
    if settings.app_env.lower() not in {"prod", "production"}:
        return

    problems = []
    missing = [
        name for name, value in (
            ("FIREBASE_PROJECT_ID", settings.firebase_project_id),
            ("GEMINI_API_KEY", settings.gemini_api_key),
        ) if not value.strip() or value.strip() in {"replace-me", "your-firebase-project-id"}
    ]
    if missing:
        problems.append(f"missing required settings: {', '.join(missing)}")

    credentials_path = os.environ.get("GOOGLE_APPLICATION_CREDENTIALS")
    if credentials_path and not Path(credentials_path).is_file():
        problems.append("GOOGLE_APPLICATION_CREDENTIALS does not point to an available credentials file")

    origins = settings.allowed_origins
    if not origins:
        problems.append("CORS_ORIGINS must contain at least one HTTPS origin")
    else:
        unsafe_origins = [
            origin for origin in origins
            if origin == "*" or urlsplit(origin).scheme != "https" or not urlsplit(origin).netloc
        ]
        if unsafe_origins:
            problems.append("CORS_ORIGINS must contain only explicit HTTPS origins")

    if problems:
        raise RuntimeError("Invalid production configuration: " + "; ".join(problems))
