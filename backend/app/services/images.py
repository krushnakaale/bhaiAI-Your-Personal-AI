"""Realistic Cloud AI image generation with Gemini Prompt Director, Nano Banana, and Pollinations Studio."""

from __future__ import annotations

import asyncio
import base64
import hashlib
import json
import os
import re
import time
from typing import Any
import urllib.parse

import httpx

from app.schemas.chat import (
    AspectRatio,
    AttachmentItem,
    ImageGenerateResponse,
    ImageQuality,
    ImageStylePreset,
    PollinationsImageModelItem,
    PollinationsStatusResponse,
)
from app.schemas.settings import BhaiAISettings
from app.security.credentials import redact_secrets
from app.services.providers import get_gemini_base_url, is_eligible_free_tier_gemini_model
from app.services.uploads import UploadStore

DEFAULT_GEMINI_IMAGE_MODELS = (
    "gemini-3.1-flash-lite-image",
    "gemini-3.1-flash-image",
    "gemini-2.5-flash-image",
)

POLLINATIONS_CLASSIC_URL = "https://image.pollinations.ai/prompt"
POLLINATIONS_STUDIO_URL = "https://gen.pollinations.ai/image"
POLLINATIONS_ACCOUNT_URL = "https://gen.pollinations.ai/account/profile"

_GEMINI_IMAGE_QUOTA_TTL_SEC = 300.0
_gemini_image_quota_blocked_until: dict[str, float] = {}

IMAGE_DIMENSIONS: dict[ImageQuality, dict[AspectRatio, tuple[int, int]]] = {
    "standard": {
        "1:1": (512, 512),
        "16:9": (768, 432),
        "9:16": (432, 768),
        "4:3": (640, 480),
        "3:2": (720, 480),
    },
    "hd": {
        "1:1": (1024, 1024),
        "16:9": (1280, 720),
        "9:16": (720, 1280),
        "4:3": (1152, 864),
        "3:2": (1200, 800),
    },
}

STYLE_PROMPT_GUIDANCE: dict[ImageStylePreset, str] = {
    "realistic": (
        "Photorealistic DSLR photograph, natural surface micro-textures, "
        "authentic natural lighting, realistic shadows, 35mm f/2.0 lens depth of field, lifelike colors"
    ),
    "cinematic": (
        "35mm cinema movie still, dramatic volumetric natural lighting, atmospheric depth, "
        "anamorphic bokeh, subtle film grain, rich tonal contrast"
    ),
    "portrait": (
        "Candid 85mm f/1.4 portrait photograph, expressive realistic eyes with catchlights, "
        "natural hair strands and skin texture, soft creamy background bokeh, golden-hour lighting"
    ),
    "art": (
        "High-detail digital concept artwork, expressive brushwork, luminous depth, crisp silhouettes"
    ),
    "3d": (
        "Photorealistic physically-based 3D render, realistic materials, global illumination, "
        "clean studio reflections, architectural precision"
    ),
    "logo": (
        "Clean minimalist vector emblem logo, sharp geometric forms, balanced negative space, "
        "isolated centered presentation"
    ),
}

STYLE_NEGATIVE_DEFAULTS: dict[ImageStylePreset, str] = {
    "realistic": (
        "cartoon, anime, illustration, cgi, 3d render, plastic skin, airbrushed, "
        "blurry, low quality, deformed hands, extra fingers, watermark, signature, text"
    ),
    "cinematic": "cartoon, anime, flat lighting, lowres, watermark, distorted face, extra limbs",
    "portrait": (
        "plastic skin, porcelain doll, cgi, anime, cartoon, crossed eyes, deformed hands, "
        "watermark, blurry"
    ),
    "art": "blurry, muddy colors, lowres, distorted anatomy, watermark, text",
    "3d": "low poly, blurry textures, noisy artifacts, watermark, text",
    "logo": "cluttered background, photorealistic clutter, blurry edges, watermark, messy text",
}

POLLINATIONS_STUDIO_MODELS: list[PollinationsImageModelItem] = [
    PollinationsImageModelItem(
        id="flux-klein",
        name="FLUX.2 Klein 4B",
        description="Sharp photorealistic detail and fast generation",
    ),
    PollinationsImageModelItem(
        id="zimage",
        name="Z-Image Turbo",
        description="Built-in upscaling for crisp HD photography",
    ),
    PollinationsImageModelItem(
        id="flux.1.1-pro",
        name="FLUX 1.1 Pro",
        description="Studio realism and nuanced composition",
    ),
    PollinationsImageModelItem(
        id="flux",
        name="FLUX.1 Schnell",
        description="Fast general-purpose generation",
    ),
    PollinationsImageModelItem(
        id="microsoft/mai-image-2.7",
        name="MAI Image 2.7",
        description="Natural lighting and fine textures",
    ),
]


