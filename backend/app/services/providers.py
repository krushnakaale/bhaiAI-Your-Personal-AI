"""Cloud AI provider integration starting with Google Gemini API."""

from __future__ import annotations

import asyncio
from collections.abc import AsyncIterator
from dataclasses import dataclass
import json
import os
from typing import Any

import httpx

from app.schemas.chat import (
    ChatMessageInput,
    LiveModelItem,
    ProviderStatusItem,
    ProvidersStatusResponse,
)
from app.schemas.settings import BhaiAISettings
from app.security.credentials import CredentialStore, redact_secrets

GEMINI_DEFAULT_BASE_URL = "https://generativelanguage.googleapis.com/v1beta"


def get_gemini_base_url() -> str:
    return os.environ.get("BHAIAI_GEMINI_BASE_URL", GEMINI_DEFAULT_BASE_URL).rstrip("/")


def is_eligible_free_tier_gemini_model(model_id: str) -> bool:
    """Identify Gemini models typically eligible on Google AI Studio free tier."""
    lower = model_id.lower()
    if any(skip in lower for skip in ("pro", "ultra", "deep-research")):
        return False
    return "flash" in lower or "gemma" in lower


def build_system_prompt(settings: BhaiAISettings) -> str:
    parts: list[str] = [
        "You are bhaiAI, Krushna Kale's personal cloud AI and software development assistant. "
        "Provide accurate, concise, well-structured responses. Never fabricate tool runs, test results, or file edits."
    ]
    if settings.personalization.enable_personalization:
        name = settings.personalization.display_name.strip()
        role = settings.personalization.preferred_role.strip()
        tone = settings.personalization.tone_style
        if name or role:
            parts.append(
                f"User profile: {name or 'User'} ({role or 'Developer'}). Preferred tone: {tone}."
            )
    if settings.custom_instructions.apply_to_new_chats:
        about = settings.custom_instructions.about_user.strip()
        style = settings.custom_instructions.response_style.strip()
        if about:
            parts.append(f"About the user:\n{about}")
        if style:
            parts.append(f"Response style instructions:\n{style}")
    return "\n\n".join(parts)


@dataclass
class StreamTokenEvent:
    event: str
    data: dict[str, Any]


class ActiveStreamRegistry:
    """Tracks active streaming requests so users can abort generation cleanly."""

    def __init__(self) -> None:
        self._events: dict[str, asyncio.Event] = {}

    def register(self, request_id: str) -> asyncio.Event:
        evt = asyncio.Event()
        self._events[request_id] = evt
        return evt

    def cancel(self, request_id: str) -> bool:
        evt = self._events.get(request_id)
        if evt is None:
            return False
        evt.set()
        return True

    def unregister(self, request_id: str) -> None:
        self._events.pop(request_id, None)


def _rank_gemini_model(model: LiveModelItem, prefer_free: bool) -> tuple[int, int, str]:
    lower = model.id.lower()
    free_rank = 0 if (prefer_free and model.is_free_tier) else (1 if model.is_free_tier else 2)
    if "flash-lite" in lower:
        family_rank = 2
    elif "flash" in lower:
        family_rank = 0 if "exp" not in lower and "preview" not in lower else 1
    elif "pro" in lower:
        family_rank = 3
    else:
        family_rank = 4
    return (free_rank, family_rank, lower)


