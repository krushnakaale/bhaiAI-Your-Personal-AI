"""Persistence service for bhaiAI settings and token usage tracking in SQLite."""

from __future__ import annotations

import json
import threading
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session, sessionmaker

from app.db import SettingsRecord, UsageRecord
from app.schemas.chat import ModelUsageSummary, UsageStatsResponse
from app.schemas.settings import AboutMetadata, BhaiAISettings

DEFAULT_PROFILE_KEY = "default"


def _deep_merge(base: dict[str, Any], patch: dict[str, Any]) -> dict[str, Any]:
    merged = dict(base)
    for key, value in patch.items():
        if key == "about":
            continue
        if isinstance(value, dict) and isinstance(merged.get(key), dict):
            merged[key] = _deep_merge(merged[key], value)
        else:
            merged[key] = value
    return merged


def _sanitize_legacy_payload(raw: dict[str, Any]) -> dict[str, Any]:
    """Migrate any pre-cloud settings rows cleanly without failing validation."""
    cleaned = dict(raw)
    ai_cfg = cleaned.get("ai_models")
    if isinstance(ai_cfg, dict):
        ai_cfg = dict(ai_cfg)
        if ai_cfg.get("default_provider") not in ("gemini", "groq", "openrouter"):
            ai_cfg["default_provider"] = "gemini"
        if ai_cfg.get("default_model") in ("qwen2.5-coder:3b", "gemini-2.5-flash", "gemini-2.5-flash-legacy"):
            ai_cfg["default_model"] = ""
        ai_cfg.pop("ollama_base_url", None)
        ai_cfg.pop("custom_openai_base_url", None)
        ai_cfg.pop("default_mode", None)
        cleaned["ai_models"] = ai_cfg
    cleaned["about"] = AboutMetadata().model_dump()
    return cleaned


class SettingsRepository:
    """Thread-safe repository for settings and token usage records in SQLite."""

    def __init__(self, session_factory: sessionmaker[Session]) -> None:
        self._session_factory = session_factory
        self._lock = threading.RLock()

    def get(self) -> BhaiAISettings:
        with self._lock:
            with self._session_factory() as session:
                record = session.get(SettingsRecord, DEFAULT_PROFILE_KEY)
                if record is None:
                    defaults = BhaiAISettings()
                    self._save(session, defaults)
                    return defaults
                raw = _sanitize_legacy_payload(json.loads(record.payload_json))
                return BhaiAISettings.model_validate(raw)

    def patch(self, partial: dict[str, Any]) -> BhaiAISettings:
        with self._lock:
            with self._session_factory() as session:
                record = session.get(SettingsRecord, DEFAULT_PROFILE_KEY)
                if record is None:
                    current = BhaiAISettings().model_dump()
                else:
                    current = _sanitize_legacy_payload(json.loads(record.payload_json))
                merged = _deep_merge(current, partial)
                merged["about"] = AboutMetadata().model_dump()
                validated = BhaiAISettings.model_validate(merged)
                self._save(session, validated)
                return validated

    def reset(self) -> BhaiAISettings:
        with self._lock:
            with self._session_factory() as session:
                defaults = BhaiAISettings()
                self._save(session, defaults)
                return defaults

    def record_usage(
        self,
        *,
        provider_id: str,
        model_id: str,
        prompt_tokens: int,
        completion_tokens: int,
        total_tokens: int,
        status: str = "complete",
    ) -> None:
        with self._lock:
            with self._session_factory() as session:
                session.add(
                    UsageRecord(
                        provider_id=provider_id,
                        model_id=model_id,
                        prompt_tokens=max(0, prompt_tokens),
                        completion_tokens=max(0, completion_tokens),
                        total_tokens=max(0, total_tokens),
                        status=status,
                    )
                )
                session.commit()

    def get_usage_stats(self, monthly_limit: int) -> UsageStatsResponse:
        with self._lock:
            with self._session_factory() as session:
                rows = session.execute(
                    select(
                        UsageRecord.provider_id,
                        UsageRecord.model_id,
                        func.count(UsageRecord.id),
                        func.coalesce(func.sum(UsageRecord.prompt_tokens), 0),
                        func.coalesce(func.sum(UsageRecord.completion_tokens), 0),
                        func.coalesce(func.sum(UsageRecord.total_tokens), 0),
                    ).group_by(UsageRecord.provider_id, UsageRecord.model_id)
                ).all()

        by_model = [
            ModelUsageSummary(
                provider_id=str(r[0]),
                model_id=str(r[1]),
                request_count=int(r[2]),
                prompt_tokens=int(r[3]),
                completion_tokens=int(r[4]),
                total_tokens=int(r[5]),
            )
            for r in rows
        ]
        return UsageStatsResponse(
            request_count=sum(m.request_count for m in by_model),
            prompt_tokens=sum(m.prompt_tokens for m in by_model),
            completion_tokens=sum(m.completion_tokens for m in by_model),
            total_tokens=sum(m.total_tokens for m in by_model),
            monthly_limit=monthly_limit,
            by_model=by_model,
        )

    def reset_usage_stats(self) -> None:
        with self._lock:
            with self._session_factory() as session:
                session.query(UsageRecord).delete()
                session.commit()

    def _save(self, session: Session, settings: BhaiAISettings) -> None:
        payload_json = settings.model_dump_json()
        existing = session.get(SettingsRecord, DEFAULT_PROFILE_KEY)
        if existing is None:
            session.add(SettingsRecord(key=DEFAULT_PROFILE_KEY, payload_json=payload_json))
        else:
            existing.payload_json = payload_json
        session.commit()