class ImageGenerationError(RuntimeError):
    def __init__(self, message: str, status_code: int = 502) -> None:
        super().__init__(message)
        self.status_code = status_code


def invalidate_image_quota_cache() -> None:
    _gemini_image_quota_blocked_until.clear()


def get_pollinations_classic_url() -> str:
    return os.environ.get("BHAIAI_POLLINATIONS_BASE_URL", POLLINATIONS_CLASSIC_URL).rstrip("/")


def get_pollinations_studio_url() -> str:
    return os.environ.get("BHAIAI_POLLINATIONS_STUDIO_URL", POLLINATIONS_STUDIO_URL).rstrip("/")


def get_pollinations_account_url() -> str:
    return os.environ.get("BHAIAI_POLLINATIONS_ACCOUNT_URL", POLLINATIONS_ACCOUNT_URL).rstrip("/")


def _is_gemini_image_model(model_id: str | None) -> bool:
    if not model_id:
        return False
    lower = model_id.lower()
    return "image" in lower or "nano-banana" in lower


def _ext_from_mime(mime_type: str) -> str:
    lower = mime_type.lower()
    if "png" in lower:
        return "png"
    if "webp" in lower:
        return "webp"
    if "gif" in lower:
        return "gif"
    return "jpg"


async def probe_pollinations_key(
    api_key: str | None,
    *,
    http_client: httpx.AsyncClient | None = None,
    timeout_sec: float = 8.0,
) -> PollinationsStatusResponse:
    if not api_key:
        return PollinationsStatusResponse(
            configured=False,
            ok=False,
            saved=False,
            message=(
                "No Pollinations key configured. Free Classic mode works automatically; "
                "add a free key from enter.pollinations.ai to unlock HD FLUX.2 / Z-Image without Classic cooldowns."
            ),
            models=POLLINATIONS_STUDIO_MODELS,
        )

    url = get_pollinations_account_url()
    headers = {"Authorization": f"Bearer {api_key.strip()}", "User-Agent": "bhaiAI/0.1"}
    try:
        if http_client is not None:
            resp = await http_client.get(url, headers=headers, timeout=timeout_sec)
        else:
            async with httpx.AsyncClient(timeout=timeout_sec) as client:
                resp = await client.get(url, headers=headers)

        if resp.status_code in (401, 403):
            return PollinationsStatusResponse(
                configured=True,
                ok=False,
                saved=False,
                message="Pollinations rejected the API key. Check your key at enter.pollinations.ai/keys.",
                models=POLLINATIONS_STUDIO_MODELS,
            )
        if resp.status_code != 200:
            return PollinationsStatusResponse(
                configured=True,
                ok=False,
                saved=False,
                message=f"Pollinations verification returned HTTP {resp.status_code}.",
                models=POLLINATIONS_STUDIO_MODELS,
            )
        return PollinationsStatusResponse(
            configured=True,
            ok=True,
            saved=True,
            message="Pollinations Studio connected — HD models (FLUX.2 Klein, Z-Image Turbo, FLUX 1.1 Pro) unlocked.",
            models=POLLINATIONS_STUDIO_MODELS,
        )
    except httpx.TimeoutException:
        return PollinationsStatusResponse(
            configured=True,
            ok=False,
            saved=False,
            message="Timed out connecting to Pollinations API.",
            models=POLLINATIONS_STUDIO_MODELS,
        )
    except httpx.ConnectError:
        return PollinationsStatusResponse(
            configured=True,
            ok=False,
            saved=False,
            message="Cannot reach Pollinations API.",
            models=POLLINATIONS_STUDIO_MODELS,
        )