async def probe_gemini(
    api_key: str | None,
    *,
    prefer_free_tier: bool = True,
    allow_paid_models: bool = False,
    timeout_sec: float = 8.0,
) -> tuple[ProviderStatusItem, list[LiveModelItem]]:
    if not api_key:
        return (
            ProviderStatusItem(
                id="gemini",
                name="Google Gemini",
                locality="cloud",
                configured=False,
                reachable=False,
                status="not_configured",
                message="No Gemini API key configured. Add your key in Settings -> AI Models.",
            ),
            [],
        )

    base_url = get_gemini_base_url()
    try:
        async with httpx.AsyncClient(timeout=timeout_sec) as client:
            resp = await client.get(
                f"{base_url}/models",
                params={"pageSize": 100},
                headers={"x-goog-api-key": api_key},
            )
        if resp.status_code in (400, 401, 403):
            return (
                ProviderStatusItem(
                    id="gemini",
                    name="Google Gemini",
                    locality="cloud",
                    configured=True,
                    reachable=False,
                    status="error",
                    message="Gemini rejected the API key (invalid key or insufficient permissions).",
                ),
                [],
            )
        if resp.status_code == 429:
            return (
                ProviderStatusItem(
                    id="gemini",
                    name="Google Gemini",
                    locality="cloud",
                    configured=True,
                    reachable=True,
                    status="rate_limited",
                    message="Gemini API rate limit reached (HTTP 429). Wait briefly and retry.",
                ),
                [],
            )
        if resp.status_code != 200:
            return (
                ProviderStatusItem(
                    id="gemini",
                    name="Google Gemini",
                    locality="cloud",
                    configured=True,
                    reachable=False,
                    status="error",
                    message=f"Gemini returned HTTP {resp.status_code} during model discovery.",
                ),
                [],
            )

        payload = resp.json()
        raw_models = payload.get("models") or []
        models: list[LiveModelItem] = []
        for entry in raw_models:
            if not isinstance(entry, dict):
                continue
            methods = entry.get("supportedGenerationMethods") or []
            if "generateContent" not in methods:
                continue
            raw_name = str(entry.get("name") or "")
            model_id = raw_name.removeprefix("models/")
            if not model_id:
                continue
            lower = model_id.lower()
            if any(
                non_chat in lower
                for non_chat in ("embedding", "aqa", "imagen", "veo", "tts", "robotics", "native-audio")
            ):
                continue
            display_name = str(entry.get("displayName") or model_id)
            ctx = entry.get("inputTokenLimit")
            free_tier = is_eligible_free_tier_gemini_model(model_id)
            available = free_tier or allow_paid_models
            ctx_label = f"{int(ctx / 1000)}k ctx" if isinstance(ctx, int) else "Cloud"
            tier_label = "Free-tier eligible" if free_tier else "Paid/Pro tier"
            models.append(
                LiveModelItem(
                    id=model_id,
                    display_name=display_name,
                    provider_id="gemini",
                    provider_name="Google Gemini",
                    context_window=int(ctx) if isinstance(ctx, int) else None,
                    is_free_tier=free_tier,
                    available=available,
                    details=f"{ctx_label} · {tier_label}",
                )
            )

        models.sort(key=lambda m: _rank_gemini_model(m, prefer_free_tier))

        if not models:
            return (
                ProviderStatusItem(
                    id="gemini",
                    name="Google Gemini",
                    locality="cloud",
                    configured=True,
                    reachable=True,
                    status="no_models",
                    message="Gemini key verified, but no chat models were returned.",
                ),
                [],
            )

        selectable = [m for m in models if m.available]
        return (
            ProviderStatusItem(
                id="gemini",
                name="Google Gemini",
                locality="cloud",
                configured=True,
                reachable=True,
                status="ready",
                message=(
                    f"Connected to Google Gemini ({len(selectable)} selectable model(s); "
                    f"{len(models)} total discovered)."
                ),
                model_count=len(selectable),
            ),
            models,
        )
    except httpx.TimeoutException:
        return (
            ProviderStatusItem(
                id="gemini",
                name="Google Gemini",
                locality="cloud",
                configured=True,
                reachable=False,
                status="offline",
                message="Timed out connecting to Google Gemini API.",
            ),
            [],
        )
    except httpx.ConnectError:
        return (
            ProviderStatusItem(
                id="gemini",
                name="Google Gemini",
                locality="cloud",
                configured=True,
                reachable=False,
                status="offline",
                message="Cannot reach Google Gemini API (check internet connection).",
            ),
            [],
        )
    except Exception as exc:
        safe_err = redact_secrets(str(exc), [api_key])
        return (
            ProviderStatusItem(
                id="gemini",
                name="Google Gemini",
                locality="cloud",
                configured=True,
                reachable=False,
                status="error",
                message=f"Gemini verification failed: {safe_err}",
            ),
            [],
        )


