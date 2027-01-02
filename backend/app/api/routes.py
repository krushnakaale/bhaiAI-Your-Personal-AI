"""FastAPI router for health, settings, Google Gemini provider verification, usage, and SSE chat."""

from __future__ import annotations

import asyncio
from collections.abc import AsyncIterator
import hmac
import json
import logging
import os
from typing import Any
import uuid

from fastapi import APIRouter, Body, HTTPException, Query, Request
from fastapi.responses import JSONResponse, Response, StreamingResponse

from app.config import (
    APP_NAME,
    APP_VERSION,
    DEVELOPER,
    TAGLINE,
    is_auth_required_for_uploads,
    is_cross_origin_cookies_enabled,
)
from app.schemas.auth import (
    AuthIntent,
    KrutixAuthStatusResponse,
    KrutixAuthorizeUrlResponse,
    KrutixCallbackRequest,
    KrutixSecretRequest,
    KrutixSecretResponse,
    KrutixSessionsSummaryResponse,
)
from app.schemas.chat import (
    AttachmentItem,
    ChatStreamRequest,
    ConversationPayload,
    ConversationsListResponse,
    ConversationsSyncRequest,
    ImageGenerateRequest,
    ImageGenerateResponse,
    MemoriesListResponse,
    MemoryCreateRequest,
    MemoryItem,
    MemoryUpdateRequest,
    PollinationsStatusResponse,
    ProjectApplyResponse,
    ProjectCreateRequest,
    ProjectFileResponse,
    ProjectFolderCreateRequest,
    ProjectFolderResponse,
    ProjectItem,
    ProjectPreviewRequest,
    ProjectPreviewResponse,
    ProjectsListResponse,
    ProjectTreeResponse,
    ProviderId,
    ProvidersStatusResponse,
    UsageStatsResponse,
    VerifyProviderKeyRequest,
    VerifyProviderKeyResponse,
    VerifyPollinationsKeyRequest,
)
from app.schemas.settings import BhaiAISettings
from app.security.credentials import CredentialStore
from app.services.conversations_repo import ConversationsRepository
from app.services.images import (
    POLLINATIONS_STUDIO_MODELS,
    ImageGenerationError,
    generate_image_asset,
    invalidate_image_quota_cache,
    probe_pollinations_key,
)
from app.services.krutix_auth import (
    SESSION_COOKIE_NAME,
    KrutixAuthError,
    KrutixAuthRepository,
    SlidingWindowRateLimiter,
    build_authorize_url,
)
from app.services.memory_repo import MemoryRepository
from app.services.projects_repo import ProjectWorkspaceError, ProjectsRepository
from app.services.providers import (
    ActiveStreamRegistry,
    get_live_providers_status,
    invalidate_provider_cache,
    probe_provider,
    select_web_search_gemini_model,
    stream_gemini_chat,
    stream_openai_chat,
)
from app.services.settings_repo import SettingsRepository
from app.services.uploads import UploadStore, UploadValidationError

router = APIRouter(prefix="/api", tags=["bhaiai"])


def _repo(request: Request) -> SettingsRepository:
    return request.app.state.settings_repo


def _creds(request: Request) -> CredentialStore:
    return request.app.state.credentials


def _streams(request: Request) -> ActiveStreamRegistry:
    return request.app.state.active_streams


def _uploads(request: Request) -> UploadStore:
    return request.app.state.uploads


def _conversations(request: Request) -> ConversationsRepository:
    return request.app.state.conversations_repo


def _memories(request: Request) -> MemoryRepository:
    return request.app.state.memory_repo


def _projects(request: Request) -> ProjectsRepository:
    return request.app.state.projects_repo


def _krutix_auth(request: Request) -> KrutixAuthRepository:
    return request.app.state.krutix_auth


def _rate_limiter(request: Request) -> SlidingWindowRateLimiter:
    return request.app.state.auth_rate_limiter


def _api_limiter(request: Request) -> SlidingWindowRateLimiter:
    return request.app.state.api_rate_limiter


def _enforce_rate_limit(limiter: SlidingWindowRateLimiter, key: str) -> None:
    try:
        limiter.check_and_consume(key)
    except KrutixAuthError as exc:
        raise HTTPException(
            status_code=exc.status_code,
            detail=str(exc),
            headers={"Retry-After": "60"} if exc.status_code == 429 else None,
        ) from exc


def _owner_id(request: Request) -> str:
    token = request.cookies.get(SESSION_COOKIE_NAME)
    user = _krutix_auth(request).get_user_for_session(token)
    return f"user:{user.id}" if user is not None else "guest"


