"""FastAPI router for health, settings, and model catalog."""

from __future__ import annotations

import platform
import sqlite3
import sys
from typing import Any

import psutil
from fastapi import APIRouter, Body, HTTPException, Request
from fastapi.responses import JSONResponse

from app.config import APP_NAME, APP_VERSION, DEVELOPER, TAGLINE
from app.schemas.settings import BhaiAISettings, ModelCatalogResponse
from app.services.model_catalog import build_model_catalog
from app.services.settings_repo import SettingsRepository

router = APIRouter(prefix="/api", tags=["bhaiai"])


def _repo(request: Request) -> SettingsRepository:
    return request.app.state.settings_repo


@router.get("/health")
def health(request: Request) -> dict[str, Any]:
    mem = psutil.virtual_memory()
    return {
        "status": "ok",
        "app": APP_NAME,
        "version": APP_VERSION,
        "developer": DEVELOPER,
        "tagline": TAGLINE,
        "phase": "01-02",
        "runtime": {
            "python": sys.version.split()[0],
            "platform": platform.system(),
            "sqlite": sqlite3.sqlite_version,
            "cpu_count": psutil.cpu_count(logical=True),
            "ram_total_gb": round(mem.total / (1024**3), 2),
        },
        "data_dir": str(request.app.state.data_dir),
    }


@router.get("/settings", response_model=BhaiAISettings)
def get_settings(request: Request) -> BhaiAISettings:
    return _repo(request).get()


@router.patch("/settings", response_model=BhaiAISettings)
def patch_settings(
    request: Request,
    payload: dict[str, Any] = Body(...),
) -> BhaiAISettings:
    try:
        return _repo(request).patch(payload)
    except Exception as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@router.post("/settings/reset", response_model=BhaiAISettings)
def reset_settings(request: Request) -> BhaiAISettings:
    return _repo(request).reset()


@router.get("/settings/export")
def export_settings(request: Request) -> JSONResponse:
    settings = _repo(request).get()
    return JSONResponse(
        content=settings.model_dump(),
        headers={"Content-Disposition": 'attachment; filename="bhaiai-settings.json"'},
    )


@router.get("/models/catalog", response_model=ModelCatalogResponse)
def get_model_catalog() -> ModelCatalogResponse:
    return build_model_catalog()
