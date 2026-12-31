"""SQLAlchemy database engine and ORM models for bhaiAI."""

from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path

from sqlalchemy import Boolean, DateTime, Index, Integer, String, Text, create_engine, text
from sqlalchemy.engine import Engine
from sqlalchemy.orm import DeclarativeBase, Mapped, Session, mapped_column, sessionmaker

from app.config import get_db_path


class Base(DeclarativeBase):
    """Base class for SQLAlchemy ORM tables."""


class SettingsRecord(Base):
    """Persisted JSON settings profile stored in SQLite, scoped per user."""

    __tablename__ = "settings"

    key: Mapped[str] = mapped_column(String(160), primary_key=True)
    user_id: Mapped[str] = mapped_column(String(160), default="guest", nullable=False, index=True)
    payload_json: Mapped[str] = mapped_column(Text, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
        nullable=False,
    )


class UsageRecord(Base):
    """Persisted per-request token usage log stored in SQLite, scoped per user."""

    __tablename__ = "usage_logs"
    __table_args__ = (
        Index("ix_usage_logs_user_created", "user_id", "created_at"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[str] = mapped_column(String(160), default="guest", nullable=False, index=True)
    provider_id: Mapped[str] = mapped_column(String(32), nullable=False)
    model_id: Mapped[str] = mapped_column(String(128), nullable=False)
    prompt_tokens: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    completion_tokens: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    total_tokens: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    status: Mapped[str] = mapped_column(String(32), default="complete", nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        nullable=False,
    )


class ConversationRecord(Base):
    """Persisted non-temporary conversation tree stored in SQLite."""

    __tablename__ = "conversations"
    __table_args__ = (
        Index("ix_conversations_user_updated", "user_id", "updated_at"),
    )

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[str] = mapped_column(String(160), default="guest", nullable=False, index=True)
    title: Mapped[str] = mapped_column(String(200), default="New Chat", nullable=False)
    pinned: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    archived: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    provider_id: Mapped[str] = mapped_column(String(32), default="gemini", nullable=False)
    model_id: Mapped[str] = mapped_column(String(200), default="", nullable=False)
    payload_json: Mapped[str] = mapped_column(Text, nullable=False)
    updated_at: Mapped[str] = mapped_column(String(64), nullable=False)


class MemoryRecord(Base):
    """Persisted personal memory entry stored in SQLite."""

    __tablename__ = "memories"
    __table_args__ = (
        Index("ix_memories_user_updated", "user_id", "updated_at"),
    )

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[str] = mapped_column(String(160), default="guest", nullable=False, index=True)
    content: Mapped[str] = mapped_column(Text, nullable=False)
    category: Mapped[str] = mapped_column(String(32), default="fact", nullable=False)
    pinned: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    created_at: Mapped[str] = mapped_column(String(64), nullable=False)
    updated_at: Mapped[str] = mapped_column(String(64), nullable=False)


class ProjectRecord(Base):
    """Registered authorized local project workspace stored in SQLite."""

    __tablename__ = "projects"
    __table_args__ = (
        Index("ix_projects_user_updated", "user_id", "updated_at"),
    )

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[str] = mapped_column(String(160), default="guest", nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    root_path: Mapped[str] = mapped_column(Text, nullable=False)
    description: Mapped[str] = mapped_column(Text, default="", nullable=False)
    created_at: Mapped[str] = mapped_column(String(64), nullable=False)
    updated_at: Mapped[str] = mapped_column(String(64), nullable=False)


class KrutixUserRecord(Base):
    """Persisted external SSO authenticated user profile stored in SQLite."""

    __tablename__ = "krutix_users"

    id: Mapped[str] = mapped_column(String(128), primary_key=True)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    email: Mapped[str] = mapped_column(String(254), nullable=False, index=True)
    email_verified: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    provider: Mapped[str] = mapped_column(String(32), default="krutix", nullable=False)
    joined_at: Mapped[str] = mapped_column(String(64), default="", nullable=False)
    last_login_at: Mapped[str] = mapped_column(String(64), nullable=False)


class UserSessionRecord(Base):
    """Hashed local Bhai AI session tokens bound strictly to verified users."""

    __tablename__ = "user_sessions"
    __table_args__ = (
        Index("ix_user_sessions_expires", "expires_at"),
    )

    token_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[str] = mapped_column(String(128), nullable=False, index=True)
    expires_at: Mapped[str] = mapped_column(String(64), nullable=False)
    created_at: Mapped[str] = mapped_column(String(64), nullable=False)


def ensure_schema_migrations(engine: Engine) -> None:
    """Safely migrate legacy tables without user_id so pre-isolation rows stay in 'legacy'."""
    owned_tables = ("conversations", "memories", "projects", "settings", "usage_logs")
    with engine.begin() as conn:
        for table in owned_tables:
            cols = {
                row[1]
                for row in conn.execute(text(f"PRAGMA table_info({table})")).fetchall()
            }
            if cols and "user_id" not in cols:
                conn.execute(
                    text(
                        f"ALTER TABLE {table} ADD COLUMN user_id VARCHAR(160) NOT NULL DEFAULT 'legacy'"
                    )
                )
            conn.execute(
                text(f"CREATE INDEX IF NOT EXISTS ix_{table}_user_id ON {table}(user_id)")
            )

        conn.execute(
            text(
                "CREATE INDEX IF NOT EXISTS ix_conversations_user_updated "
                "ON conversations(user_id, updated_at)"
            )
        )
        conn.execute(
            text(
                "CREATE INDEX IF NOT EXISTS ix_memories_user_updated "
                "ON memories(user_id, updated_at)"
            )
        )
        conn.execute(
            text(
                "CREATE INDEX IF NOT EXISTS ix_projects_user_updated "
                "ON projects(user_id, updated_at)"
            )
        )
        conn.execute(
            text(
                "CREATE INDEX IF NOT EXISTS ix_usage_logs_user_created "
                "ON usage_logs(user_id, created_at)"
            )
        )
        conn.execute(
            text(
                "CREATE INDEX IF NOT EXISTS ix_user_sessions_expires "
                "ON user_sessions(expires_at)"
            )
        )


def _ensure_owner_columns(engine: Engine) -> None:
    ensure_schema_migrations(engine)


def create_db_session_factory(db_path: Path | None = None) -> sessionmaker[Session]:
    """Create a SQLAlchemy engine and run idempotent migrations safely."""
    target = db_path or get_db_path()
    target.parent.mkdir(parents=True, exist_ok=True)
    engine = create_engine(
        f"sqlite:///{target.as_posix()}",
        connect_args={"check_same_thread": False},
        future=True,
    )
    Base.metadata.create_all(bind=engine)
    ensure_schema_migrations(engine)
    return sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)