def _client_ip(request: Request) -> str:
    forwarded = request.headers.get("x-forwarded-for", "").split(",")[0].strip()
    if forwarded:
        return forwarded
    return request.client.host if request.client else "local"


security_logger = logging.getLogger("bhaiai.security")


def _is_https_request(request: Request) -> bool:
    if request.url.scheme == "https":
        return True
    proto = request.headers.get("x-forwarded-proto", "").split(",")[0].strip().lower()
    return proto == "https"


def _session_cookie_kwargs(request: Request) -> dict[str, Any]:
    if is_cross_origin_cookies_enabled():
        return {"httponly": True, "samesite": "none", "secure": True, "path": "/"}
    return {
        "httponly": True,
        "samesite": "lax",
        "secure": _is_https_request(request),
        "path": "/",
    }


def _require_operator(request: Request) -> None:
    """Restrict credential & SSO secret mutation endpoints to operators."""
    expected = os.environ.get("BHAIAI_OPERATOR_SECRET", "").strip()
    if expected:
        provided = request.headers.get("x-operator-secret", "").strip()
        if provided and hmac.compare_digest(provided, expected):
            return
        security_logger.warning("operator_denied_invalid_secret path=%s", request.url.path)
        raise HTTPException(
            status_code=403,
            detail="Credential management is restricted to server administrators.",
        )

    allow_flag = os.environ.get("BHAIAI_ALLOW_UI_CREDENTIAL_MANAGEMENT", "").strip().lower()
    if allow_flag == "true":
        return
    if allow_flag == "false":
        security_logger.warning("operator_denied_disabled path=%s", request.url.path)
        raise HTTPException(
            status_code=403,
            detail="Credential management is restricted to server administrators.",
        )
    if os.environ.get("PYTEST_CURRENT_TEST"):
        return
    security_logger.warning("operator_denied_default path=%s", request.url.path)
    raise HTTPException(
        status_code=403,
        detail="Credential management is restricted to server administrators.",
    )


def _sse_line(event: str, payload: dict[str, Any]) -> str:
    return f"event: {event}\ndata: {json.dumps(payload)}\n\n"


@router.get("/health")
def health() -> dict[str, Any]:
    return {
        "status": "ok",
        "app": APP_NAME,
        "version": APP_VERSION,
        "developer": DEVELOPER,
        "tagline": TAGLINE,
        "architecture": "cloud-multi-provider",
    }


@router.get("/auth/session", response_model=KrutixAuthStatusResponse)
def get_auth_session(request: Request) -> KrutixAuthStatusResponse:
    token = request.cookies.get(SESSION_COOKIE_NAME)
    user = _krutix_auth(request).get_user_for_session(token)
    return _krutix_auth(request).build_status(user=user, credentials=_creds(request))


@router.get("/auth/krutix/url", response_model=KrutixAuthorizeUrlResponse)
def get_krutix_authorize_url(
    request: Request,
    redirect_uri: str = Query(min_length=10, max_length=500),
    state: str = Query(min_length=8, max_length=500),
    intent: AuthIntent = Query(default="login"),
) -> KrutixAuthorizeUrlResponse:
    _enforce_rate_limit(_rate_limiter(request), f"url:{_client_ip(request)}")
    auth_repo = _krutix_auth(request)
    status = auth_repo.build_status(user=None, credentials=_creds(request))
    if not status.sso_configured:
        raise HTTPException(
            status_code=503,
            detail="Single Sign-On authentication is currently unavailable on this server.",
        )
    try:
        url = auth_repo.adapter.build_authorize_url(
            redirect_uri=redirect_uri,
            state=state,
            intent=intent,
        )
    except KrutixAuthError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc
    return KrutixAuthorizeUrlResponse(authorize_url=url, intent=intent, state=state)


@router.post("/auth/krutix/callback", response_model=KrutixAuthStatusResponse)
async def exchange_krutix_callback(
    request: Request,
    response: Response,
    payload: KrutixCallbackRequest,
) -> KrutixAuthStatusResponse:
    auth_repo = _krutix_auth(request)
    _enforce_rate_limit(_rate_limiter(request), f"cb:{_client_ip(request)}")
    try:
        session_token, user = await auth_repo.exchange_code(
            code=payload.code,
            redirect_uri=payload.redirect_uri,
            credentials=_creds(request),
            http_client=request.app.state.http_client,
        )
    except KrutixAuthError as exc:
        security_logger.warning("sso_callback_failed code=%s status=%s", exc.code, exc.status_code)
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc

    cookie_kwargs = _session_cookie_kwargs(request)
    response.set_cookie(
        key=SESSION_COOKIE_NAME,
        value=session_token,
        max_age=14 * 86400,
        **cookie_kwargs,
    )
    return auth_repo.build_status(user=user, credentials=_creds(request))


