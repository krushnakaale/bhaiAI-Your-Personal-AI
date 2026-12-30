"""SQLite persistence and keyword-ranked retrieval for personal user memories."""

from __future__ import annotations

from datetime import datetime, timezone
import re
import threading
import uuid

from sqlalchemy import desc, select
from sqlalchemy.orm import Session, sessionmaker

from app.db import MemoryRecord
from app.schemas.chat import MemoryCategory, MemoryCreateRequest, MemoryItem, MemoryUpdateRequest

_SENSITIVE_PATTERNS = (
    re.compile(r"AIza[0-9A-Za-z_-]{20,}"),
    re.compile(r"gsk_[0-9A-Za-z_-]{20,}"),
    re.compile(r"sk-or-v1-[0-9A-Za-z]{20,}"),
    re.compile(r"pk_[0-9A-Za-z_-]{16,}"),
    re.compile(r"\bsk-[0-9A-Za-z_-]{20,}"),
    re.compile(r"\bghp_[0-9A-Za-z]{20,}"),
    re.compile(r"\bgithub_pat_[0-9A-Za-z_]{20,}"),
    re.compile(r"(?i)\b(?:password|passwd|api[_-]?key|secret[_-]?key|access[_-]?token|private[_-]?key)\s*[:=]\s*\S+"),
)

_TOKEN_RE = re.compile(r"[a-z0-9]{2,}")
_STOP_WORDS = frozenset(
    {
        "the",
        "and",
        "for",
        "with",
        "that",
        "this",
        "from",
        "your",
        "you",
        "are",
        "was",
        "were",
        "what",
        "when",
        "where",
        "which",
        "how",
        "can",
        "could",
        "would",
        "should",
        "use",
        "using",
        "into",
        "about",
        "have",
        "has",
    }
)


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _validate_safe_memory(text: str) -> str:
    cleaned = re.sub(r"\s+", " ", text).strip()
    if len(cleaned) < 2:
        raise ValueError("Memory content cannot be empty.")
    for pattern in _SENSITIVE_PATTERNS:
        if pattern.search(cleaned):
            raise ValueError(
                "Refusing to save passwords, API keys, or sensitive tokens into Personal Memory."
            )
    return cleaned


def _keywords(text: str) -> set[str]:
    return {tok for tok in _TOKEN_RE.findall(text.lower()) if tok not in _STOP_WORDS}


def _to_item(row: MemoryRecord) -> MemoryItem:
    cat: MemoryCategory = (
        row.category
        if row.category in ("preference", "project", "workflow", "fact")
        else "fact"
    )
    return MemoryItem(
        id=row.id,
        content=row.content,
        category=cat,
        pinned=bool(row.pinned),
        createdAt=row.created_at,
        updatedAt=row.updated_at,
    )


class MemoryRepository:
    """Thread-safe SQLite repository for personal memories with relevance retrieval."""

    def __init__(self, session_factory: sessionmaker[Session]) -> None:
        self._session_factory = session_factory
        self._lock = threading.RLock()

    def list_all(self, query: str = "", owner_id: str = "guest") -> list[MemoryItem]:
        q = query.strip().lower()
        with self._lock:
            with self._session_factory() as session:
                rows = session.scalars(
                    select(MemoryRecord)
                    .where(MemoryRecord.user_id == owner_id)
                    .order_by(
                        desc(MemoryRecord.pinned),
                        desc(MemoryRecord.updated_at),
                    )
                ).all()
                items = [_to_item(r) for r in rows]
                if not q:
                    return items
                return [
                    item
                    for item in items
                    if q in item.content.lower() or q in item.category.lower()
                ]

    def create(self, payload: MemoryCreateRequest, owner_id: str = "guest") -> MemoryItem:
        clean = _validate_safe_memory(payload.content)
        now = _now_iso()
        normalized = clean.lower()

        with self._lock:
            with self._session_factory() as session:
                existing_rows = session.scalars(
                    select(MemoryRecord).where(MemoryRecord.user_id == owner_id)
                ).all()
                for row in existing_rows:
                    if row.content.strip().lower() == normalized:
                        row.category = payload.category
                        row.pinned = bool(payload.pinned or row.pinned)
                        row.updated_at = now
                        session.commit()
                        return _to_item(row)

                record = MemoryRecord(
                    id=f"mem_{uuid.uuid4().hex[:10]}",
                    user_id=owner_id,
                    content=clean,
                    category=payload.category,
                    pinned=bool(payload.pinned),
                    created_at=now,
                    updated_at=now,
                )
                session.add(record)
                session.commit()
                return _to_item(record)

    def update(
        self,
        memory_id: str,
        payload: MemoryUpdateRequest,
        owner_id: str = "guest",
    ) -> MemoryItem | None:
        with self._lock:
            with self._session_factory() as session:
                row = session.get(MemoryRecord, memory_id)
                if row is None or row.user_id != owner_id:
                    return None
                if payload.content is not None:
                    row.content = _validate_safe_memory(payload.content)
                if payload.category is not None:
                    row.category = payload.category
                if payload.pinned is not None:
                    row.pinned = bool(payload.pinned)
                row.updated_at = _now_iso()
                session.commit()
                return _to_item(row)

    def delete(self, memory_id: str, owner_id: str = "guest") -> bool:
        with self._lock:
            with self._session_factory() as session:
                row = session.get(MemoryRecord, memory_id)
                if row is None or row.user_id != owner_id:
                    return False
                session.delete(row)
                session.commit()
                return True

    def clear_all(self, owner_id: str = "guest") -> int:
        with self._lock:
            with self._session_factory() as session:
                deleted = (
                    session.query(MemoryRecord)
                    .filter(MemoryRecord.user_id == owner_id)
                    .delete()
                )
                session.commit()
                return int(deleted or 0)

    def retrieve_for_query(
        self,
        query: str,
        limit: int = 8,
        owner_id: str = "guest",
    ) -> list[MemoryItem]:
        """Return pinned memories plus top keyword-matched/recent memories up to limit."""
        if limit <= 0:
            return []
        all_items = self.list_all(owner_id=owner_id)
        if not all_items:
            return []

        query_terms = _keywords(query)

        def _score(item: MemoryItem) -> tuple[int, int, str]:
            pin_score = 1 if item.pinned else 0
            overlap = len(query_terms & _keywords(item.content)) if query_terms else 0
            return (pin_score, overlap, item.updatedAt)

        ranked = sorted(all_items, key=_score, reverse=True)
        return ranked[:limit]
