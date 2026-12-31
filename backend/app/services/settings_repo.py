"""Persistence service for bhaiAI settings and token usage tracking in SQLite."""

from __future__ import annotations

import json
import threading
from typing import Any

from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session, sessionmaker

from app.db import SettingsRecord, UsageRecord
from app.schemas.chat import ModelUsageSummary, UsageStatsResponse
from app.schemas.settings import AboutMetadata, BhaiAISettings


def _settings_key(owner_id: str) -> str:
    clean = (owner_id or "guest").strip() or "guest"
    return clean[:160]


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
    """Thread-safe repository for per-user settings and token usage records in SQLite."""

    def __init__(self, session_factory: sessionmaker[Session]) -> None:
        self._session_factory = session_factory
        self._lock = threading.RLock()

    def _find_record(self, session: Session, owner_id: str) -> SettingsRecord | None:
        safe_owner = _settings_key(owner_id)
        return session.scalar(
            select(SettingsRecord).where(SettingsRecord.user_id == safe_owner)
        )

    def get(self, owner_id: str = "guest") -> BhaiAISettings:
        safe_owner = _settings_key(owner_id)
        with self._lock:
            with self._session_factory() as session:
                record = self._find_record(session, safe_owner)
                if record is None:
                    defaults = BhaiAISettings()
                    self._save(session, defaults, safe_owner)
                    return defaults
                raw = _sanitize_legacy_payload(json.loads(record.payload_json))
                return BhaiAISettings.model_validate(raw)

    def patch(self, partial: dict[str, Any], owner_id: str = "guest") -> BhaiAISettings:
        safe_owner = _settings_key(owner_id)
        with self._lock:
            with self._session_factory() as session:
                record = self._find_record(session, safe_owner)
                if record is None:
                    current = BhaiAISettings().model_dump()
                else:
                    current = _sanitize_legacy_payload(json.loads(record.payload_json))
                merged = _deep_merge(current, partial)
                merged["about"] = AboutMetadata().model_dump()
                validated = BhaiAISettings.model_validate(merged)
                self._save(session, validated, safe_owner)
                return validated

    def reset(self, owner_id: str = "guest") -> BhaiAISettings:
        safe_owner = _settings_key(owner_id)
        with self._lock:
            with self._session_factory() as session:
                defaults = BhaiAISettings()
                self._save(session, defaults, safe_owner)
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
        owner_id: str = "guest",
    ) -> None:
        safe_owner = _settings_key(owner_id)
        with self._lock:
            with self._session_factory() as session:
                session.add(
                    UsageRecord(
                        user_id=safe_owner,
                        provider_id=provider_id,
                        model_id=model_id,
                        prompt_tokens=max(0, prompt_tokens),
                        completion_tokens=max(0, completion_tokens),
                        total_tokens=max(0, total_tokens),
                        status=status,
                    )
                )
                session.commit()

    def get_usage_stats(self, monthly_limit: int, owner_id: str = "guest") -> UsageStatsResponse:
        safe_owner = _settings_key(owner_id)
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
                    )
                    .where(UsageRecord.user_id == safe_owner)
                    .group_by(UsageRecord.provider_id, UsageRecord.model_id)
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

    def reset_usage_stats(self, owner_id: str = "guest") -> None:
        safe_owner = _settings_key(owner_id)
        with self._lock:
            with self._session_factory() as session:
                session.execute(
                    delete(UsageRecord).where(UsageRecord.user_id == safe_owner)
                )
                session.commit()

    def _save(self, session: Session, settings: BhaiAISettings, owner_id: str) -> None:
        safe_owner = _settings_key(owner_id)
        payload_json = settings.model_dump_json()
        existing = self._find_record(session, safe_owner) or session.get(SettingsRecord, safe_owner)
        if existing is None:
            session.add(
                SettingsRecord(
                    key=safe_owner,
                    user_id=safe_owner,
                    payload_json=payload_json,
                )
            )
        else:
            existing.user_id = safe_owner
            existing.payload_json = payload_json
        session.commit()
