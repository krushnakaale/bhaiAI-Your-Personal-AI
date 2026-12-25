"""SQLite persistence repository for full conversation trees."""

from __future__ import annotations

import json
import threading
from typing import Any

from sqlalchemy import desc, select
from sqlalchemy.orm import Session, sessionmaker

from app.db import ConversationRecord
from app.schemas.chat import ConversationPayload


class ConversationsRepository:
    """Thread-safe SQLite repository for non-temporary conversations."""

    def __init__(self, session_factory: sessionmaker[Session]) -> None:
        self._session_factory = session_factory
        self._lock = threading.RLock()

    def _to_payload(self, row: ConversationRecord) -> ConversationPayload | None:
        try:
            raw: dict[str, Any] = json.loads(row.payload_json)
            raw["temporary"] = False
            return ConversationPayload.model_validate(raw)
        except Exception:
            return None

    def _write_row(self, session: Session, conv: ConversationPayload) -> None:
        clean = conv.model_copy(update={"temporary": False})
        payload_json = clean.model_dump_json()
        existing = session.get(ConversationRecord, clean.id)
        if existing is None:
            session.add(
                ConversationRecord(
                    id=clean.id,
                    title=clean.title or "New Chat",
                    pinned=bool(clean.pinned),
                    archived=bool(clean.archived),
                    provider_id=clean.providerId,
                    model_id=clean.modelId or "",
                    payload_json=payload_json,
                    updated_at=clean.updatedAt,
                )
            )
        else:
            existing.title = clean.title or "New Chat"
            existing.pinned = bool(clean.pinned)
            existing.archived = bool(clean.archived)
            existing.provider_id = clean.providerId
            existing.model_id = clean.modelId or ""
            existing.payload_json = payload_json
            existing.updated_at = clean.updatedAt

    def _query_all(self, session: Session) -> list[ConversationPayload]:
        rows = session.scalars(
            select(ConversationRecord).order_by(
                desc(ConversationRecord.pinned),
                desc(ConversationRecord.updated_at),
            )
        ).all()
        items: list[ConversationPayload] = []
        for row in rows:
            parsed = self._to_payload(row)
            if parsed is not None:
                items.append(parsed)
        return items

    def list_all(self) -> list[ConversationPayload]:
        with self._lock:
            with self._session_factory() as session:
                return self._query_all(session)

    def upsert(self, conv: ConversationPayload) -> ConversationPayload:
        if conv.temporary:
            raise ValueError("Temporary conversations cannot be persisted.")
        with self._lock:
            with self._session_factory() as session:
                self._write_row(session, conv)
                session.commit()
                return conv.model_copy(update={"temporary": False})

    def sync_batch(self, items: list[ConversationPayload]) -> list[ConversationPayload]:
        with self._lock:
            with self._session_factory() as session:
                changed = False
                for conv in items:
                    if conv.temporary:
                        continue
                    existing = session.get(ConversationRecord, conv.id)
                    if existing is None or conv.updatedAt >= existing.updated_at:
                        self._write_row(session, conv)
                        changed = True
                if changed:
                    session.commit()
                return self._query_all(session)

    def delete(self, conversation_id: str) -> bool:
        with self._lock:
            with self._session_factory() as session:
                existing = session.get(ConversationRecord, conversation_id)
                if existing is None:
                    return False
                session.delete(existing)
                session.commit()
                return True

    def clear_all(self) -> int:
        with self._lock:
            with self._session_factory() as session:
                deleted = session.query(ConversationRecord).delete()
                session.commit()
                return int(deleted or 0)
