import asyncio
import logging
import time
from collections import defaultdict, deque
from uuid import uuid4

from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request
from starlette.responses import JSONResponse

from app.core.config import get_settings

logger = logging.getLogger("parentconnect.requests")


class RequestGuardMiddleware(BaseHTTPMiddleware):
    """Small single-process guard; deploy behind a shared rate limiter at scale."""

    def __init__(self, app):
        super().__init__(app)
        self._hits: dict[str, deque[float]] = defaultdict(deque)
        self._lock = asyncio.Lock()

    async def dispatch(self, request: Request, call_next):
        request_id = request.headers.get("X-Request-ID", "")
        if not request_id or len(request_id) > 80 or not request_id.replace("-", "").isalnum():
            request_id = uuid4().hex
        request.state.request_id = request_id
        started = time.perf_counter()
        settings = get_settings()
        length = request.headers.get("content-length")
        if length and length.isdigit() and int(length) > settings.max_request_bytes:
            response = JSONResponse({"detail": "Request body is too large"}, status_code=413)
            return self._finish(request, response, started)
        if request.method == "OPTIONS":
            return await call_next(request)
        client = request.client.host if request.client else "unknown"
        bucket = f"{client}:{request.url.path}"
        limit = settings.chat_rate_per_minute if request.url.path.endswith("/assistant/chat") else settings.request_rate_per_minute
        now = time.monotonic()
        async with self._lock:
            hits = self._hits[bucket]
            while hits and now - hits[0] > 60:
                hits.popleft()
            if len(hits) >= limit:
                response = JSONResponse({"detail": "Too many requests; please retry shortly"}, status_code=429,
                                        headers={"Retry-After": "60"})
                return self._finish(request, response, started)
            hits.append(now)
            if len(self._hits) > 10000:
                self._hits = defaultdict(deque, {key: value for key, value in self._hits.items() if value})
        response = await call_next(request)
        return self._finish(request, response, started)

    @staticmethod
    def _finish(request: Request, response, started: float):
        request_id = request.state.request_id
        response.headers["X-Request-ID"] = request_id
        status = response.status_code
        route = request.scope.get("route")
        endpoint = getattr(route, "path", request.url.path)
        logger.info("http_request", extra={
            "request_id": request_id,
            "user_id": getattr(request.state, "user_id", None),
            "role": getattr(request.state, "role", None),
            "endpoint": endpoint,
            "status": status,
            "latency_ms": round((time.perf_counter() - started) * 1000, 2),
            "error_category": "server_error" if status >= 500 else "client_error" if status >= 400 else None,
        })
        return response