async def get_live_providers_status(
    settings: BhaiAISettings,
    credentials: CredentialStore,
) -> ProvidersStatusResponse:
    gemini_key = credentials.get_secret("gemini")
    gemini_status, gemini_models = await probe_gemini(
        gemini_key,
        prefer_free_tier=settings.ai_models.prefer_free_tier,
        allow_paid_models=settings.ai_models.allow_paid_models,
    )
    providers = [
        gemini_status,
        ProviderStatusItem(
            id="groq",
            name="Groq API",
            locality="cloud",
            configured=False,
            reachable=False,
            status="planned",
            message="Secondary cloud provider unlocks after Gemini chat verification.",
            model_count=0,
        ),
        ProviderStatusItem(
            id="openrouter",
            name="OpenRouter API",
            locality="cloud",
            configured=False,
            reachable=False,
            status="planned",
            message="Secondary cloud provider unlocks after Gemini chat verification.",
            model_count=0,
        ),
    ]
    return ProvidersStatusResponse(
        providers=providers,
        models=gemini_models,
        has_ready_provider=gemini_status.status == "ready" and any(m.available for m in gemini_models),
    )


async def _stream_single_gemini_model(
    *,
    api_key: str,
    model_id: str,
    messages: list[ChatMessageInput],
    system_prompt: str,
    temperature: float,
    timeout_sec: float,
    cancel_event: asyncio.Event,
) -> AsyncIterator[tuple[str, dict[str, Any], int | None]]:
    """Yield (event, data, retryable_http_status) from a single Gemini model stream."""
    base_url = get_gemini_base_url()
    contents = [
        {
            "role": "model" if m.role == "assistant" else "user",
            "parts": [{"text": m.content}],
        }
        for m in messages
        if m.role in ("user", "assistant")
    ]
    if not contents:
        yield (
            "error",
            {"code": "INVALID_INPUT", "message": "At least one user message is required."},
            None,
        )
        return

    body: dict[str, Any] = {
        "systemInstruction": {"parts": [{"text": system_prompt}]},
        "contents": contents,
        "generationConfig": {"temperature": temperature},
    }

    timeout = httpx.Timeout(connect=10.0, read=timeout_sec, write=15.0, pool=10.0)
    last_usage: dict[str, int] = {"prompt_tokens": 0, "completion_tokens": 0, "total_tokens": 0}
    finish_reason = "stop"
    emitted_any_delta = False

    try:
        async with httpx.AsyncClient(timeout=timeout) as client:
            async with client.stream(
                "POST",
                f"{base_url}/models/{model_id}:streamGenerateContent",
                params={"alt": "sse"},
                headers={"x-goog-api-key": api_key, "Content-Type": "application/json"},
                json=body,
            ) as response:
                if response.status_code != 200:
                    raw_err = (await response.aread()).decode("utf-8", errors="ignore")
                    safe_err = redact_secrets(raw_err, [api_key])
                    msg = f"Gemini error (HTTP {response.status_code})."
                    try:
                        err_json = json.loads(safe_err)
                        detail = err_json.get("error", {}).get("message")
                        if detail:
                            msg = str(detail)
                    except Exception:
                        pass

                    retry_after = response.headers.get("retry-after")
                    if response.status_code == 429 and retry_after:
                        msg = f"Rate limit reached on {model_id} (retry after {retry_after}s): {msg}"

                    retry_code = (
                        response.status_code
                        if response.status_code in (429, 503) and not emitted_any_delta
                        else None
                    )
                    yield (
                        "error",
                        {"code": f"HTTP_{response.status_code}", "message": msg},
                        retry_code,
                    )
                    return

                async for line in response.aiter_lines():
                    if cancel_event.is_set():
                        yield ("done", {"finish_reason": "cancelled", "usage": last_usage}, None)
                        return
                    if not line.startswith("data:"):
                        continue
                    raw_data = line[5:].strip()
                    if not raw_data or raw_data == "[DONE]":
                        continue
                    try:
                        chunk = json.loads(raw_data)
                    except json.JSONDecodeError:
                        continue

                    usage_meta = chunk.get("usageMetadata")
                    if isinstance(usage_meta, dict):
                        last_usage = {
                            "prompt_tokens": int(usage_meta.get("promptTokenCount") or 0),
                            "completion_tokens": int(usage_meta.get("candidatesTokenCount") or 0),
                            "total_tokens": int(usage_meta.get("totalTokenCount") or 0),
                        }

                    candidates = chunk.get("candidates") or []
                    if not candidates:
                        continue
                    first = candidates[0]
                    if first.get("finishReason"):
                        finish_reason = str(first["finishReason"]).lower()
                    content = first.get("content") or {}
                    for part in content.get("parts") or []:
                        if isinstance(part, dict) and part.get("text"):
                            emitted_any_delta = True
                            yield ("delta", {"text": str(part["text"])}, None)

        yield ("done", {"finish_reason": finish_reason, "usage": last_usage}, None)
    except httpx.TimeoutException:
        yield (
            "error",
            {"code": "TIMEOUT", "message": f"Gemini request timed out after {timeout_sec:.0f}s."},
            None,
        )
    except httpx.ConnectError:
        yield (
            "error",
            {
                "code": "CONNECTION_ERROR",
                "message": "Cannot connect to Google Gemini API. Check internet connectivity.",
            },
            None,
        )
    except asyncio.CancelledError:
        yield ("done", {"finish_reason": "cancelled", "usage": last_usage}, None)
        raise


