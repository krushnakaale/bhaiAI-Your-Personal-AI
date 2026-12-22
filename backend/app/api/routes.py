"""FastAPI router for health, settings, Google Gemini provider verification, usage, and SSE chat."""

from __future__ import annotations

import asyncio
from collections.abc import AsyncIterator
import json
import platform
import sqlite3
import sys
from typing import Any
import uuid

import psutil
from fastapi import APIRouter, Body, HTTPException, Request
from fastapi.responses import JSONResponse, StreamingResponse

from app.config import APP_NAME, APP_VERSION, DEVELOPER, TAGLINE
from app.schemas.chat import (
    ChatStreamRequest,
    ProvidersStatusResponse,
    UsageStatsResponse,
    VerifyGeminiKeyRequest,
    VerifyGeminiKeyResponse,
)
from app.schemas.settings import BhaiAISettings
from app.security.credentials import CredentialStore
from app.services.providers import (
    ActiveStreamRegistry,
    get_live_providers_status,
    probe_gemini,
    stream_gemini_chat,
)
from app.services.settings_repo import SettingsRepository

router = APIRouter(prefix="/api", tags=["bhaiai"])


def _repo(request: Request) -> SettingsRepository:
    return request.app.state.settings_repo


def _creds(request: Request) -> CredentialStore:
    return request.app.state.credentials


def _streams(request: Request) -> ActiveStreamRegistry:
    return request.app.state.active_streams


def _sse_line(event: str, payload: dict[str, Any]) -> str:
    return f"event: {event}\ndata: {json.dumps(payload)}\n\n"


@router.get("/health")
def health(request: Request) -> dict[str, Any]:
    mem = psutil.virtual_memory()
    return {
        "status": "ok",
        "app": APP_NAME,
        "version": APP_VERSION,
        "developer": DEVELOPER,
        "tagline": TAGLINE,
        "architecture": "cloud-gemini-primary",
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


@router.get("/usage", response_model=UsageStatsResponse)
def get_usage(request: Request) -> UsageStatsResponse:
    repo = _repo(request)
    settings = repo.get()
    return repo.get_usage_stats(settings.ai_models.monthly_token_limit)


@router.post("/usage/reset", response_model=UsageStatsResponse)
def reset_usage(request: Request) -> UsageStatsResponse:
    repo = _repo(request)
    repo.reset_usage_stats()
    settings = repo.get()
    return repo.get_usage_stats(settings.ai_models.monthly_token_limit)


@router.get("/providers/status", response_model=ProvidersStatusResponse)
async def providers_status(request: Request) -> ProvidersStatusResponse:
    settings = _repo(request).get()
    return await get_live_providers_status(settings, _creds(request))


@router.post("/providers/gemini/verify", response_model=VerifyGeminiKeyResponse)
async def verify_gemini(
    request: Request,
    payload: VerifyGeminiKeyRequest,
) -> VerifyGeminiKeyResponse:
    repo = _repo(request)
    settings = repo.get()
    status_item, models = await probe_gemini(
        payload.api_key.strip(),
        prefer_free_tier=settings.ai_models.prefer_free_tier,
        allow_paid_models=settings.ai_models.allow_paid_models,
    )
    if status_item.status != "ready":
        return VerifyGeminiKeyResponse(
            ok=False,
            saved=False,
            message=status_item.message,
            models=[],
        )

    saved = False
    if payload.save:
        _creds(request).set_secret("gemini", payload.api_key.strip())
        saved = True
        selectable = [m for m in models if m.available]
        if selectable and not any(m.id == settings.ai_models.default_model for m in selectable):
            repo.patch({"ai_models": {"default_provider": "gemini", "default_model": selectable[0].id}})

    return VerifyGeminiKeyResponse(
        ok=True,
        saved=saved,
        message=status_item.message,
        models=models,
    )


@router.post("/providers/gemini/test", response_model=VerifyGeminiKeyResponse)
async def test_saved_gemini(request: Request) -> VerifyGeminiKeyResponse:
    api_key = _creds(request).get_secret("gemini")
    if not api_key:
        return VerifyGeminiKeyResponse(
            ok=False,
            saved=False,
            message="No saved Gemini API key found. Paste and save a key first.",
            models=[],
        )
    settings = _repo(request).get()
    status_item, models = await probe_gemini(
        api_key,
        prefer_free_tier=settings.ai_models.prefer_free_tier,
        allow_paid_models=settings.ai_models.allow_paid_models,
    )
    return VerifyGeminiKeyResponse(
        ok=status_item.status == "ready",
        saved=True,
        message=status_item.message,
        models=models,
    )


@router.delete("/providers/gemini/key")
def delete_gemini_key(request: Request) -> dict[str, bool]:
    removed = _creds(request).delete_secret("gemini")
    return {"removed": removed}


@router.post("/chat/cancel/{request_id}")
def cancel_chat(request: Request, request_id: str) -> dict[str, Any]:
    cancelled = _streams(request).cancel(request_id)
    return {"request_id": request_id, "cancelled": cancelled}


@router.post("/chat/stream")
async def chat_stream(request: Request, payload: ChatStreamRequest) -> StreamingResponse:
    repo = _repo(request)
    settings = repo.get()
    credentials = _creds(request)
    registry = _streams(request)

    req_id = payload.request_id or f"req_{uuid.uuid4().hex[:10]}"
    temperature = (
        payload.temperature
        if payload.temperature is not None
        else settings.ai_models.temperature
    )
    timeout_sec = (
        payload.timeout_sec
        if payload.timeout_sec is not None
        else settings.ai_models.timeout_sec
    )

    api_key = credentials.get_secret("gemini")
    if not api_key:
        raise HTTPException(
            status_code=400,
            detail="No Gemini API key configured. Add and verify your key in Settings -> AI Models.",
        )

    cancel_event = registry.register(req_id)

    async def event_generator() -> AsyncIterator[str]:
        active_model_id = payload.model_id
        try:
            yield _sse_line(
                "start",
                {
                    "request_id": req_id,
                    "provider_id": "gemini",
                    "model_id": active_model_id,
                },
            )

            upstream = stream_gemini_chat(
                api_key=api_key,
                model_id=payload.model_id,
                messages=payload.messages,
                settings=settings,
                temperature=temperature,
                timeout_sec=timeout_sec,
                cancel_event=cancel_event,
            )

            async for item in upstream:
                if await request.is_disconnected():
                    cancel_event.set()
                    break
                data = dict(item.data)
                data["request_id"] = req_id
                if data.get("model_id"):
                    active_model_id = str(data["model_id"])
                yield _sse_line(item.event, data)

                if item.event == "done":
                    usage = data.get("usage") or {}
                    repo.record_usage(
                        provider_id="gemini",
                        model_id=active_model_id,
                        prompt_tokens=int(usage.get("prompt_tokens") or 0),
                        completion_tokens=int(usage.get("completion_tokens") or 0),
                        total_tokens=int(usage.get("total_tokens") or 0),
                        status=str(data.get("finish_reason") or "complete"),
                    )
        except asyncio.CancelledError:
            cancel_event.set()
            yield _sse_line("done", {"request_id": req_id, "finish_reason": "cancelled"})
        finally:
            registry.unregister(req_id)

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )
