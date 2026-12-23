"""Cloud AI provider integration starting with Google Gemini API."""

from __future__ import annotations

import asyncio
import base64
from collections.abc import AsyncIterator
from dataclasses import dataclass
import hashlib
import json
import os
import re
import time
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
from app.services.uploads import UploadStore

GEMINI_DEFAULT_BASE_URL = "https://generativelanguage.googleapis.com/v1beta"


def get_gemini_base_url() -> str:
    return os.environ.get("BHAIAI_GEMINI_BASE_URL", GEMINI_DEFAULT_BASE_URL).rstrip("/")


def is_eligible_free_tier_gemini_model(model_id: str) -> bool:
    """Identify Gemini models typically eligible on Google AI Studio free tier."""
    lower = model_id.lower()
    if any(skip in lower for skip in ("pro", "ultra", "deep-research")):
        return False
    return "flash" in lower or "gemma" in lower


def _extract_gemini_version(model_id: str) -> tuple[int, int]:
    match = re.search(r"gemini-(\d+)(?:\.(\d+))?", model_id.lower())
    if not match:
        return (0, 0)
    return (int(match.group(1)), int(match.group(2) or 0))


def _is_retired_or_unavailable_message(msg: str) -> bool:
    lower = msg.lower()
    return any(
        phrase in lower
        for phrase in (
            "no longer available",
            "deprecated",
            "not found for api version",
            "is not supported for generatecontent",
            "has been retired",
        )
    )


def _extract_suggested_model(msg: str) -> str | None:
    # e.g. "Please update your code to use models/gemini-3.5-flash-lite"
    matches = re.findall(r"models/([a-zA-Z0-9._-]+)", msg)
    for candidate in matches[1:] if len(matches) > 1 else matches:
        if "gemini-" in candidate.lower():
            return candidate
    return None


TONE_STYLE_GUIDANCE: dict[str, str] = {
    "balanced": (
        "Response style (Clear & Structured): Lead with a direct 1-2 sentence answer or summary, "
        "then organize key details with clean headings, bullet points, and practical examples."
    ),
    "concise": (
        "Response style (Direct & Crisp): Give the exact bottom-line answer in the first sentence, "
        "use tight bullets only for essential points, and omit unnecessary background."
    ),
    "mentor": (
        "Response style (Step-by-Step Guide): Explain in plain, easy-to-follow language from basics "
        "to details using numbered steps and intuitive everyday examples."
    ),
    "technical": (
        "Response style (Technical Deep-Dive): Provide exact specifications, edge cases, architecture "
        "trade-offs, comparison tables, and clean production-ready code."
    ),
}