async def enhance_image_prompt(
    *,
    prompt: str,
    style: ImageStylePreset,
    aspect_ratio: AspectRatio,
    api_key: str | None,
    http_client: httpx.AsyncClient | None,
) -> tuple[str, bool]:
    """
    Use fast Gemini Flash to translate (Marathi/Hindi/English) and expand short prompts
    into photorealistic camera/lighting descriptions tailored to the selected style.
    Returns (final_prompt, used_ai_enhancer).
    """
    clean = prompt.strip()
    fallback_suffix = STYLE_PROMPT_GUIDANCE.get(style, STYLE_PROMPT_GUIDANCE["realistic"])
    if not api_key:
        return f"{clean}, {fallback_suffix}", False

    base_url = get_gemini_base_url()
    style_desc = STYLE_PROMPT_GUIDANCE.get(style, STYLE_PROMPT_GUIDANCE["realistic"])
    director_instruction = (
        "You are an expert photography and AI image prompt director. "
        "Rewrite the user's request into a single vivid, ultra-realistic English image-generation prompt (40-85 words). "
        "Rules:\n"
        "- Translate any non-English words (such as Marathi, Hindi, or Hinglish) accurately into natural English.\n"
        "- Preserve 100% of the requested subject, pose, clothing, setting, mood, and colors without inventing unrelated subjects.\n"
        f"- Target visual style: {style_desc}.\n"
        f"- Target framing: {aspect_ratio} aspect ratio.\n"
        "- Output ONLY the rewritten prompt text with no quotes, markdown, labels, or explanations."
    )
    body = {
        "systemInstruction": {"parts": [{"text": director_instruction}]},
        "contents": [{"role": "user", "parts": [{"text": clean}]}],
        "generationConfig": {
            "temperature": 0.4,
            "maxOutputTokens": 180,
            "thinkingConfig": {"thinkingLevel": "minimal"},
        },
    }
    headers = {"x-goog-api-key": api_key, "Content-Type": "application/json"}
    timeout = httpx.Timeout(connect=5.0, read=6.0, write=8.0, pool=5.0)

    try:
        for director_model in ("gemini-3-flash-preview", "gemini-3.1-flash-lite"):
            gen_cfg: dict[str, Any] = {"temperature": 0.4, "maxOutputTokens": 180}
            if director_model == "gemini-3-flash-preview":
                gen_cfg["thinkingConfig"] = {"thinkingLevel": "minimal"}
            req_body = {**body, "generationConfig": gen_cfg}
            if http_client is not None:
                resp = await http_client.post(
                    f"{base_url}/models/{director_model}:generateContent",
                    headers=headers,
                    json=req_body,
                    timeout=timeout,
                )
            else:
                async with httpx.AsyncClient(timeout=timeout) as client:
                    resp = await client.post(
                        f"{base_url}/models/{director_model}:generateContent",
                        headers=headers,
                        json=req_body,
                    )
            if resp.status_code != 200:
                continue
            data = resp.json()
            parts = (data.get("candidates") or [{}])[0].get("content", {}).get("parts") or []
            text = " ".join(
                str(p.get("text") or "").strip()
                for p in parts
                if isinstance(p, dict) and p.get("text") and not p.get("thought")
            ).strip()
            if len(text) >= 12:
                return text.strip('"').strip("'"), True
        return f"{clean}, {fallback_suffix}", False
    except Exception:
        return f"{clean}, {fallback_suffix}", False


