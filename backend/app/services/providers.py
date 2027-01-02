"""Cloud AI provider integrations: Google Gemini, Groq, and OpenRouter."""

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
from typing import Any, Literal

import httpx

from app.schemas.chat import (
    ChatMessageInput,
    LiveModelItem,
    ProviderId,
    ProviderStatusItem,
    ProvidersStatusResponse,
)
from app.schemas.settings import BhaiAISettings
from app.security.credentials import CredentialStore, redact_secrets
from app.services.uploads import UploadStore, UploadValidationError

GEMINI_DEFAULT_BASE_URL = "https://generativelanguage.googleapis.com/v1beta"
GROQ_DEFAULT_BASE_URL = "https://api.groq.com/openai/v1"
OPENROUTER_DEFAULT_BASE_URL = "https://openrouter.ai/api/v1"


@dataclass(frozen=True)
class OpenAICompatProviderSpec:
    id: Literal["groq", "openrouter"]
    name: str
    default_base_url: str
    env_base_url: str


OPENAI_COMPAT_PROVIDERS: dict[str, OpenAICompatProviderSpec] = {
    "groq": OpenAICompatProviderSpec(
        id="groq",
        name="Groq API",
        default_base_url=GROQ_DEFAULT_BASE_URL,
        env_base_url="BHAIAI_GROQ_BASE_URL",
    ),
    "openrouter": OpenAICompatProviderSpec(
        id="openrouter",
        name="OpenRouter API",
        default_base_url=OPENROUTER_DEFAULT_BASE_URL,
        env_base_url="BHAIAI_OPENROUTER_BASE_URL",
    ),
}


def get_gemini_base_url() -> str:
    return os.environ.get("BHAIAI_GEMINI_BASE_URL", GEMINI_DEFAULT_BASE_URL).rstrip("/")


def get_openai_provider_base_url(provider_id: Literal["groq", "openrouter"]) -> str:
    spec = OPENAI_COMPAT_PROVIDERS[provider_id]
    return os.environ.get(spec.env_base_url, spec.default_base_url).rstrip("/")


async def _http_get(
    http_client: httpx.AsyncClient | None,
    url: str,
    *,
    headers: dict[str, str],
    params: dict[str, Any] | None = None,
    timeout_sec: float = 8.0,
) -> httpx.Response:
    if http_client is not None:
        return await http_client.get(url, headers=headers, params=params, timeout=timeout_sec)
    async with httpx.AsyncClient(timeout=timeout_sec) as client:
        return await client.get(url, headers=headers, params=params)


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


def build_system_prompt(
    settings: BhaiAISettings,
    response_style_override: str | None = None,
    memory_snippets: list[str] | None = None,
    project_context: str | None = None,
    web_search: bool = False,
) -> str:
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
    if memory_snippets:
        joined = "\n".join(f"- {snippet}" for snippet in memory_snippets if snippet.strip())
        if joined:
            parts.append(
                "Personal Memory (remembered facts & preferences — use naturally when helpful):\n"
                + joined
            )
    if project_context and project_context.strip():
        parts.append(
            "Authorized Active Project Workspace:\n"
            + project_context.strip()
            + "\n\nWhen creating or editing project files, include relative file paths on fenced code blocks "
            + '(e.g. ```python path="app/main.py" or ```html path="index.html") so changes can be diff-previewed and applied.'
        )
    if web_search:
        parts.append(
            "Web Search Grounding Mode is active: use live Google Search results to verify current facts, "
            "dates, versions, and documentation, and cite key findings clearly."
        )
    return "\n\n".join(parts)


@dataclass
class StreamTokenEvent:
    event: str
    data: dict[str, Any]


class ActiveStreamRegistry:
    """Tracks active streaming requests scoped by owner so users can only abort their own streams."""

    def __init__(self) -> None:
        self._events: dict[str, tuple[asyncio.Event, str]] = {}

    def register(self, request_id: str, owner_id: str = "guest") -> asyncio.Event:
        existing = self._events.get(request_id)
        if existing is not None and existing[1] != owner_id:
            raise PermissionError("Stream request ID is already owned by another session.")
        evt = asyncio.Event()
        self._events[request_id] = (evt, owner_id)
        return evt

    def cancel(self, request_id: str, owner_id: str = "guest") -> bool:
        entry = self._events.get(request_id)
        if entry is None:
            return False
        evt, stream_owner = entry
        if stream_owner != owner_id:
            raise PermissionError("Cannot cancel a stream owned by another account.")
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
_probe_cache: dict[
    tuple[str, str, str, bool, bool], tuple[float, ProviderStatusItem, list[LiveModelItem]]
] = {}


