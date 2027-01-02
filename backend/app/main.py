"""FastAPI application factory for bhaiAI."""

from __future__ import annotations

from contextlib import asynccontextmanager
import hmac
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
import httpx

from app.api.routes import router
from app.config import (
    APP_NAME,
    APP_VERSION,
    get_access_token,
    get_cors_origins,
    get_data_dir,
    get_db_path,
    get_static_dist_dir,
    load_local_env,
)
from app.db import create_db_session_factory
from app.security.credentials import CredentialStore
from app.services.conversations_repo import ConversationsRepository
from app.services.krutix_auth import (
    SESSION_COOKIE_NAME,
    KrutixAuthRepository,
    SlidingWindowRateLimiter,
)
from app.services.memory_repo import MemoryRepository
from app.services.projects_repo import ProjectsRepository
from app.services.providers import ActiveStreamRegistry
from app.services.settings_repo import SettingsRepository
from app.services.uploads import UploadStore


def create_app(data_dir: Path | None = None) -> FastAPI:
    load_local_env()

    @asynccontextmanager
    async def lifespan(app_instance: FastAPI):
        resolved_dir = data_dir or get_data_dir()
        db_path = get_db_path(resolved_dir)
        session_factory = create_db_session_factory(db_path)
        http_client = httpx.AsyncClient(
            limits=httpx.Limits(max_keepalive_connections=10, max_connections=20),
            timeout=httpx.Timeout(connect=8.0, read=60.0, write=15.0, pool=8.0),
        )
        app_instance.state.data_dir = resolved_dir
        app_instance.state.settings_repo = SettingsRepository(session_factory)
        app_instance.state.conversations_repo = ConversationsRepository(session_factory)
        app_instance.state.memory_repo = MemoryRepository(session_factory)
        app_instance.state.projects_repo = ProjectsRepository(resolved_dir, session_factory)
        app_instance.state.krutix_auth = KrutixAuthRepository(session_factory)
        app_instance.state.auth_rate_limiter = SlidingWindowRateLimiter()
        app_instance.state.api_rate_limiter = SlidingWindowRateLimiter(
            max_requests=60,
            window_sec=60.0,
        )
        app_instance.state.credentials = CredentialStore(resolved_dir)
        app_instance.state.active_streams = ActiveStreamRegistry()
        app_instance.state.uploads = UploadStore(resolved_dir)
        app_instance.state.http_client = http_client
        try:
            yield
        finally:
            await http_client.aclose()

    app = FastAPI(title=APP_NAME, version=APP_VERSION, lifespan=lifespan)

    _PRIVATE_NO_STORE_PREFIXES = (
        "/api/auth",
        "/api/conversations",
        "/api/memories",
        "/api/usage",
        "/api/providers",
        "/api/settings",
        "/api/projects",
        "/api/uploads",
    )

    def _apply_security_headers(request: Request, response: JSONResponse | FileResponse | object):
        headers = getattr(response, "headers", None)
        if headers is None:
            return response
        headers.setdefault("X-Content-Type-Options", "nosniff")
        headers.setdefault("X-Frame-Options", "DENY")
        headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
        headers.setdefault(
            "Permissions-Policy",
            "camera=(), microphone=(self), geolocation=()",
        )
        headers.setdefault("Cross-Origin-Opener-Policy", "same-origin-allow-popups")
        headers.setdefault("X-Permitted-Cross-Domain-Policies", "none")
        if not request.url.path.startswith("/api/"):
            headers.setdefault(
                "Content-Security-Policy",
                "frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'",
            )
        if any(request.url.path.startswith(prefix) for prefix in _PRIVATE_NO_STORE_PREFIXES):
            headers["Cache-Control"] = "private, no-store"
        return response

    @app.middleware("http")
    async def security_and_csrf_middleware(request: Request, call_next):
        if request.method in ("POST", "PUT", "PATCH", "DELETE") and request.url.path.startswith("/api/"):
            origin = request.headers.get("origin", "").strip().rstrip("/")
            if origin:
                allowed = set(get_cors_origins())
                host = request.headers.get("host", "").strip()
                same_host = f"{request.url.scheme}://{host}" if host else ""
                if "*" not in allowed and origin not in allowed and origin != same_host:
                    return _apply_security_headers(
                        request,
                        JSONResponse(
                            status_code=403,
                            content={"detail": "Cross-origin state-changing request rejected by CSRF guard."},
                        ),
                    )

        response = await call_next(request)
        return _apply_security_headers(request, response)

    @app.middleware("http")
    async def optional_access_gate(request: Request, call_next):
        expected_token = get_access_token()
        if (
            expected_token
            and request.method != "OPTIONS"
            and request.url.path.startswith("/api/")
            and request.url.path != "/api/health"
        ):
            provided = request.headers.get("x-bhaiai-token") or request.query_params.get("token")
            has_valid_token = bool(provided and hmac.compare_digest(provided, expected_token))
            has_sso_session = (
                request.method == "GET"
                and request.url.path.startswith("/api/uploads/")
                and app_instance.state.krutix_auth.get_user_for_session(
                    request.cookies.get(SESSION_COOKIE_NAME)
                )
                is not None
            )
            if not has_valid_token and not has_sso_session:
                return _apply_security_headers(
                    request,
                    JSONResponse(
                        status_code=401,
                        content={"detail": "Valid X-BhaiAI-Token header is required for this deployment."},
                    ),
                )
        return await call_next(request)

    cors_origins = get_cors_origins()
    app.add_middleware(
        CORSMiddleware,
        allow_origins=cors_origins,
        allow_credentials=("*" not in cors_origins),
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["Content-Type", "X-BhaiAI-Token", "X-Operator-Secret"],
    )

    app.include_router(router)

    static_dir = get_static_dist_dir()
    if static_dir is not None:
        assets_dir = static_dir / "assets"
        if assets_dir.is_dir():
            app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="assets")

        index_html = static_dir / "index.html"
        static_root = static_dir.resolve()

        @app.get("/{full_path:path}", include_in_schema=False)
        def serve_spa(full_path: str):
            if full_path == "api" or full_path.startswith("api/"):
                raise HTTPException(status_code=404, detail="API endpoint not found")
            if full_path:
                candidate = (static_root / full_path).resolve()
                if candidate.is_file() and candidate.is_relative_to(static_root):
                    return FileResponse(candidate)
            return FileResponse(index_html)

    return app
