"""FastAPI application factory for bhaiAI."""

from __future__ import annotations

from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
import httpx

from app.api.routes import router
from app.config import APP_NAME, APP_VERSION, get_data_dir, get_db_path
from app.db import create_db_session_factory
from app.security.credentials import CredentialStore
from app.services.providers import ActiveStreamRegistry
from app.services.settings_repo import SettingsRepository
from app.services.uploads import UploadStore


def create_app(data_dir: Path | None = None) -> FastAPI:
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
        app_instance.state.credentials = CredentialStore(resolved_dir)
        app_instance.state.active_streams = ActiveStreamRegistry()
        app_instance.state.uploads = UploadStore(resolved_dir)
        app_instance.state.http_client = http_client
        try:
            yield
        finally:
            await http_client.aclose()

    app = FastAPI(title=APP_NAME, version=APP_VERSION, lifespan=lifespan)

    app.add_middleware(
        CORSMiddleware,
        allow_origins=[
            "http://127.0.0.1:5173",
            "http://localhost:5173",
            "http://127.0.0.1:4173",
            "http://localhost:4173",
        ],
        allow_credentials=False,
        allow_methods=["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["Content-Type"],
    )

    app.include_router(router)
    return app