def invalidate_provider_cache(provider_id: str | None = None) -> None:
    if provider_id is None:
        _probe_cache.clear()
        return
    for key in [k for k in _probe_cache if k[0] == provider_id]:
        _probe_cache.pop(key, None)


def invalidate_gemini_cache() -> None:
    invalidate_provider_cache("gemini")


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
                message="Google Gemini API key is not configured on this server.",
            ),
            [],
        )

    base_url = get_gemini_base_url()
    key_digest = hashlib.sha256(api_key.encode("utf-8")).hexdigest()[:16]
    cache_key = ("gemini", base_url, key_digest, prefer_free_tier, allow_paid_models)
    if use_cache:
        cached = _probe_cache.get(cache_key)
        if cached and (time.monotonic() - cached[0]) < _PROBE_CACHE_TTL_SEC:
            return cached[1], list(cached[2])

    try:
        resp = await _http_get(
            http_client,
            f"{base_url}/models",
            headers={"x-goog-api-key": api_key},
            params={"pageSize": 100},
            timeout_sec=timeout_sec,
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


_GROQ_SKIP_KEYWORDS = (
    "whisper",
    "tts",
    "guard",
    "safeguard",
    "playai",
    "orpheus",
    "embedding",
    "moderation",
)

_GROQ_FAST_ORDER: dict[str, int] = {
    "llama-3.3-70b-versatile": 0,
    "llama-3.1-8b-instant": 1,
    "meta-llama/llama-4-scout-17b-16e-instruct": 2,
    "meta-llama/llama-4-maverick-17b-128e-instruct": 3,
    "qwen/qwen3-32b": 4,
    "deepseek-r1-distill-llama-70b": 5,
    "gemma2-9b-it": 6,
}


def _openai_provider_headers(
    provider_id: Literal["groq", "openrouter"],
    api_key: str,
) -> dict[str, str]:
    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
    }
    if provider_id == "openrouter":
        headers["HTTP-Referer"] = "https://github.com/krushnakaale/bhaiAI-Your-Personal-AI"
        headers["X-Title"] = "bhaiAI"
    return headers


def _is_openrouter_model_free(entry: dict[str, Any], model_id: str) -> bool:
    if model_id.lower().endswith(":free"):
        return True
    pricing = entry.get("pricing")
    if isinstance(pricing, dict):
        try:
            prompt_cost = float(pricing.get("prompt", "1"))
            comp_cost = float(pricing.get("completion", "1"))
            if prompt_cost == 0.0 and comp_cost == 0.0:
                return True
        except (TypeError, ValueError):
            pass
    return False


def _rank_openai_model(
    provider_id: Literal["groq", "openrouter"],
    model: LiveModelItem,
    prefer_free_tier: bool,
) -> tuple[int, int, int, str]:
    lower = model.id.lower()
    free_rank = 0 if (prefer_free_tier and model.is_free_tier) else (1 if model.is_free_tier else 2)
    if provider_id == "groq":
        fast_idx = _GROQ_FAST_ORDER.get(lower, 50)
        return (free_rank, fast_idx, -(model.context_window or 0), lower)

    family_rank = 2
    for idx, needle in enumerate(("llama-3.3", "gemini", "qwen", "deepseek", "mistral", "gemma")):
        if needle in lower:
            family_rank = 0
            return (free_rank, idx, -(model.context_window or 0), lower)
    if "free" in lower:
        family_rank = 1
    return (free_rank, family_rank * 20, -(model.context_window or 0), lower)