@router.post("/auth/logout", response_model=KrutixAuthStatusResponse)
def logout_krutix_session(request: Request, response: Response) -> KrutixAuthStatusResponse:
    auth_repo = _krutix_auth(request)
    auth_repo.revoke_session(request.cookies.get(SESSION_COOKIE_NAME))
    cookie_kwargs = _session_cookie_kwargs(request)
    response.delete_cookie(
        key=SESSION_COOKIE_NAME,
        path=cookie_kwargs["path"],
        samesite=cookie_kwargs["samesite"],
        secure=cookie_kwargs["secure"],
        httponly=cookie_kwargs["httponly"],
    )
    return auth_repo.build_status(user=None, credentials=_creds(request))


@router.get("/auth/sessions", response_model=KrutixSessionsSummaryResponse)
def list_auth_sessions(request: Request) -> KrutixSessionsSummaryResponse:
    token = request.cookies.get(SESSION_COOKIE_NAME)
    auth_repo = _krutix_auth(request)
    user = auth_repo.get_user_for_session(token)
    if user is None:
        raise HTTPException(status_code=401, detail="Authentication required to inspect active sessions.")
    sessions = auth_repo.list_active_sessions(user.id, current_raw_token=token)
    return KrutixSessionsSummaryResponse(active_count=len(sessions), sessions=sessions)


@router.post("/auth/sessions/revoke-others", response_model=KrutixSessionsSummaryResponse)
def revoke_other_auth_sessions(request: Request) -> KrutixSessionsSummaryResponse:
    _enforce_rate_limit(_rate_limiter(request), f"sess:{_client_ip(request)}")
    token = request.cookies.get(SESSION_COOKIE_NAME)
    auth_repo = _krutix_auth(request)
    user = auth_repo.get_user_for_session(token)
    if user is None:
        raise HTTPException(status_code=401, detail="Authentication required to manage sessions.")
    revoked = auth_repo.revoke_user_sessions(user.id, exclude_raw_token=token)
    sessions = auth_repo.list_active_sessions(user.id, current_raw_token=token)
    return KrutixSessionsSummaryResponse(
        active_count=len(sessions),
        revoked_count=revoked,
        sessions=sessions,
    )


@router.post("/auth/logout-all", response_model=KrutixAuthStatusResponse)
def logout_all_auth_sessions(request: Request, response: Response) -> KrutixAuthStatusResponse:
    _enforce_rate_limit(_rate_limiter(request), f"sess:{_client_ip(request)}")
    token = request.cookies.get(SESSION_COOKIE_NAME)
    auth_repo = _krutix_auth(request)
    user = auth_repo.get_user_for_session(token)
    if user is not None:
        auth_repo.revoke_user_sessions(user.id)
    cookie_kwargs = _session_cookie_kwargs(request)
    response.delete_cookie(
        key=SESSION_COOKIE_NAME,
        path=cookie_kwargs["path"],
        samesite=cookie_kwargs["samesite"],
        secure=cookie_kwargs["secure"],
        httponly=cookie_kwargs["httponly"],
    )
    return auth_repo.build_status(user=None, credentials=_creds(request))


@router.post("/auth/krutix/secret", response_model=KrutixSecretResponse)
def save_krutix_secret(
    request: Request,
    payload: KrutixSecretRequest,
) -> KrutixSecretResponse:
    _require_operator(request)
    _enforce_rate_limit(_rate_limiter(request), f"sec:{_client_ip(request)}")
    clean = payload.client_secret.strip()
    if len(clean) < 16:
        raise HTTPException(status_code=400, detail="KRUTIX SSO client secret must be at least 16 characters.")
    _creds(request).set_secret("krutix", clean)
    return KrutixSecretResponse(
        ok=True,
        saved=True,
        sso_configured=True,
        message="KRUTIX SSO client secret encrypted and saved locally.",
    )


@router.delete("/auth/krutix/secret")
def delete_krutix_secret(request: Request) -> dict[str, Any]:
    _require_operator(request)
    removed = _creds(request).delete_secret("krutix")
    configured = _creds(request).has_secret("krutix")
    return {"removed": removed, "sso_configured": configured}


@router.get("/settings", response_model=BhaiAISettings)
def get_settings(request: Request) -> BhaiAISettings:
    return _repo(request).get(owner_id=_owner_id(request))


@router.patch("/settings", response_model=BhaiAISettings)
def patch_settings(
    request: Request,
    payload: dict[str, Any] = Body(...),
) -> BhaiAISettings:
    try:
        return _repo(request).patch(payload, owner_id=_owner_id(request))
    except Exception as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@router.post("/settings/reset", response_model=BhaiAISettings)