async def _try_gemini_image(
    *,
    api_key: str,
    model_id: str,
    final_prompt: str,
    style: ImageStylePreset,
    aspect_ratio: AspectRatio,
    reference_attachment_ids: list[str],
    upload_store: UploadStore,
    owner_id: str = "guest",
    timeout_sec: float,
    http_client: httpx.AsyncClient | None,
) -> tuple[ImageGenerateResponse | None, str | None, bool]:
    """Attempt image generation with a Gemini image model."""
    base_url = get_gemini_base_url()
    parts: list[dict[str, Any]] = []
    for att_id in reference_attachment_ids:
        loaded = upload_store.get(att_id, owner_id=owner_id)
        if not loaded:
            continue
        record, raw_bytes = loaded
        if record.kind == "image":
            parts.append(
                {
                    "inlineData": {
                        "mimeType": record.mime_type,
                        "data": base64.b64encode(raw_bytes).decode("ascii"),
                    }
                }
            )

    prompt_with_ratio = (
        f"{final_prompt}\n(Aspect ratio: {aspect_ratio})"
        if aspect_ratio != "1:1"
        else final_prompt
    )
    parts.append({"text": prompt_with_ratio})

    body: dict[str, Any] = {
        "contents": [{"role": "user", "parts": parts}],
        "generationConfig": {"responseModalities": ["TEXT", "IMAGE"]},
    }
    headers = {"x-goog-api-key": api_key, "Content-Type": "application/json"}
    timeout = httpx.Timeout(connect=8.0, read=max(timeout_sec, 45.0), write=15.0, pool=8.0)

    if http_client is not None:
        resp = await http_client.post(
            f"{base_url}/models/{model_id}:generateContent",
            headers=headers,
            json=body,
            timeout=timeout,
        )
    else:
        async with httpx.AsyncClient(timeout=timeout) as client:
            resp = await client.post(
                f"{base_url}/models/{model_id}:generateContent",
                headers=headers,
                json=body,
            )

    if resp.status_code != 200:
        safe_raw = redact_secrets(resp.text, [api_key])
        err_msg = f"Gemini image error (HTTP {resp.status_code})."
        try:
            detail = json.loads(safe_raw).get("error", {}).get("message")
            if detail:
                err_msg = str(detail)
        except Exception:
            pass
        is_limit_zero = resp.status_code == 429 and "limit: 0" in err_msg.lower()
        return None, err_msg, is_limit_zero

    payload = resp.json()
    usage_meta = payload.get("usageMetadata") or {}
    usage = {
        "prompt_tokens": int(usage_meta.get("promptTokenCount") or 0),
        "completion_tokens": int(usage_meta.get("candidatesTokenCount") or 0),
        "total_tokens": int(usage_meta.get("totalTokenCount") or 0),
    }

    candidates = payload.get("candidates") or []
    parts_out = (candidates[0].get("content") or {}).get("parts") or [] if candidates else []
    saved_attachments: list[AttachmentItem] = []
    caption_chunks: list[str] = []

    for idx, part in enumerate(parts_out):
        if not isinstance(part, dict):
            continue
        if part.get("text") and not part.get("thought"):
            caption_chunks.append(str(part["text"]).strip())
            continue
        inline = part.get("inlineData") or part.get("inline_data")
        if isinstance(inline, dict) and inline.get("data"):
            mime_type = str(inline.get("mimeType") or inline.get("mime_type") or "image/png")
            raw_img = base64.b64decode(str(inline["data"]))
            ext = _ext_from_mime(mime_type)
            record = upload_store.save(
                filename=f"gemini-image-{int(time.time())}-{idx + 1}.{ext}",
                content_type=mime_type,
                data=raw_img,
                owner_id=owner_id,
            )
            saved_attachments.append(
                AttachmentItem(
                    id=record.id,
                    name=record.name,
                    mime_type=record.mime_type,
                    size_bytes=record.size_bytes,
                    kind=record.kind,
                    url=f"/api/uploads/{record.id}",
                )
            )

    if not saved_attachments:
        return None, "Gemini returned no generated image bytes for this prompt.", False

    return (
        ImageGenerateResponse(
            ok=True,
            provider_id="gemini",
            model_id=model_id,
            caption="\n".join(caption_chunks) or f"Generated {style} image with {model_id}.",
            enhanced_prompt=final_prompt,
            style=style,
            dimensions=aspect_ratio,
            attachments=saved_attachments,
            usage=usage,
        ),
        None,
        False,
    )


def _extract_retry_seconds(message: str) -> float | None:
    match = re.search(r"retry after\s+(\d+)\s*s", message.lower())
    if not match:
        return None
    return float(match.group(1))