async def stream_gemini_chat(
    *,
    api_key: str,
    model_id: str,
    messages: list[ChatMessageInput],
    settings: BhaiAISettings,
    temperature: float,
    timeout_sec: float,
    cancel_event: asyncio.Event,
) -> AsyncIterator[StreamTokenEvent]:
    """Stream Gemini chat response with configurable free-tier rate-limit fallback."""
    if not is_eligible_free_tier_gemini_model(model_id) and not settings.ai_models.allow_paid_models:
        yield StreamTokenEvent(
            "error",
            {
                "code": "PAID_MODEL_APPROVAL_REQUIRED",
                "message": (
                    f"Model '{model_id}' is not classified as free-tier eligible. "
                    "Select a Flash/free-tier model or enable 'Allow non-free-tier models' in Settings -> AI Models."
                ),
            },
        )
        return

    candidate_models = [model_id]
    if settings.ai_models.enable_free_fallback:
        status, discovered = await probe_gemini(
            api_key,
            prefer_free_tier=True,
            allow_paid_models=settings.ai_models.allow_paid_models,
            timeout_sec=min(timeout_sec, 6.0),
        )
        if status.status == "ready":
            for m in discovered:
                if m.id != model_id and m.is_free_tier and m.available:
                    candidate_models.append(m.id)
                    if len(candidate_models) >= 3:
                        break

    for idx, active_model in enumerate(candidate_models):
        if idx > 0:
            yield StreamTokenEvent(
                "notice",
                {
                    "message": f"Rate-limited on {candidate_models[idx - 1]}; falling back to free-tier {active_model}.",
                    "model_id": active_model,
                },
            )

        retry_next = False
        async for ev_name, ev_data, retryable_http in _stream_single_gemini_model(
            api_key=api_key,
            model_id=active_model,
            messages=messages,
            system_prompt=build_system_prompt(settings),
            temperature=temperature,
            timeout_sec=timeout_sec,
            cancel_event=cancel_event,
        ):
            if retryable_http in (429, 503) and idx + 1 < len(candidate_models):
                retry_next = True
                break
            data = dict(ev_data)
            data["model_id"] = active_model
            yield StreamTokenEvent(ev_name, data)
            if ev_name in ("done", "error"):
                return

        if not retry_next:
            return
