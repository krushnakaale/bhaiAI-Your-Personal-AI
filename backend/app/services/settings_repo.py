"""Persistence service for bhaiAI settings stored in SQLite."""

from __future__ import annotations

import json
from typing import Any

from sqlalchemy.orm import Session, sessionmaker

from app.db import SettingsRecord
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


class SettingsRepository:
    """Loads, updates, and resets persisted settings in SQLite."""

    def __init__(self, session_factory: sessionmaker[Session]) -> None:
        self._session_factory = session_factory

    def get(self) -> BhaiAISettings:
        with self._session_factory() as session:
            record = session.get(SettingsRecord, DEFAULT_PROFILE_KEY)
            if record is None:
                defaults = BhaiAISettings()
                self._save(session, defaults)
                return defaults
            raw = json.loads(record.payload_json)
            raw["about"] = AboutMetadata().model_dump()
            return BhaiAISettings.model_validate(raw)

    def patch(self, partial: dict[str, Any]) -> BhaiAISettings:
        with self._session_factory() as session:
            current = self.get().model_dump()
            merged = _deep_merge(current, partial)
            merged["about"] = AboutMetadata().model_dump()
            validated = BhaiAISettings.model_validate(merged)
            self._save(session, validated)
            return validated

    def reset(self) -> BhaiAISettings:
        with self._session_factory() as session:
            defaults = BhaiAISettings()
            self._save(session, defaults)
            return defaults

    def _save(self, session: Session, settings: BhaiAISettings) -> None:
        payload_json = settings.model_dump_json()
        existing = session.get(SettingsRecord, DEFAULT_PROFILE_KEY)
        if existing is None:
            session.add(SettingsRecord(key=DEFAULT_PROFILE_KEY, payload_json=payload_json))
        else:
            existing.payload_json = payload_json
        session.commit()