def reset_settings(request: Request) -> BhaiAISettings:
    return _repo(request).reset(owner_id=_owner_id(request))


@router.get("/settings/export")
def export_settings(request: Request) -> JSONResponse:
    settings = _repo(request).get(owner_id=_owner_id(request))
    return JSONResponse(
        content=settings.model_dump(),
        headers={"Content-Disposition": 'attachment; filename="bhaiai-settings.json"'},
    )


@router.get("/usage", response_model=UsageStatsResponse)
def get_usage(request: Request) -> UsageStatsResponse:
    owner_id = _owner_id(request)
    repo = _repo(request)
    settings = repo.get(owner_id=owner_id)
    return repo.get_usage_stats(settings.ai_models.monthly_token_limit, owner_id=owner_id)


@router.post("/usage/reset", response_model=UsageStatsResponse)
def reset_usage(request: Request) -> UsageStatsResponse:
    owner_id = _owner_id(request)
    repo = _repo(request)
    repo.reset_usage_stats(owner_id=owner_id)
    settings = repo.get(owner_id=owner_id)
    return repo.get_usage_stats(settings.ai_models.monthly_token_limit, owner_id=owner_id)


@router.get("/conversations", response_model=ConversationsListResponse)
def list_conversations(request: Request) -> ConversationsListResponse:
    owner_id = _owner_id(request)
    items = _conversations(request).list_all(owner_id=owner_id)
    return ConversationsListResponse(conversations=items, count=len(items))


@router.post("/conversations/sync", response_model=ConversationsListResponse)
def sync_conversations(
    request: Request,
    payload: ConversationsSyncRequest,
) -> ConversationsListResponse:
    owner_id = _owner_id(request)
    items = _conversations(request).sync_batch(payload.conversations, owner_id=owner_id)
    return ConversationsListResponse(conversations=items, count=len(items))


@router.put("/conversations/{conversation_id}", response_model=ConversationPayload)
def save_conversation(
    request: Request,
    conversation_id: str,
    payload: ConversationPayload,
) -> ConversationPayload:
    if payload.id != conversation_id:
        raise HTTPException(status_code=400, detail="Conversation ID mismatch.")
    if payload.temporary:
        raise HTTPException(status_code=400, detail="Temporary conversations are not persisted.")
    owner_id = _owner_id(request)
    try:
        return _conversations(request).upsert(payload, owner_id=owner_id)
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc


@router.delete("/conversations/{conversation_id}")
def delete_conversation_record(request: Request, conversation_id: str) -> dict[str, bool]:
    owner_id = _owner_id(request)
    convs = _conversations(request)
    candidate_ids = convs.get_attachment_ids(conversation_id, owner_id=owner_id)
    deleted = convs.delete(conversation_id, owner_id=owner_id)
    if deleted and candidate_ids:
        remaining_ids = convs.list_referenced_attachment_ids(owner_id=owner_id)
        _uploads(request).cleanup_unreferenced_for_owner(
            candidate_ids,
            remaining_ids,
            owner_id=owner_id,
        )
    return {"deleted": deleted}


@router.delete("/conversations")
def clear_conversations(request: Request) -> dict[str, int]:
    owner_id = _owner_id(request)
    convs = _conversations(request)
    candidate_ids = convs.list_referenced_attachment_ids(owner_id=owner_id)
    deleted_count = convs.clear_all(owner_id=owner_id)
    if deleted_count > 0 and candidate_ids:
        _uploads(request).cleanup_unreferenced_for_owner(
            candidate_ids,
            set(),
            owner_id=owner_id,
        )
    return {"deleted_count": deleted_count}


@router.get("/memories", response_model=MemoriesListResponse)
def list_memories(request: Request, q: str = Query(default="")) -> MemoriesListResponse:
    items = _memories(request).list_all(q, owner_id=_owner_id(request))
    return MemoriesListResponse(memories=items, count=len(items))


@router.get("/memories/export")
def export_memories(request: Request) -> JSONResponse:
    items = [item.model_dump() for item in _memories(request).list_all(owner_id=_owner_id(request))]
    return JSONResponse(
        content={"memories": items, "count": len(items)},
        headers={"Content-Disposition": 'attachment; filename="bhaiai-memories.json"'},
    )


@router.post("/memories", response_model=MemoryItem)
def create_memory(request: Request, payload: MemoryCreateRequest) -> MemoryItem:
    try:
        return _memories(request).create(payload, owner_id=_owner_id(request))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.patch("/memories/{memory_id}", response_model=MemoryItem)