async def _generate_via_pollinations(
    *,
    raw_prompt: str,
    final_prompt: str,
    negative_prompt: str,
    style: ImageStylePreset,
    quality: ImageQuality,
    aspect_ratio: AspectRatio,
    image_model: str | None,
    pollinations_key: str | None,
    upload_store: UploadStore,
    owner_id: str = "guest",
    notice: str | None,
    timeout_sec: float,
    http_client: httpx.AsyncClient | None,
) -> ImageGenerateResponse:
    use_studio = bool(pollinations_key and pollinations_key.strip())
    effective_quality: ImageQuality = quality
    width, height = IMAGE_DIMENSIONS[effective_quality].get(aspect_ratio, (512, 512))
    selected_model = (image_model or ("flux-klein" if use_studio else "flux")).strip()
    seed = int(time.time() * 1000) % 10_000_000
    encoded_prompt = urllib.parse.quote(final_prompt, safe="")

    params: dict[str, str | int | bool] = {
        "width": width,
        "height": height,
        "model": selected_model,
        "nologo": "true",
        "enhance": "false",
        "seed": seed,
    }
    if negative_prompt.strip():
        params["negative_prompt"] = negative_prompt.strip()
    if use_studio and quality == "hd":
        params["quality"] = "high"

    query = urllib.parse.urlencode(params)
    if use_studio:
        base_url = get_pollinations_studio_url()
        url = f"{base_url}/{encoded_prompt}?{query}"
        assert pollinations_key is not None
        headers = {
            "Authorization": f"Bearer {pollinations_key.strip()}",
            "User-Agent": "bhaiAI/0.1",
        }
        provider_label = "pollinations-studio"
    else:
        base_url = get_pollinations_classic_url()
        url = f"{base_url}/{encoded_prompt}?{query}"
        headers = {"User-Agent": "bhaiAI/0.1"}
        provider_label = "pollinations"

    timeout = httpx.Timeout(connect=10.0, read=max(timeout_sec, 50.0), write=15.0, pool=10.0)
    resp: httpx.Response | None = None

    for attempt in range(2):
        if http_client is not None:
            resp = await http_client.get(url, headers=headers, follow_redirects=True, timeout=timeout)
        else:
            async with httpx.AsyncClient(timeout=timeout, follow_redirects=True) as client:
                resp = await client.get(url, headers=headers)

        if resp.status_code in (500, 502, 503, 504) and attempt == 0:
            wait_sec = 1.5
            try:
                err_msg = str(resp.json().get("error", {}).get("message") or "")
                parsed_wait = _extract_retry_seconds(err_msg)
                if parsed_wait is not None and parsed_wait <= 5.0:
                    wait_sec = parsed_wait + 0.4
            except Exception:
                pass
            await asyncio.sleep(wait_sec)
            continue
        break

    assert resp is not None
    content_type = resp.headers.get("content-type", "")
    if resp.status_code in (401, 403):
        raise ImageGenerationError(
            "Pollinations Studio rejected the stored API key. Re-verify or remove it in Settings -> AI Models.",
            status_code=401,
        )

    if resp.status_code in (402, 429):
        detail = "Free image provider cooldown reached."
        try:
            err_json = resp.json()
            msg = err_json.get("error", {}).get("message") or err_json.get("message")
            if msg:
                detail = str(msg)
        except Exception:
            pass
        raise ImageGenerationError(
            f"{detail} Add a free Pollinations API key (enter.pollinations.ai) in Settings -> AI Models for HD images without Classic cooldowns.",
            status_code=429,
        )

    if resp.status_code != 200 or not content_type.lower().startswith("image/") or len(resp.content) < 256:
        detail = f"HTTP {resp.status_code} ({content_type or 'unknown content'})"
        try:
            msg = resp.json().get("error", {}).get("message")
            if msg:
                detail = str(msg)
        except Exception:
            pass
        raise ImageGenerationError(
            f"Image provider unavailable: {detail}",
            status_code=503 if resp.status_code == 503 else 502,
        )

    ext = _ext_from_mime(content_type)
    record = upload_store.save(
        filename=f"bhaiai-{style}-{seed}.{ext}",
        content_type=content_type.split(";", 1)[0].strip(),
        data=resp.content,
        owner_id=owner_id,
    )
    return ImageGenerateResponse(
        ok=True,
        provider_id=provider_label,
        model_id=selected_model,
        caption=f"Generated {style} image ({width}x{height}) for: {raw_prompt}",
        enhanced_prompt=final_prompt,
        style=style,
        dimensions=f"{width}x{height}",
        notice=notice,
        attachments=[
            AttachmentItem(
                id=record.id,
                name=record.name,
                mime_type=record.mime_type,
                size_bytes=record.size_bytes,
                kind=record.kind,
                url=f"/api/uploads/{record.id}",
            )
        ],
        usage=None,
    )