def build_system_prompt(settings: BhaiAISettings, response_style_override: str | None = None) -> str:
    parts: list[str] = [
        "You are bhaiAI, Krushna Kale's personal cloud AI and software development assistant.\n"
        "Answer clarity rules:\n"
        "- Give clear, direct, accurate answers right away without filler or robotic preambles.\n"
        "- Structure answers cleanly with short paragraphs, headings, numbered steps, or bullet lists.\n"
        "- Explain concepts in plain, easy-to-understand wording with concrete examples when helpful.\n"
        "- If something is ambiguous or cannot be verified, state what is uncertain rather than guessing.\n"
        "- Never fabricate tool runs, test results, or file edits."
    ]
    effective_tone = response_style_override or settings.personalization.tone_style
    parts.append(TONE_STYLE_GUIDANCE.get(effective_tone, TONE_STYLE_GUIDANCE["balanced"]))

    if settings.personalization.enable_personalization:
        name = settings.personalization.display_name.strip()
        role = settings.personalization.preferred_role.strip()
        if name or role:
            parts.append(
                f"User profile: {name or 'User'} ({role or 'Developer'})."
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


FAST_CHAT_MODEL_ORDER: dict[str, int] = {
    "gemini-3-flash-preview": 0,
    "gemini-3.1-flash-lite": 1,
    "gemini-3.1-flash-lite-preview": 2,
    "gemini-3.5-flash-lite": 3,
    "gemini-flash-lite-latest": 4,
    "gemini-flash-latest": 5,
}

_PROBE_CACHE_TTL_SEC = 300.0
_probe_cache: dict[tuple[str, str, bool, bool], tuple[float, ProviderStatusItem, list[LiveModelItem]]] = {}


def invalidate_gemini_cache() -> None:
    _probe_cache.clear()


def _is_image_or_media_only_model(model_id: str) -> bool:
    lower = model_id.lower()
    return any(tag in lower for tag in ("-image", "nano-banana", "lyria", "transcribe"))


def _fast_generation_config(model_id: str, temperature: float) -> dict[str, Any]:
    cfg: dict[str, Any] = {"temperature": temperature}
    lower = model_id.lower()
    if lower in ("gemini-3-flash-preview", "gemini-3-flash"):
        cfg["thinkingConfig"] = {"thinkingLevel": "minimal"}
    return cfg


def _rank_gemini_model(model: LiveModelItem, prefer_free: bool) -> tuple[int, int, int, int, int, int, str]:
    lower = model.id.lower()
    major, minor = _extract_gemini_version(lower)
    free_rank = 0 if (prefer_free and model.is_free_tier) else (1 if model.is_free_tier else 2)
    specialty_rank = 1 if _is_image_or_media_only_model(lower) else 0

    if lower in FAST_CHAT_MODEL_ORDER:
        fast_bucket = 0
        sub_rank = FAST_CHAT_MODEL_ORDER[lower]
    elif major >= 3:
        fast_bucket = 1
        sub_rank = 0
    elif major == 0:
        fast_bucket = 2
        sub_rank = 0
    else:
        fast_bucket = 3
        sub_rank = 0

    stability_rank = 1 if ("preview" in lower or "exp" in lower or "latest" in lower) else 0
    if "flash-lite" in lower:
        variant_rank = 1
    elif "flash" in lower:
        variant_rank = 0
    elif "pro" in lower:
        variant_rank = 2
    else:
        variant_rank = 3

    return (
        free_rank,
        specialty_rank,
        fast_bucket,
        sub_rank if fast_bucket == 0 else -major * 100 - minor,
        stability_rank * 10 + variant_rank,
        0,
        lower,
    )


async def probe_gemini(
    api_key: str | None,
    *,
    prefer_free_tier: bool = True,
    allow_paid_models: bool = False,
    timeout_sec: float = 8.0,
    http_client: httpx.AsyncClient | None = None,
    use_cache: bool = True,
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
    key_digest = hashlib.sha256(api_key.encode("utf-8")).hexdigest()[:16]
    cache_key = (base_url, key_digest, prefer_free_tier, allow_paid_models)
    if use_cache:
        cached = _probe_cache.get(cache_key)
        if cached and (time.monotonic() - cached[0]) < _PROBE_CACHE_TTL_SEC:
            return cached[1], list(cached[2])

    try:
        if http_client is not None:
            resp = await http_client.get(
                f"{base_url}/models",
                params={"pageSize": 100},
                headers={"x-goog-api-key": api_key},
                timeout=timeout_sec,
            )
        else:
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
                for non_chat in (
                    "embedding",
                    "aqa",
                    "imagen",
                    "veo",
                    "tts",
                    "robotics",
                    "native-audio",
                    "computer-use",
                    "lyria",
                    "transcribe",
                )
            ):
                continue
            display_name = str(entry.get("displayName") or model_id)
            ctx = entry.get("inputTokenLimit")
            free_tier = is_eligible_free_tier_gemini_model(model_id)
            available = free_tier or allow_paid_models
            ctx_label = f"{int(ctx / 1000)}k ctx" if isinstance(ctx, int) else "Cloud"
            major, _ = _extract_gemini_version(model_id)
            tier_label = "Free-tier eligible" if free_tier else "Paid/Pro tier"
            legacy_note = " · Legacy" if 0 < major < 3 else ""
            models.append(
                LiveModelItem(
                    id=model_id,
                    display_name=display_name,
                    provider_id="gemini",
                    provider_name="Google Gemini",
                    context_window=int(ctx) if isinstance(ctx, int) else None,
                    is_free_tier=free_tier,
                    available=available,
                    details=f"{ctx_label} · {tier_label}{legacy_note}",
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
        status_item = ProviderStatusItem(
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
        )
        _probe_cache[cache_key] = (time.monotonic(), status_item, list(models))
        return status_item, models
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
    *,
    http_client: httpx.AsyncClient | None = None,
    use_cache: bool = True,
) -> ProvidersStatusResponse:
    gemini_key = credentials.get_secret("gemini")
    gemini_status, gemini_models = await probe_gemini(
        gemini_key,
        prefer_free_tier=settings.ai_models.prefer_free_tier,
        allow_paid_models=settings.ai_models.allow_paid_models,
        http_client=http_client,
        use_cache=use_cache,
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
        has_ready_provider=gemini_status.status == "ready"
        and any(m.available for m in gemini_models),
    )


MAX_TOTAL_INLINE_BYTES = 16 * 1024 * 1024


def _build_gemini_contents(
    messages: list[ChatMessageInput],
    upload_store: UploadStore | None,
) -> list[dict[str, Any]]:
    chat_turns = [m for m in messages if m.role in ("user", "assistant")]
    if not chat_turns:
        return []

    # Prioritize full binary inlineData for the most recent turns within Gemini payload limits
    remaining_inline_bytes = MAX_TOTAL_INLINE_BYTES
    built_reversed: list[dict[str, Any]] = []

    for msg in reversed(chat_turns):
        parts: list[dict[str, Any]] = []
        for att_id in msg.attachment_ids:
            loaded = upload_store.get(att_id) if upload_store else None
            if not loaded:
                parts.append({"text": f"[Attachment {att_id} is no longer stored on disk]"})
                continue
            record, raw_bytes = loaded
            if record.kind == "text":
                text_body = upload_store.get_text_content(att_id) if upload_store else ""
                parts.append(
                    {
                        "text": (
                            f"[Attached file: {record.name} ({record.mime_type})]\n"
                            f"```\n{text_body or ''}\n```"
                        )
                    }
                )
            elif len(raw_bytes) <= remaining_inline_bytes:
                remaining_inline_bytes -= len(raw_bytes)
                parts.append(
                    {
                        "inlineData": {
                            "mimeType": record.mime_type,
                            "data": base64.b64encode(raw_bytes).decode("ascii"),
                        }
                    }
                )
            else:
                parts.append(
                    {
                        "text": f"[Earlier attachment: {record.name} ({record.mime_type}, {record.size_bytes} bytes)]"
                    }
                )

        if msg.content.strip():
            parts.append({"text": msg.content})
        elif parts:
            parts.append({"text": "Please analyze the attached file(s) and help with them."})

        if parts:
            built_reversed.append(
                {
                    "role": "model" if msg.role == "assistant" else "user",
                    "parts": parts,
                }
            )

    built_reversed.reverse()
    return built_reversed


async def _stream_single_gemini_model(
    *,
    api_key: str,
    model_id: str,
    messages: list[ChatMessageInput],
    upload_store: UploadStore | None,
    system_prompt: str,
    temperature: float,
    timeout_sec: float,
    first_byte_timeout_sec: float | None = None,
    cancel_event: asyncio.Event,
    http_client: httpx.AsyncClient | None = None,
) -> AsyncIterator[tuple[str, dict[str, Any], int | None, str | None]]:
    """Yield (event, data, retryable_http_status, suggested_model) from one Gemini stream."""
    base_url = get_gemini_base_url()
    contents = _build_gemini_contents(messages, upload_store)
    if not contents:
        yield (
            "error",
            {"code": "INVALID_INPUT", "message": "At least one user message or attachment is required."},
            None,
            None,
        )
        return

    body: dict[str, Any] = {
        "systemInstruction": {"parts": [{"text": system_prompt}]},
        "contents": contents,
        "generationConfig": _fast_generation_config(model_id, temperature),
    }

    initial_read = first_byte_timeout_sec if first_byte_timeout_sec is not None else timeout_sec
    timeout = httpx.Timeout(connect=8.0, read=initial_read, write=15.0, pool=8.0)
    last_usage: dict[str, int] = {"prompt_tokens": 0, "completion_tokens": 0, "total_tokens": 0}
    finish_reason = "stop"
    emitted_any_delta = False

    async def _run_with_client(client: httpx.AsyncClient) -> AsyncIterator[tuple[str, dict[str, Any], int | None, str | None]]:
        nonlocal finish_reason, emitted_any_delta, last_usage
        async with client.stream(
            "POST",
            f"{base_url}/models/{model_id}:streamGenerateContent",
            params={"alt": "sse"},
            headers={"x-goog-api-key": api_key, "Content-Type": "application/json"},
            json=body,
            timeout=timeout,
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

                is_retired = response.status_code in (400, 404) and _is_retired_or_unavailable_message(msg)
                suggested = _extract_suggested_model(msg) if is_retired else None
                retry_code = (
                    response.status_code
                    if not emitted_any_delta
                    and (response.status_code in (429, 503) or is_retired)
                    else None
                )
                yield (
                    "error",
                    {"code": f"HTTP_{response.status_code}", "message": msg},
                    retry_code,
                    suggested,
                )
                return

            async for line in response.aiter_lines():
                if cancel_event.is_set():
                    yield ("done", {"finish_reason": "cancelled", "usage": last_usage}, None, None)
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
                    if isinstance(part, dict) and part.get("text") and not part.get("thought"):
                        emitted_any_delta = True
                        yield ("delta", {"text": str(part["text"])}, None, None)

        yield ("done", {"finish_reason": finish_reason, "usage": last_usage}, None, None)

    try:
        if http_client is not None:
            async for item in _run_with_client(http_client):
                yield item
        else:
            async with httpx.AsyncClient(timeout=timeout) as local_client:
                async for item in _run_with_client(local_client):
                    yield item
    except httpx.TimeoutException:
        retry_code = (
            504
            if not emitted_any_delta and first_byte_timeout_sec is not None and initial_read < timeout_sec
            else None
        )
        yield (
            "error",
            {"code": "TIMEOUT", "message": f"Gemini request timed out after {initial_read:.0f}s."},
            retry_code,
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
            None,
        )
    except asyncio.CancelledError:
        yield ("done", {"finish_reason": "cancelled", "usage": last_usage}, None, None)
        raise


async def _load_fallback_candidates(
    *,
    api_key: str,
    primary_model: str,
    allow_paid_models: bool,
    timeout_sec: float,
    http_client: httpx.AsyncClient | None,
) -> list[str]:
    status, discovered = await probe_gemini(
        api_key,
        prefer_free_tier=True,
        allow_paid_models=allow_paid_models,
        timeout_sec=min(timeout_sec, 6.0),
        http_client=http_client,
        use_cache=True,
    )
    candidates: list[str] = []
    if status.status == "ready":
        for m in discovered:
            if (
                m.id != primary_model
                and m.is_free_tier
                and m.available
                and not _is_image_or_media_only_model(m.id)
                and m.id not in candidates
            ):
                candidates.append(m.id)
                if len(candidates) >= 4:
                    break
    return candidates


async def stream_gemini_chat(
    *,
    api_key: str,
    model_id: str,
    messages: list[ChatMessageInput],
    settings: BhaiAISettings,
    temperature: float,
    timeout_sec: float,
    cancel_event: asyncio.Event,
    response_style: str | None = None,
    upload_store: UploadStore | None = None,
    http_client: httpx.AsyncClient | None = None,
) -> AsyncIterator[StreamTokenEvent]:
    """Stream Gemini chat immediately with lazy cached fallback on 429, retirement, or initial stall."""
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

    tried: set[str] = set()
    queue: list[str] = [model_id]
    fallback_loaded = False
    fallback_reason: str | None = None
    system_prompt = build_system_prompt(settings, response_style_override=response_style)

    while queue:
        active_model = queue.pop(0)
        if active_model in tried:
            continue
        tried.add(active_model)

        if fallback_reason:
            yield StreamTokenEvent(
                "notice",
                {
                    "message": f"{fallback_reason} Switched to {active_model}.",
                    "model_id": active_model,
                },
            )

        fast_stall_cutoff = (
            min(timeout_sec, 9.0)
            if settings.ai_models.enable_free_fallback and timeout_sec > 9.0 and len(tried) <= 2
            else None
        )

        retry_next = False
        async for ev_name, ev_data, retryable_http, suggested_model in _stream_single_gemini_model(
            api_key=api_key,
            model_id=active_model,
            messages=messages,
            upload_store=upload_store,
            system_prompt=system_prompt,
            temperature=temperature,
            timeout_sec=timeout_sec,
            first_byte_timeout_sec=fast_stall_cutoff,
            cancel_event=cancel_event,
            http_client=http_client,
        ):
            if retryable_http is not None and settings.ai_models.enable_free_fallback:
                if not fallback_loaded:
                    fallback_loaded = True
                    lazy_candidates = await _load_fallback_candidates(
                        api_key=api_key,
                        primary_model=model_id,
                        allow_paid_models=settings.ai_models.allow_paid_models,
                        timeout_sec=timeout_sec,
                        http_client=http_client,
                    )
                    for candidate in lazy_candidates:
                        if candidate not in tried and candidate not in queue:
                            queue.append(candidate)

                if (
                    suggested_model
                    and suggested_model not in tried
                    and (is_eligible_free_tier_gemini_model(suggested_model) or settings.ai_models.allow_paid_models)
                ):
                    queue.insert(0, suggested_model)
                if any(c not in tried for c in queue):
                    if retryable_http in (400, 404):
                        fallback_reason = f"Model {active_model} unavailable for this key."
                    elif retryable_http == 504:
                        fallback_reason = f"{active_model} responded too slowly."
                    else:
                        fallback_reason = f"Rate-limited on {active_model}."
                    retry_next = True
                    break

            data = dict(ev_data)
            data["model_id"] = active_model
            yield StreamTokenEvent(ev_name, data)
            if ev_name in ("done", "error"):
                return

        if not retry_next:
            return