async def probe_openai_provider(
    provider_id: Literal["groq", "openrouter"],
    api_key: str | None,
    *,
    prefer_free_tier: bool = True,
    allow_paid_models: bool = False,
    timeout_sec: float = 8.0,
    http_client: httpx.AsyncClient | None = None,
    use_cache: bool = True,
) -> tuple[ProviderStatusItem, list[LiveModelItem]]:
    spec = OPENAI_COMPAT_PROVIDERS[provider_id]
    if not api_key:
        return (
            ProviderStatusItem(
                id=spec.id,
                name=spec.name,
                locality="cloud",
                configured=False,
                reachable=False,
                status="not_configured",
                message=f"{spec.name} API key is not configured on this server.",
            ),
            [],
        )

    base_url = get_openai_provider_base_url(provider_id)
    key_digest = hashlib.sha256(api_key.encode("utf-8")).hexdigest()[:16]
    cache_key = (spec.id, base_url, key_digest, prefer_free_tier, allow_paid_models)
    if use_cache:
        cached = _probe_cache.get(cache_key)
        if cached and (time.monotonic() - cached[0]) < _PROBE_CACHE_TTL_SEC:
            return cached[1], list(cached[2])

    try:
        resp = await _http_get(
            http_client,
            f"{base_url}/models",
            headers=_openai_provider_headers(provider_id, api_key),
            timeout_sec=timeout_sec,
        )
        if resp.status_code in (400, 401, 403):
            return (
                ProviderStatusItem(
                    id=spec.id,
                    name=spec.name,
                    locality="cloud",
                    configured=True,
                    reachable=False,
                    status="error",
                    message=f"{spec.name} rejected the API key (invalid key or unauthorized).",
                ),
                [],
            )
        if resp.status_code == 429:
            return (
                ProviderStatusItem(
                    id=spec.id,
                    name=spec.name,
                    locality="cloud",
                    configured=True,
                    reachable=True,
                    status="rate_limited",
                    message=f"{spec.name} rate limit reached (HTTP 429). Wait briefly and retry.",
                ),
                [],
            )
        if resp.status_code != 200:
            return (
                ProviderStatusItem(
                    id=spec.id,
                    name=spec.name,
                    locality="cloud",
                    configured=True,
                    reachable=False,
                    status="error",
                    message=f"{spec.name} returned HTTP {resp.status_code} during model discovery.",
                ),
                [],
            )

        payload = resp.json()
        raw_models = payload.get("data") or []
        models: list[LiveModelItem] = []
        for entry in raw_models:
            if not isinstance(entry, dict):
                continue
            model_id = str(entry.get("id") or "").strip()
            if not model_id:
                continue
            lower = model_id.lower()
            if entry.get("active") is False:
                continue
            if provider_id == "groq" and any(skip in lower for skip in _GROQ_SKIP_KEYWORDS):
                continue
            if provider_id == "openrouter" and any(
                skip in lower for skip in ("embedding", "moderation", "rerank", "tts", "whisper")
            ):
                continue

            display_name = str(entry.get("name") or model_id)
            ctx_raw = entry.get("context_length") or entry.get("context_window")
            ctx = int(ctx_raw) if isinstance(ctx_raw, (int, float)) and ctx_raw > 0 else None
            is_free = (
                True
                if provider_id == "groq"
                else _is_openrouter_model_free(entry, model_id)
            )
            available = is_free or allow_paid_models
            ctx_label = f"{int(ctx / 1000)}k ctx" if ctx else "Cloud"
            tier_label = "Free-tier eligible" if is_free else "Paid/Credit tier"
            models.append(
                LiveModelItem(
                    id=model_id,
                    display_name=display_name,
                    provider_id=provider_id,
                    provider_name=spec.name,
                    context_window=ctx,
                    is_free_tier=is_free,
                    available=available,
                    details=f"{ctx_label} · {tier_label}",
                )
            )

        models.sort(key=lambda m: _rank_openai_model(provider_id, m, prefer_free_tier))
        if provider_id == "openrouter" and len(models) > 80:
            free_subset = [m for m in models if m.is_free_tier]
            paid_subset = [m for m in models if not m.is_free_tier][: max(0, 80 - len(free_subset))]
            models = free_subset + paid_subset

        if not models:
            return (
                ProviderStatusItem(
                    id=spec.id,
                    name=spec.name,
                    locality="cloud",
                    configured=True,
                    reachable=True,
                    status="no_models",
                    message=f"{spec.name} key verified, but no chat models were returned.",
                ),
                [],
            )

        selectable = [m for m in models if m.available]
        status_item = ProviderStatusItem(
            id=spec.id,
            name=spec.name,
            locality="cloud",
            configured=True,
            reachable=True,
            status="ready",
            message=(
                f"Connected to {spec.name} ({len(selectable)} selectable model(s); "
                f"{len(models)} total discovered)."
            ),
            model_count=len(selectable),
        )
        _probe_cache[cache_key] = (time.monotonic(), status_item, list(models))
        return status_item, models
    except httpx.TimeoutException:
        return (
            ProviderStatusItem(
                id=spec.id,
                name=spec.name,
                locality="cloud",
                configured=True,
                reachable=False,
                status="offline",
                message=f"Timed out connecting to {spec.name}.",
            ),
            [],
        )
    except httpx.ConnectError:
        return (
            ProviderStatusItem(
                id=spec.id,
                name=spec.name,
                locality="cloud",
                configured=True,
                reachable=False,
                status="offline",
                message=f"Cannot reach {spec.name} (check internet connection).",
            ),
            [],
        )
    except Exception as exc:
        safe_err = redact_secrets(str(exc), [api_key])
        return (
            ProviderStatusItem(
                id=spec.id,
                name=spec.name,
                locality="cloud",
                configured=True,
                reachable=False,
                status="error",
                message=f"{spec.name} verification failed: {safe_err}",
            ),
            [],
        )