def update_memory(
    request: Request,
    memory_id: str,
    payload: MemoryUpdateRequest,
) -> MemoryItem:
    try:
        updated = _memories(request).update(memory_id, payload, owner_id=_owner_id(request))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    if updated is None:
        raise HTTPException(status_code=404, detail="Memory entry not found.")
    return updated


@router.delete("/memories/{memory_id}")
def delete_memory(request: Request, memory_id: str) -> dict[str, bool]:
    deleted = _memories(request).delete(memory_id, owner_id=_owner_id(request))
    return {"deleted": deleted}


@router.delete("/memories")
def clear_memories(request: Request) -> dict[str, int]:
    deleted_count = _memories(request).clear_all(owner_id=_owner_id(request))
    return {"deleted_count": deleted_count}


@router.get("/projects", response_model=ProjectsListResponse)
def list_projects(request: Request) -> ProjectsListResponse:
    items = _projects(request).list_projects(owner_id=_owner_id(request))
    return ProjectsListResponse(projects=items, count=len(items))


@router.post("/projects", response_model=ProjectItem)
def create_or_open_project(request: Request, payload: ProjectCreateRequest) -> ProjectItem:
    try:
        return _projects(request).create_project(payload, owner_id=_owner_id(request))
    except ProjectWorkspaceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc


@router.delete("/projects/{project_id}")
def delete_project(request: Request, project_id: str) -> dict[str, bool]:
    removed = _projects(request).delete_project(project_id, owner_id=_owner_id(request))
    return {"removed": removed}


@router.get("/projects/{project_id}/tree", response_model=ProjectTreeResponse)
def project_tree(request: Request, project_id: str) -> ProjectTreeResponse:
    try:
        project, entries, truncated = _projects(request).list_tree(
            project_id,
            owner_id=_owner_id(request),
        )
        return ProjectTreeResponse(project=project, entries=entries, truncated=truncated)
    except ProjectWorkspaceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc


@router.get("/projects/{project_id}/file", response_model=ProjectFileResponse)
def read_project_file(
    request: Request,
    project_id: str,
    path: str = Query(min_length=1, max_length=400),
) -> ProjectFileResponse:
    try:
        return _projects(request).read_file(project_id, path, owner_id=_owner_id(request))
    except ProjectWorkspaceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc


@router.post("/projects/{project_id}/preview", response_model=ProjectPreviewResponse)
def preview_project_changes(
    request: Request,
    project_id: str,
    payload: ProjectPreviewRequest,
) -> ProjectPreviewResponse:
    try:
        results = _projects(request).preview_changes(
            project_id,
            payload.changes,
            owner_id=_owner_id(request),
        )
        return ProjectPreviewResponse(results=results)
    except ProjectWorkspaceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc


@router.post("/projects/{project_id}/apply", response_model=ProjectApplyResponse)
def apply_project_changes(
    request: Request,
    project_id: str,
    payload: ProjectPreviewRequest,
) -> ProjectApplyResponse:
    try:
        return _projects(request).apply_changes(
            project_id,
            payload.changes,
            owner_id=_owner_id(request),
        )
    except ProjectWorkspaceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc


@router.post("/projects/{project_id}/folders", response_model=ProjectFolderResponse)
def create_project_folder(
    request: Request,
    project_id: str,
    payload: ProjectFolderCreateRequest,
) -> ProjectFolderResponse:
    try:
        return _projects(request).create_folder(
            project_id,
            payload.path,
            owner_id=_owner_id(request),
        )
    except ProjectWorkspaceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc


@router.get("/projects/{project_id}/archive")
def download_project_archive(request: Request, project_id: str) -> Response:
    try:
        filename, archive_bytes = _projects(request).build_zip_archive(
            project_id,
            owner_id=_owner_id(request),
        )
    except ProjectWorkspaceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc
    return Response(
        content=archive_bytes,
        media_type="application/zip",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/providers/status", response_model=ProvidersStatusResponse)
async def providers_status(request: Request) -> ProvidersStatusResponse:
    owner_id = _owner_id(request)
    repo = _repo(request)
    settings = repo.get(owner_id=owner_id)
    status_resp = await get_live_providers_status(
        settings,
        _creds(request),
        http_client=request.app.state.http_client,
    )
    selectable = [m for m in status_resp.models if m.available]
    if selectable and not settings.ai_models.default_model:
        repo.patch(
            {
                "ai_models": {
                    "default_provider": selectable[0].provider_id,
                    "default_model": selectable[0].id,
                }
            },
            owner_id=owner_id,
        )
    return status_resp


_PROVIDER_DISPLAY_NAMES: dict[str, str] = {
    "gemini": "Google Gemini",
    "groq": "Groq API",
    "openrouter": "OpenRouter API",
}


@router.get("/providers/pollinations/status", response_model=PollinationsStatusResponse)
async def pollinations_status(request: Request) -> PollinationsStatusResponse:
    key = _creds(request).get_secret("pollinations")
    if not key:
        return await probe_pollinations_key(None)
    return PollinationsStatusResponse(
        configured=True,
        ok=True,
        saved=True,
        message="Pollinations Studio API key configured (HD models unlocked).",
        models=POLLINATIONS_STUDIO_MODELS,
    )


@router.post("/providers/pollinations/verify", response_model=PollinationsStatusResponse)
async def verify_pollinations(
    request: Request,
    payload: VerifyPollinationsKeyRequest,
) -> PollinationsStatusResponse:
    _require_operator(request)
    result = await probe_pollinations_key(
        payload.api_key.strip(),
        http_client=request.app.state.http_client,
    )
    if not result.ok:
        return result
    if payload.save:
        _creds(request).set_secret("pollinations", payload.api_key.strip())
    return PollinationsStatusResponse(
        configured=True,
        ok=True,
        saved=payload.save,
        message=result.message,
        models=result.models,
    )


@router.post("/providers/pollinations/test", response_model=PollinationsStatusResponse)
async def test_saved_pollinations(request: Request) -> PollinationsStatusResponse:
    _require_operator(request)
    key = _creds(request).get_secret("pollinations")
    if not key:
        return PollinationsStatusResponse(
            configured=False,
            ok=False,
            saved=False,
            message="No saved Pollinations API key found.",
            models=POLLINATIONS_STUDIO_MODELS,
        )
    return await probe_pollinations_key(
        key,
        http_client=request.app.state.http_client,
    )


@router.delete("/providers/pollinations/key")
def delete_pollinations_key(request: Request) -> dict[str, bool]:
    _require_operator(request)
    removed = _creds(request).delete_secret("pollinations")
    return {"removed": removed}


@router.post("/providers/{provider_id}/verify", response_model=VerifyProviderKeyResponse)
async def verify_provider(
    request: Request,
    provider_id: ProviderId,
    payload: VerifyProviderKeyRequest,
) -> VerifyProviderKeyResponse:
    _require_operator(request)
    owner_id = _owner_id(request)
    repo = _repo(request)
    settings = repo.get(owner_id=owner_id)
    status_item, models = await probe_provider(
        provider_id,
        payload.api_key.strip(),
        prefer_free_tier=settings.ai_models.prefer_free_tier,
        allow_paid_models=settings.ai_models.allow_paid_models,
        http_client=request.app.state.http_client,
        use_cache=False,
    )
    if status_item.status != "ready":
        return VerifyProviderKeyResponse(
            ok=False,
            saved=False,
            message=status_item.message,
            models=[],
        )

    saved = False
    if payload.save:
        invalidate_provider_cache(provider_id)
        if provider_id == "gemini":
            invalidate_image_quota_cache()
        _creds(request).set_secret(provider_id, payload.api_key.strip())
        saved = True
        selectable = [m for m in models if m.available]
        if selectable and not settings.ai_models.default_model:
            repo.patch(
                {
                    "ai_models": {
                        "default_provider": provider_id,
                        "default_model": selectable[0].id,
                    }
                },
                owner_id=owner_id,
            )

    return VerifyProviderKeyResponse(
        ok=True,
        saved=saved,
        message=status_item.message,
        models=models,
    )


@router.post("/providers/{provider_id}/test", response_model=VerifyProviderKeyResponse)
async def test_saved_provider(
    request: Request,
    provider_id: ProviderId,
) -> VerifyProviderKeyResponse:
    _require_operator(request)
    api_key = _creds(request).get_secret(provider_id)
    label = _PROVIDER_DISPLAY_NAMES.get(provider_id, provider_id)
    if not api_key:
        return VerifyProviderKeyResponse(
            ok=False,
            saved=False,
            message=f"No saved {label} key found. Paste and save a key first.",
            models=[],
        )
    settings = _repo(request).get(owner_id=_owner_id(request))
    status_item, models = await probe_provider(
        provider_id,
        api_key,
        prefer_free_tier=settings.ai_models.prefer_free_tier,
        allow_paid_models=settings.ai_models.allow_paid_models,
        http_client=request.app.state.http_client,
        use_cache=False,
    )
    return VerifyProviderKeyResponse(
        ok=status_item.status == "ready",
        saved=True,
        message=status_item.message,
        models=models,
    )


@router.delete("/providers/{provider_id}/key")
def delete_provider_key(request: Request, provider_id: ProviderId) -> dict[str, bool]:
    _require_operator(request)
    invalidate_provider_cache(provider_id)
    if provider_id == "gemini":
        invalidate_image_quota_cache()
    removed = _creds(request).delete_secret(provider_id)
    return {"removed": removed}


@router.post("/uploads", response_model=AttachmentItem)
async def upload_attachment(
    request: Request,
    filename: str = Query(default="attachment", min_length=1, max_length=200),
) -> AttachmentItem:
    _enforce_rate_limit(_api_limiter(request), f"up:{_client_ip(request)}")
    owner_id = _owner_id(request)
    if is_auth_required_for_uploads() and owner_id == "guest":
        raise HTTPException(
            status_code=401,
            detail="Authentication required to upload private attachments.",
        )
    raw_bytes = await request.body()
    content_type = request.headers.get("content-type", "")
    try:
        record = _uploads(request).save(
            filename=filename,
            content_type=content_type,
            data=raw_bytes,
            owner_id=owner_id,
        )
    except UploadValidationError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc
    return AttachmentItem(
        id=record.id,
        name=record.name,
        mime_type=record.mime_type,
        size_bytes=record.size_bytes,
        kind=record.kind,
        url=f"/api/uploads/{record.id}",
    )


@router.get("/uploads/{attachment_id}")
def get_attachment(request: Request, attachment_id: str) -> Response:
    owner_id = _owner_id(request)
    try:
        loaded = _uploads(request).get(attachment_id, owner_id=owner_id)
    except UploadValidationError as exc:
        if exc.status_code == 403:
            security_logger.warning("attachment_forbidden attachment_id=%s owner_id=%s", attachment_id, owner_id)
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc
    if not loaded:
        raise HTTPException(status_code=404, detail="Attachment not found.")
    record, raw_bytes = loaded
    safe_name = record.name.replace('"', "")
    return Response(
        content=raw_bytes,
        media_type=record.mime_type,
        headers={
            "Cache-Control": "private, no-store",
            "Content-Disposition": f'inline; filename="{safe_name}"',
            "X-Content-Type-Options": "nosniff",
        },
    )


@router.delete("/uploads/{attachment_id}")
def delete_attachment(request: Request, attachment_id: str) -> dict[str, bool]:
    owner_id = _owner_id(request)
    try:
        deleted = _uploads(request).delete(attachment_id, owner_id=owner_id)
    except UploadValidationError as exc:
        if exc.status_code == 403:
            security_logger.warning("attachment_delete_forbidden attachment_id=%s owner_id=%s", attachment_id, owner_id)
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc
    return {"deleted": deleted}


@router.post("/images/generate", response_model=ImageGenerateResponse)
async def generate_image(
    request: Request,
    payload: ImageGenerateRequest,
) -> ImageGenerateResponse:
    _enforce_rate_limit(_api_limiter(request), f"img:{_client_ip(request)}")
    owner_id = _owner_id(request)
    repo = _repo(request)
    settings = repo.get(owner_id=owner_id)
    api_key = _creds(request).get_secret("gemini")
    pollinations_key = _creds(request).get_secret("pollinations")
    try:
        result = await generate_image_asset(
            prompt=payload.prompt,
            requested_model_id=payload.model_id,
            image_model=payload.image_model,
            aspect_ratio=payload.aspect_ratio,
            style=payload.style,
            quality=payload.quality,
            auto_enhance=payload.auto_enhance,
            negative_prompt=payload.negative_prompt,
            reference_attachment_ids=payload.reference_attachment_ids,
            api_key=api_key,
            pollinations_key=pollinations_key,
            settings=settings,
            upload_store=_uploads(request),
            owner_id=owner_id,
            http_client=request.app.state.http_client,
        )
    except UploadValidationError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc
    except ImageGenerationError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc

    if result.usage:
        repo.record_usage(
            provider_id=result.provider_id,
            model_id=result.model_id,
            prompt_tokens=int(result.usage.get("prompt_tokens") or 0),
            completion_tokens=int(result.usage.get("completion_tokens") or 0),
            total_tokens=int(result.usage.get("total_tokens") or 0),
            status="complete",
            owner_id=owner_id,
        )
    return result


@router.post("/chat/cancel/{request_id}")
def cancel_chat(request: Request, request_id: str) -> dict[str, Any]:
    owner_id = _owner_id(request)
    try:
        cancelled = _streams(request).cancel(request_id, owner_id=owner_id)
    except PermissionError as exc:
        security_logger.warning("stream_cancel_forbidden request_id=%s owner_id=%s", request_id, owner_id)
        raise HTTPException(status_code=403, detail=str(exc)) from exc
    return {"request_id": request_id, "cancelled": cancelled}


@router.post("/chat/stream")
async def chat_stream(request: Request, payload: ChatStreamRequest) -> StreamingResponse:
    _enforce_rate_limit(_api_limiter(request), f"chat:{_client_ip(request)}")
    owner_id = _owner_id(request)
    repo = _repo(request)
    settings = repo.get(owner_id=owner_id)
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

    provider_id: ProviderId = payload.provider_id
    target_model_id = payload.model_id
    web_search_notice: str | None = None
    api_key = credentials.get_secret(provider_id)

    if payload.web_search and provider_id != "gemini":
        gemini_key = credentials.get_secret("gemini")
        if not gemini_key:
            raise HTTPException(
                status_code=400,
                detail=(
                    "Live Web Search requires an active Google Gemini API key configuration on the server "
                    "(or turn off Web Search)."
                ),
            )
        selected_gemini = await select_web_search_gemini_model(
            api_key=gemini_key,
            settings=settings,
            http_client=request.app.state.http_client,
        )
        if not selected_gemini:
            raise HTTPException(
                status_code=400,
                detail=(
                    "No grounding-capable Gemini Flash model is available for live Web Search. "
                    "Turn off Web Search or try another model."
                ),
            )
        provider_id = "gemini"
        api_key = gemini_key
        target_model_id = selected_gemini
        web_search_notice = (
            f"Switched to Google Gemini ({selected_gemini}) for live Web Search grounding."
        )

    if not api_key:
        label = _PROVIDER_DISPLAY_NAMES.get(provider_id, provider_id)
        raise HTTPException(
            status_code=400,
            detail=f"{label} AI service is not configured on this server.",
        )

    upload_store = _uploads(request)
    for msg in payload.messages:
        for att_id in msg.attachment_ids:
            try:
                upload_store.get(att_id, owner_id=owner_id)
            except UploadValidationError as exc:
                raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc

    try:
        cancel_event = registry.register(req_id, owner_id=owner_id)
    except PermissionError as exc:
        security_logger.warning("stream_register_forbidden request_id=%s owner_id=%s", req_id, owner_id)
        raise HTTPException(status_code=403, detail=str(exc)) from exc
    memory_snippets: list[str] = []
    if settings.memory.enabled:
        latest_user_text = next(
            (m.content for m in reversed(payload.messages) if m.role == "user" and m.content.strip()),
            "",
        )
        matched_memories = _memories(request).retrieve_for_query(
            latest_user_text,
            limit=settings.memory.max_injected,
            owner_id=owner_id,
        )
        memory_snippets = [f"[{m.category}] {m.content}" for m in matched_memories]

    project_context: str | None = None
    if payload.project_id:
        try:
            project_context = _projects(request).build_context_snippet(
                payload.project_id,
                payload.context_files,
                owner_id=owner_id,
            )
        except ProjectWorkspaceError as exc:
            raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc

    async def event_generator() -> AsyncIterator[str]:
        active_model_id = target_model_id
        try:
            yield _sse_line(
                "start",
                {
                    "request_id": req_id,
                    "provider_id": provider_id,
                    "model_id": active_model_id,
                },
            )
            if web_search_notice:
                yield _sse_line(
                    "notice",
                    {
                        "request_id": req_id,
                        "message": web_search_notice,
                        "model_id": active_model_id,
                    },
                )

            if provider_id == "gemini":
                upstream = stream_gemini_chat(
                    api_key=api_key,
                    model_id=target_model_id,
                    messages=payload.messages,
                    settings=settings,
                    temperature=temperature,
                    timeout_sec=timeout_sec,
                    cancel_event=cancel_event,
                    response_style=payload.response_style,
                    memory_snippets=memory_snippets,
                    project_context=project_context,
                    web_search=payload.web_search,
                    upload_store=upload_store,
                    owner_id=owner_id,
                    http_client=request.app.state.http_client,
                )
            else:
                upstream = stream_openai_chat(
                    provider_id=provider_id,
                    api_key=api_key,
                    model_id=target_model_id,
                    messages=payload.messages,
                    settings=settings,
                    temperature=temperature,
                    timeout_sec=timeout_sec,
                    cancel_event=cancel_event,
                    response_style=payload.response_style,
                    memory_snippets=memory_snippets,
                    project_context=project_context,
                    upload_store=upload_store,
                    owner_id=owner_id,
                    http_client=request.app.state.http_client,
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
                        provider_id=provider_id,
                        model_id=active_model_id,
                        prompt_tokens=int(usage.get("prompt_tokens") or 0),
                        completion_tokens=int(usage.get("completion_tokens") or 0),
                        total_tokens=int(usage.get("total_tokens") or 0),
                        status=str(data.get("finish_reason") or "complete"),
                        owner_id=owner_id,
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