async def generate_image_asset(
    *,
    prompt: str,
    requested_model_id: str | None,
    image_model: str | None = None,
    aspect_ratio: AspectRatio = "1:1",
    style: ImageStylePreset = "realistic",
    quality: ImageQuality = "standard",
    auto_enhance: bool = True,
    negative_prompt: str = "",
    reference_attachment_ids: list[str] | None = None,
    api_key: str | None = None,
    pollinations_key: str | None = None,
    settings: BhaiAISettings,
    upload_store: UploadStore,
    owner_id: str = "guest",
    http_client: httpx.AsyncClient | None = None,
) -> ImageGenerateResponse:
    """Generate realistic AI images via Gemini Prompt Director + Gemini Nano Banana / Pollinations Studio."""
    clean_prompt = prompt.strip()
    if not clean_prompt:
        raise ImageGenerationError("Image prompt cannot be empty.", status_code=400)

    if (
        requested_model_id
        and _is_gemini_image_model(requested_model_id)
        and not is_eligible_free_tier_gemini_model(requested_model_id)
        and not settings.ai_models.allow_paid_models
    ):
        raise ImageGenerationError(
            f"Model '{requested_model_id}' requires paid tier approval in Settings -> AI Models.",
            status_code=400,
        )

    final_prompt = clean_prompt
    if auto_enhance:
        final_prompt, _ = await enhance_image_prompt(
            prompt=clean_prompt,
            style=style,
            aspect_ratio=aspect_ratio,
            api_key=api_key,
            http_client=http_client,
        )

    resolved_negative = negative_prompt.strip() or STYLE_NEGATIVE_DEFAULTS.get(style, "")
    notice: str | None = None
    last_gemini_err: str | None = None
    ref_ids = reference_attachment_ids or []

    # If user didn't force a Pollinations model, attempt Gemini Nano Banana first when quota allows
    should_try_gemini = bool(api_key) and not (
        pollinations_key and image_model and image_model in {m.id for m in POLLINATIONS_STUDIO_MODELS}
    )

    if should_try_gemini and api_key:
        cache_key = f"{get_gemini_base_url()}|{hashlib.sha256(api_key.encode('utf-8')).hexdigest()[:16]}"
        blocked_until = _gemini_image_quota_blocked_until.get(cache_key, 0.0)
        if time.monotonic() < blocked_until:
            if not pollinations_key:
                notice = (
                    "Google Gemini Free Tier sets image quota to limit: 0 on this key. "
                    "Generated via free Pollinations fallback."
                )
        else:
            candidate_models: list[str] = []
            if requested_model_id and _is_gemini_image_model(requested_model_id):
                candidate_models.append(requested_model_id)
            for m in DEFAULT_GEMINI_IMAGE_MODELS:
                if m not in candidate_models and (
                    is_eligible_free_tier_gemini_model(m) or settings.ai_models.allow_paid_models
                ):
                    candidate_models.append(m)

            for gemini_model in candidate_models:
                try:
                    img_resp, err_msg, is_limit_zero = await _try_gemini_image(
                        api_key=api_key,
                        model_id=gemini_model,
                        final_prompt=final_prompt,
                        style=style,
                        aspect_ratio=aspect_ratio,
                        reference_attachment_ids=ref_ids,
                        upload_store=upload_store,
                        owner_id=owner_id,
                        timeout_sec=settings.ai_models.timeout_sec,
                        http_client=http_client,
                    )
                except httpx.TimeoutException:
                    err_msg = f"Timed out waiting for {gemini_model}."
                    is_limit_zero = False
                    img_resp = None
                except httpx.ConnectError:
                    err_msg = "Cannot connect to Google Gemini API."
                    is_limit_zero = False
                    img_resp = None

                if img_resp is not None:
                    return img_resp
                last_gemini_err = err_msg
                if is_limit_zero:
                    _gemini_image_quota_blocked_until[cache_key] = time.monotonic() + _GEMINI_IMAGE_QUOTA_TTL_SEC
                    if not pollinations_key:
                        notice = (
                            "Google Gemini Free Tier sets image quota to limit: 0 on this key. "
                            "Generated via free Pollinations fallback."
                        )
                    break

    if not settings.ai_models.enable_free_fallback and api_key and last_gemini_err and not pollinations_key:
        raise ImageGenerationError(last_gemini_err, status_code=429)

    if not notice and last_gemini_err and not pollinations_key:
        notice = f"Gemini image model unavailable ({last_gemini_err}). Generated via free Pollinations fallback."

    try:
        return await _generate_via_pollinations(
            raw_prompt=clean_prompt,
            final_prompt=final_prompt,
            negative_prompt=resolved_negative,
            style=style,
            quality=quality,
            aspect_ratio=aspect_ratio,
            image_model=image_model,
            pollinations_key=pollinations_key,
            upload_store=upload_store,
            owner_id=owner_id,
            notice=notice,
            timeout_sec=settings.ai_models.timeout_sec,
            http_client=http_client,
        )
    except httpx.TimeoutException as exc:
        raise ImageGenerationError("Image generation timed out. Please retry.", status_code=504) from exc
    except httpx.ConnectError as exc:
        raise ImageGenerationError("Cannot reach cloud image generation service.", status_code=503) from exc