async def probe_provider(
    provider_id: ProviderId,
    api_key: str | None,
    *,
    prefer_free_tier: bool = True,
    allow_paid_models: bool = False,
    timeout_sec: float = 8.0,
    http_client: httpx.AsyncClient | None = None,
    use_cache: bool = True,
) -> tuple[ProviderStatusItem, list[LiveModelItem]]:
    if provider_id == "gemini":
        return await probe_gemini(
            api_key,
            prefer_free_tier=prefer_free_tier,
            allow_paid_models=allow_paid_models,
            timeout_sec=timeout_sec,
            http_client=http_client,
            use_cache=use_cache,
        )
    return await probe_openai_provider(
        provider_id,
        api_key,
        prefer_free_tier=prefer_free_tier,
        allow_paid_models=allow_paid_models,
        timeout_sec=timeout_sec,
        http_client=http_client,
        use_cache=use_cache,
    )


async def get_live_providers_status(
    settings: BhaiAISettings,
    credentials: CredentialStore,
    *,
    http_client: httpx.AsyncClient | None = None,
    use_cache: bool = True,
) -> ProvidersStatusResponse:
    prefer_free = settings.ai_models.prefer_free_tier
    allow_paid = settings.ai_models.allow_paid_models

    (gemini_status, gemini_models), (groq_status, groq_models), (openrouter_status, openrouter_models) = (
        await asyncio.gather(
            probe_gemini(
                credentials.get_secret("gemini"),
                prefer_free_tier=prefer_free,
                allow_paid_models=allow_paid,
                http_client=http_client,
                use_cache=use_cache,
            ),
            probe_openai_provider(
                "groq",
                credentials.get_secret("groq"),
                prefer_free_tier=prefer_free,
                allow_paid_models=allow_paid,
                http_client=http_client,
                use_cache=use_cache,
            ),
            probe_openai_provider(
                "openrouter",
                credentials.get_secret("openrouter"),
                prefer_free_tier=prefer_free,
                allow_paid_models=allow_paid,
                http_client=http_client,
                use_cache=use_cache,
            ),
        )
    )

    providers = [gemini_status, groq_status, openrouter_status]
    all_models = [*gemini_models, *groq_models, *openrouter_models]
    has_ready = any(
        p.status == "ready" for p in providers
    ) and any(m.available for m in all_models)
    return ProvidersStatusResponse(
        providers=providers,
        models=all_models,
        has_ready_provider=has_ready,
    )


MAX_TOTAL_INLINE_BYTES = 16 * 1024 * 1024


def _build_gemini_contents(
    messages: list[ChatMessageInput],
    upload_store: UploadStore | None,
    owner_id: str = "guest",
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
            try:
                loaded = upload_store.get(att_id, owner_id=owner_id) if upload_store else None
            except UploadValidationError:
                parts.append({"text": f"[Attachment {att_id} is restricted]"})
                continue
            if not loaded:
                parts.append({"text": f"[Attachment {att_id} is no longer stored on disk]"})
                continue
            record, raw_bytes = loaded
            if record.kind == "text":
                text_body = (
                    upload_store.get_text_content(att_id, owner_id=owner_id)
                    if upload_store
                    else ""
                )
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


def _is_grounding_capable_gemini_model(model_id: str) -> bool:
    lower = model_id.lower()
    return "gemma" not in lower and not _is_image_or_media_only_model(lower)


def _extract_grounding_metadata(candidate: dict[str, Any]) -> tuple[list[str], list[dict[str, str]]]:
    grounding = candidate.get("groundingMetadata")
    if not isinstance(grounding, dict):
        return ([], [])

    queries: list[str] = []
    for raw_q in grounding.get("webSearchQueries") or []:
        q = str(raw_q or "").strip()
        if q and q not in queries:
            queries.append(q)

    sources: list[dict[str, str]] = []
    seen_urls: set[str] = set()
    for chunk in grounding.get("groundingChunks") or []:
        if not isinstance(chunk, dict):
            continue
        web = chunk.get("web")
        if not isinstance(web, dict):
            continue
        url = str(web.get("uri") or "").strip()
        if not url.startswith(("https://", "http://")) or url in seen_urls:
            continue
        seen_urls.add(url)
        raw_title = str(web.get("title") or "").strip()
        if not raw_title:
            raw_title = url.split("://", 1)[1].split("/", 1)[0]
        sources.append({"title": raw_title, "url": url})

    return (queries, sources)


async def _stream_single_gemini_model(
    *,
    api_key: str,
    model_id: str,
    messages: list[ChatMessageInput],
    upload_store: UploadStore | None,
    owner_id: str = "guest",
    system_prompt: str,
    temperature: float,
    timeout_sec: float,
    web_search: bool = False,
    first_byte_timeout_sec: float | None = None,
    cancel_event: asyncio.Event,
    http_client: httpx.AsyncClient | None = None,
) -> AsyncIterator[tuple[str, dict[str, Any], int | None, str | None]]:
    """Yield (event, data, retryable_http_status, suggested_model) from one Gemini stream."""
    base_url = get_gemini_base_url()
    contents = _build_gemini_contents(messages, upload_store, owner_id=owner_id)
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
    if web_search and _is_grounding_capable_gemini_model(model_id):
        body["tools"] = [{"google_search": {}}]

    initial_read = first_byte_timeout_sec if first_byte_timeout_sec is not None else timeout_sec
    timeout = httpx.Timeout(connect=8.0, read=initial_read, write=15.0, pool=8.0)
    last_usage: dict[str, int] = {"prompt_tokens": 0, "completion_tokens": 0, "total_tokens": 0}
    finish_reason = "stop"
    emitted_any_delta = False
    collected_queries: list[str] = []
    collected_sources: list[dict[str, str]] = []
    seen_source_urls: set[str] = set()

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
                is_search_unsupported = web_search and response.status_code == 400 and any(
                    kw in msg.lower() for kw in ("search", "grounding", "tool")
                )
                suggested = _extract_suggested_model(msg) if is_retired else None
                retry_code = (
                    response.status_code
                    if not emitted_any_delta
                    and (response.status_code in (429, 503) or is_retired or is_search_unsupported)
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

                chunk_queries, chunk_sources = _extract_grounding_metadata(first)
                if chunk_queries or chunk_sources:
                    grounding_changed = False
                    for q in chunk_queries:
                        if q not in collected_queries:
                            collected_queries.append(q)
                            grounding_changed = True
                    for src in chunk_sources:
                        if src["url"] not in seen_source_urls:
                            seen_source_urls.add(src["url"])
                            collected_sources.append(src)
                            grounding_changed = True
                    if grounding_changed:
                        yield (
                            "sources",
                            {
                                "queries": list(collected_queries),
                                "sources": list(collected_sources),
                            },
                            None,
                            None,
                        )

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
    require_grounding: bool = False,
    http_client: httpx.AsyncClient | None = None,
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
                and (not require_grounding or _is_grounding_capable_gemini_model(m.id))
                and m.id not in candidates
            ):
                candidates.append(m.id)
                if len(candidates) >= 4:
                    break
    return candidates


async def select_web_search_gemini_model(
    *,
    api_key: str,
    settings: BhaiAISettings,
    http_client: httpx.AsyncClient | None = None,
) -> str | None:
    """Return top available Gemini model suitable for live Google Search grounding."""
    candidates = await _load_fallback_candidates(
        api_key=api_key,
        primary_model="",
        allow_paid_models=settings.ai_models.allow_paid_models,
        timeout_sec=settings.ai_models.timeout_sec,
        require_grounding=True,
        http_client=http_client,
    )
    if candidates:
        return candidates[0]
    if settings.ai_models.allow_paid_models:
        status, discovered = await probe_gemini(
            api_key,
            prefer_free_tier=settings.ai_models.prefer_free_tier,
            allow_paid_models=True,
            timeout_sec=min(settings.ai_models.timeout_sec, 6.0),
            http_client=http_client,
            use_cache=True,
        )
        if status.status == "ready":
            for m in discovered:
                if m.available and _is_grounding_capable_gemini_model(m.id):
                    return m.id
    return None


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
    memory_snippets: list[str] | None = None,
    project_context: str | None = None,
    web_search: bool = False,
    upload_store: UploadStore | None = None,
    owner_id: str = "guest",
    http_client: httpx.AsyncClient | None = None,
) -> AsyncIterator[StreamTokenEvent]:
    """Stream Gemini chat immediately with lazy cached fallback on 429, retirement, or initial stall."""
    if not is_eligible_free_tier_gemini_model(model_id) and not settings.ai_models.allow_paid_models:
        yield StreamTokenEvent(
            "error",
            {
                "code": "PAID_MODEL_APPROVAL_REQUIRED",
                "message": (
                    f"Model '{model_id}' requires 'Full model access' to be enabled in Settings -> AI Models."
                ),
            },
        )
        return

    tried: set[str] = set()
    queue: list[str] = [model_id]
    fallback_loaded = False
    fallback_reason: str | None = None
    if web_search and not _is_grounding_capable_gemini_model(model_id):
        grounding_candidates = await _load_fallback_candidates(
            api_key=api_key,
            primary_model=model_id,
            allow_paid_models=settings.ai_models.allow_paid_models,
            timeout_sec=timeout_sec,
            require_grounding=True,
            http_client=http_client,
        )
        if not grounding_candidates:
            yield StreamTokenEvent(
                "error",
                {
                    "code": "WEB_SEARCH_UNSUPPORTED",
                    "message": (
                        f"Selected model '{model_id}' does not support Google Search grounding. "
                        "Switch to a Gemini Flash model or disable Web Search."
                    ),
                },
            )
            return
        fallback_loaded = True
        fallback_reason = f"Model {model_id} does not support live Web Search."
        queue = list(grounding_candidates)

    system_prompt = build_system_prompt(
        settings,
        response_style_override=response_style,
        memory_snippets=memory_snippets,
        project_context=project_context,
        web_search=web_search,
    )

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
            owner_id=owner_id,
            system_prompt=system_prompt,
            temperature=temperature,
            timeout_sec=timeout_sec,
            web_search=web_search,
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
                        require_grounding=web_search,
                        http_client=http_client,
                    )
                    for candidate in lazy_candidates:
                        if candidate not in tried and candidate not in queue:
                            queue.append(candidate)

                if (
                    suggested_model
                    and suggested_model not in tried
                    and (not web_search or _is_grounding_capable_gemini_model(suggested_model))
                    and (is_eligible_free_tier_gemini_model(suggested_model) or settings.ai_models.allow_paid_models)
                ):
                    queue.insert(0, suggested_model)
                if any(c not in tried for c in queue):
                    if retryable_http in (400, 404):
                        fallback_reason = (
                            f"Model {active_model} does not support live Web Search."
                            if web_search and retryable_http == 400
                            else f"Model {active_model} unavailable for this key."
                        )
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


def _build_openai_messages(
    messages: list[ChatMessageInput],
    upload_store: UploadStore | None,
    system_prompt: str,
    owner_id: str = "guest",
) -> list[dict[str, Any]]:
    chat_turns = [m for m in messages if m.role in ("user", "assistant")]
    if not chat_turns:
        return []

    remaining_inline_bytes = MAX_TOTAL_INLINE_BYTES
    built_reversed: list[dict[str, Any]] = []

    for msg in reversed(chat_turns):
        if msg.role == "assistant" or not msg.attachment_ids:
            text_val = msg.content.strip()
            if text_val:
                built_reversed.append({"role": msg.role, "content": msg.content})
            continue

        blocks: list[dict[str, Any]] = []
        text_notes: list[str] = []
        for att_id in msg.attachment_ids:
            try:
                loaded = upload_store.get(att_id, owner_id=owner_id) if upload_store else None
            except UploadValidationError:
                text_notes.append(f"[Attachment {att_id} is restricted]")
                continue
            if not loaded:
                text_notes.append(f"[Attachment {att_id} is no longer stored on disk]")
                continue
            record, raw_bytes = loaded
            if record.kind == "text":
                text_body = (
                    upload_store.get_text_content(att_id, owner_id=owner_id)
                    if upload_store
                    else ""
                )
                text_notes.append(
                    f"[Attached file: {record.name} ({record.mime_type})]\n```\n{text_body or ''}\n```"
                )
            elif record.kind == "image" and len(raw_bytes) <= remaining_inline_bytes:
                remaining_inline_bytes -= len(raw_bytes)
                encoded = base64.b64encode(raw_bytes).decode("ascii")
                blocks.append(
                    {
                        "type": "image_url",
                        "image_url": {"url": f"data:{record.mime_type};base64,{encoded}"},
                    }
                )
            elif record.kind in ("pdf", "audio"):
                text_notes.append(
                    f"[Attached {record.kind.upper()}: {record.name} — Switch to a Google Gemini model for direct {record.kind} inspection]"
                )
            else:
                text_notes.append(
                    f"[Earlier attachment: {record.name} ({record.mime_type}, {record.size_bytes} bytes)]"
                )

        combined_text = "\n\n".join(
            segment for segment in [*text_notes, msg.content.strip()] if segment
        )
        if blocks:
            content_parts: list[dict[str, Any]] = []
            if combined_text:
                content_parts.append({"type": "text", "text": combined_text})
            else:
                content_parts.append(
                    {"type": "text", "text": "Please analyze the attached image(s) and help with them."}
                )
            content_parts.extend(blocks)
            built_reversed.append({"role": "user", "content": content_parts})
        elif combined_text:
            built_reversed.append({"role": "user", "content": combined_text})

    built_reversed.reverse()
    if not built_reversed:
        return []
    return [{"role": "system", "content": system_prompt}, *built_reversed]


async def _stream_single_openai_model(
    *,
    provider_id: Literal["groq", "openrouter"],
    api_key: str,
    model_id: str,
    messages: list[dict[str, Any]],
    temperature: float,
    timeout_sec: float,
    cancel_event: asyncio.Event,
    http_client: httpx.AsyncClient | None = None,
) -> AsyncIterator[tuple[str, dict[str, Any], int | None]]:
    spec = OPENAI_COMPAT_PROVIDERS[provider_id]
    base_url = get_openai_provider_base_url(provider_id)
    timeout = httpx.Timeout(connect=8.0, read=timeout_sec, write=15.0, pool=8.0)
    body: dict[str, Any] = {
        "model": model_id,
        "messages": messages,
        "temperature": temperature,
        "stream": True,
        "stream_options": {"include_usage": True},
    }
    last_usage: dict[str, int] = {"prompt_tokens": 0, "completion_tokens": 0, "total_tokens": 0}
    finish_reason = "stop"
    emitted_any_delta = False

    async def _run(client: httpx.AsyncClient) -> AsyncIterator[tuple[str, dict[str, Any], int | None]]:
        nonlocal finish_reason, emitted_any_delta, last_usage
        async with client.stream(
            "POST",
            f"{base_url}/chat/completions",
            headers=_openai_provider_headers(provider_id, api_key),
            json=body,
            timeout=timeout,
        ) as response:
            if response.status_code != 200:
                raw_err = (await response.aread()).decode("utf-8", errors="ignore")
                safe_err = redact_secrets(raw_err, [api_key])
                msg = f"{spec.name} error (HTTP {response.status_code})."
                try:
                    err_json = json.loads(safe_err)
                    err_obj = err_json.get("error")
                    if isinstance(err_obj, dict) and err_obj.get("message"):
                        msg = str(err_obj["message"])
                    elif err_json.get("message"):
                        msg = str(err_json["message"])
                except Exception:
                    pass

                retry_code = (
                    response.status_code
                    if not emitted_any_delta and response.status_code in (404, 429, 503)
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

                usage_obj = chunk.get("usage")
                if isinstance(usage_obj, dict):
                    prompt_t = int(usage_obj.get("prompt_tokens") or 0)
                    comp_t = int(usage_obj.get("completion_tokens") or 0)
                    total_t = int(usage_obj.get("total_tokens") or (prompt_t + comp_t))
                    last_usage = {
                        "prompt_tokens": prompt_t,
                        "completion_tokens": comp_t,
                        "total_tokens": total_t,
                    }

                choices = chunk.get("choices") or []
                if not choices:
                    continue
                first = choices[0]
                if first.get("finish_reason"):
                    finish_reason = str(first["finish_reason"]).lower()
                delta = first.get("delta") or {}
                content_piece = delta.get("content")
                if isinstance(content_piece, str) and content_piece:
                    emitted_any_delta = True
                    yield ("delta", {"text": content_piece}, None)

        yield ("done", {"finish_reason": finish_reason, "usage": last_usage}, None)

    try:
        if http_client is not None:
            async for item in _run(http_client):
                yield item
        else:
            async with httpx.AsyncClient(timeout=timeout) as local_client:
                async for item in _run(local_client):
                    yield item
    except httpx.TimeoutException:
        yield (
            "error",
            {"code": "TIMEOUT", "message": f"{spec.name} request timed out after {timeout_sec:.0f}s."},
            None,
        )
    except httpx.ConnectError:
        yield (
            "error",
            {
                "code": "CONNECTION_ERROR",
                "message": f"Cannot connect to {spec.name}. Check internet connectivity.",
            },
            None,
        )
    except asyncio.CancelledError:
        yield ("done", {"finish_reason": "cancelled", "usage": last_usage}, None)
        raise


async def _is_openai_model_allowed(
    provider_id: Literal["groq", "openrouter"],
    api_key: str,
    model_id: str,
    settings: BhaiAISettings,
    http_client: httpx.AsyncClient | None,
) -> bool:
    if settings.ai_models.allow_paid_models or provider_id == "groq":
        return True
    if model_id.lower().endswith(":free"):
        return True
    status, discovered = await probe_openai_provider(
        provider_id,
        api_key,
        prefer_free_tier=settings.ai_models.prefer_free_tier,
        allow_paid_models=settings.ai_models.allow_paid_models,
        timeout_sec=min(settings.ai_models.timeout_sec, 6.0),
        http_client=http_client,
        use_cache=True,
    )
    if status.status == "ready":
        match = next((m for m in discovered if m.id == model_id), None)
        if match is not None:
            return match.is_free_tier
    return False


async def stream_openai_chat(
    *,
    provider_id: Literal["groq", "openrouter"],
    api_key: str,
    model_id: str,
    messages: list[ChatMessageInput],
    settings: BhaiAISettings,
    temperature: float,
    timeout_sec: float,
    cancel_event: asyncio.Event,
    response_style: str | None = None,
    memory_snippets: list[str] | None = None,
    project_context: str | None = None,
    upload_store: UploadStore | None = None,
    owner_id: str = "guest",
    http_client: httpx.AsyncClient | None = None,
) -> AsyncIterator[StreamTokenEvent]:
    """Stream Groq / OpenRouter chat with OpenRouter free-tier enforcement & 429 fallback."""
    if not await _is_openai_model_allowed(provider_id, api_key, model_id, settings, http_client):
        yield StreamTokenEvent(
            "error",
            {
                "code": "PAID_MODEL_APPROVAL_REQUIRED",
                "message": (
                    f"Model '{model_id}' requires 'Full model access' to be enabled in Settings -> AI Models."
                ),
            },
        )
        return

    system_prompt = build_system_prompt(
        settings,
        response_style_override=response_style,
        memory_snippets=memory_snippets,
        project_context=project_context,
    )
    openai_messages = _build_openai_messages(
        messages,
        upload_store,
        system_prompt,
        owner_id=owner_id,
    )
    if not openai_messages:
        yield StreamTokenEvent(
            "error",
            {"code": "INVALID_INPUT", "message": "At least one user message or attachment is required."},
        )
        return

    tried: set[str] = set()
    queue: list[str] = [model_id]
    fallback_loaded = False
    fallback_reason: str | None = None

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

        retry_next = False
        async for ev_name, ev_data, retryable_http in _stream_single_openai_model(
            provider_id=provider_id,
            api_key=api_key,
            model_id=active_model,
            messages=openai_messages,
            temperature=temperature,
            timeout_sec=timeout_sec,
            cancel_event=cancel_event,
            http_client=http_client,
        ):
            if retryable_http is not None and settings.ai_models.enable_free_fallback:
                if not fallback_loaded:
                    fallback_loaded = True
                    status, discovered = await probe_openai_provider(
                        provider_id,
                        api_key,
                        prefer_free_tier=True,
                        allow_paid_models=settings.ai_models.allow_paid_models,
                        timeout_sec=min(timeout_sec, 6.0),
                        http_client=http_client,
                        use_cache=True,
                    )
                    if status.status == "ready":
                        for m in discovered:
                            if m.id != model_id and m.is_free_tier and m.available and m.id not in tried and m.id not in queue:
                                queue.append(m.id)
                                if len(queue) >= 4:
                                    break
                if any(c not in tried for c in queue):
                    fallback_reason = (
                        f"Model {active_model} unavailable."
                        if retryable_http == 404
                        else f"Rate-limited on {active_model}."
                    )
                    retry_next = True
                    break

            data = dict(ev_data)
            data["model_id"] = active_model
            yield StreamTokenEvent(ev_name, data)
            if ev_name in ("done", "error"):
                return

        if not retry_next:
            return
