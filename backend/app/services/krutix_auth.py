"""Local Bhai AI session store and external SSO coordinator."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
import hashlib
import logging
import threading
import time
import secrets

import httpx
from sqlalchemy import desc, delete, select
from sqlalchemy.orm import Session, sessionmaker

from app.db import KrutixUserRecord, UserSessionRecord
from app.schemas.auth import (
    AuthIntent,
    KrutixAuthStatusResponse,
    KrutixSessionEntry,
    KrutixUserItem,
)
from app.security.credentials import CredentialStore
from app.services.identity_provider import (
    CALLBACK_PATH,
    ExternalIdentity,
    IdentityProviderAdapter,
    IdentityProviderError,
    KrutixIdentityAdapter,
    validate_sso_redirect_uri,
)

SESSION_COOKIE_NAME = "bhaiai_krutix_session"
_SESSION_TTL_DAYS = 14
_CALLBACK_PATH = CALLBACK_PATH

KrutixAuthError = IdentityProviderError
security_logger = logging.getLogger("bhaiai.security")


def _now_utc() -> datetime:
    return datetime.now(timezone.utc)


def _hash_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def _to_user_item(row: KrutixUserRecord) -> KrutixUserItem:
    return KrutixUserItem(
        id=row.id,
        name=row.name,
        email=row.email,
        email_verified=row.email_verified,
        provider=row.provider,
        joined_at=row.joined_at,
        last_login_at=row.last_login_at,
    )


def validate_redirect_uri(redirect_uri: str) -> str:
    """Validate callback URI through the identity provider rules."""
    return validate_sso_redirect_uri(redirect_uri)


def build_authorize_url(
    *,
    redirect_uri: str,
    state: str,
    intent: AuthIntent = "login",
    adapter: IdentityProviderAdapter | None = None,
) -> str:
    """Construct the external SSO authorize redirect URL via the active IdP adapter."""
    active_adapter = adapter or KrutixIdentityAdapter()
    return active_adapter.build_authorize_url(
        redirect_uri=redirect_uri,
        state=state,
        intent=intent,
    )


class SlidingWindowRateLimiter:
    """Thread-safe in-memory rate limiter for auth and operator endpoints."""

    def __init__(self, max_requests: int = 25, window_sec: float = 60.0) -> None:
        self._max_requests = max_requests
        self._window_sec = window_sec
        self._buckets: dict[str, list[float]] = {}
        self._lock = threading.Lock()

    def check_and_consume(self, key: str) -> None:
        now = time.monotonic()
        cutoff = now - self._window_sec
        with self._lock:
            if len(self._buckets) > 1024:
                stale = [
                    k
                    for k, times in self._buckets.items()
                    if not any(ts > cutoff for ts in times)
                ]
                for k in stale:
                    self._buckets.pop(k, None)
            entries = [ts for ts in self._buckets.get(key, []) if ts > cutoff]
            if len(entries) >= self._max_requests:
                self._buckets[key] = entries
                raise IdentityProviderError(
                    "Too many requests. Please wait a minute and retry.",
                    status_code=429,
                    code="RATE_LIMITED",
                )
            entries.append(now)
            self._buckets[key] = entries


class IdentitySessionRepository:
    """Manages local Bhai AI user mappings and hashed HTTP sessions independently of the IdP."""

    def __init__(
        self,
        session_factory: sessionmaker[Session],
        adapter: IdentityProviderAdapter | None = None,
    ) -> None:
        self._session_factory = session_factory
        self._adapter: IdentityProviderAdapter = adapter or KrutixIdentityAdapter()
        self._lock = threading.RLock()

    @property
    def adapter(self) -> IdentityProviderAdapter:
        return self._adapter

    def build_status(
        self,
        *,
        user: KrutixUserItem | None,
        credentials: CredentialStore,
    ) -> KrutixAuthStatusResponse:
        return KrutixAuthStatusResponse(
            authenticated=user is not None,
            user=user,
            sso_configured=self._adapter.is_configured(credentials),
        )

    def get_user_for_session(self, raw_token: str | None) -> KrutixUserItem | None:
        if not raw_token or not raw_token.strip():
            return None
        token_hash = _hash_token(raw_token.strip())
        now_iso = _now_utc().isoformat()
        with self._lock:
            with self._session_factory() as session:
                sess_row = session.get(UserSessionRecord, token_hash)
                if sess_row is None:
                    return None
                if sess_row.expires_at <= now_iso:
                    session.delete(sess_row)
                    session.commit()
                    return None
                user_row = session.get(KrutixUserRecord, sess_row.user_id)
                if user_row is None:
                    session.delete(sess_row)
                    session.commit()
                    return None
                return _to_user_item(user_row)

    def revoke_session(self, raw_token: str | None) -> bool:
        if not raw_token or not raw_token.strip():
            return False
        token_hash = _hash_token(raw_token.strip())
        with self._lock:
            with self._session_factory() as session:
                sess_row = session.get(UserSessionRecord, token_hash)
                if sess_row is None:
                    return False
                user_id = sess_row.user_id
                session.delete(sess_row)
                session.commit()
                security_logger.info("session_revoked user_id=%s", user_id)
                return True

    def purge_expired_sessions(self) -> int:
        now_iso = _now_utc().isoformat()
        with self._lock:
            with self._session_factory() as session:
                result = session.execute(
                    delete(UserSessionRecord).where(UserSessionRecord.expires_at <= now_iso)
                )
                session.commit()
                return int(result.rowcount or 0)

    def list_active_sessions(
        self,
        user_id: str,
        current_raw_token: str | None = None,
    ) -> list[KrutixSessionEntry]:
        now_iso = _now_utc().isoformat()
        current_hash = (
            _hash_token(current_raw_token.strip())
            if current_raw_token and current_raw_token.strip()
            else ""
        )
        with self._lock:
            with self._session_factory() as session:
                session.execute(
                    delete(UserSessionRecord).where(
                        UserSessionRecord.user_id == user_id,
                        UserSessionRecord.expires_at <= now_iso,
                    )
                )
                session.commit()
                rows = session.scalars(
                    select(UserSessionRecord)
                    .where(
                        UserSessionRecord.user_id == user_id,
                        UserSessionRecord.expires_at > now_iso,
                    )
                    .order_by(desc(UserSessionRecord.created_at))
                ).all()
                return [
                    KrutixSessionEntry(
                        session_id=row.token_hash[:8],
                        created_at=row.created_at,
                        expires_at=row.expires_at,
                        current=bool(current_hash and row.token_hash == current_hash),
                    )
                    for row in rows
                ]

    def revoke_user_sessions(
        self,
        user_id: str,
        *,
        exclude_raw_token: str | None = None,
    ) -> int:
        keep_hash = (
            _hash_token(exclude_raw_token.strip())
            if exclude_raw_token and exclude_raw_token.strip()
            else ""
        )
        with self._lock:
            with self._session_factory() as session:
                stmt = delete(UserSessionRecord).where(UserSessionRecord.user_id == user_id)
                if keep_hash:
                    stmt = stmt.where(UserSessionRecord.token_hash != keep_hash)
                result = session.execute(stmt)
                session.commit()
                revoked_count = int(result.rowcount or 0)
                if revoked_count > 0:
                    security_logger.info(
                        "sessions_revoked user_id=%s count=%s keep_current=%s",
                        user_id,
                        revoked_count,
                        bool(keep_hash),
                    )
                return revoked_count

    def _upsert_user_and_session(self, identity: ExternalIdentity) -> tuple[str, KrutixUserItem]:
        now = _now_utc()
        now_iso = now.isoformat()
        expires_iso = (now + timedelta(days=_SESSION_TTL_DAYS)).isoformat()
        raw_session = secrets.token_urlsafe(32)
        token_hash = _hash_token(raw_session)

        with self._lock:
            with self._session_factory() as session:
                existing = session.get(KrutixUserRecord, identity.external_id)
                if existing is None:
                    existing = KrutixUserRecord(
                        id=identity.external_id[:128],
                        name=identity.name[:160],
                        email=identity.email[:254],
                        email_verified=bool(identity.email_verified),
                        provider=identity.provider[:32],
                        joined_at=identity.joined_at[:64],
                        last_login_at=now_iso,
                    )
                    session.add(existing)
                else:
                    existing.name = identity.name[:160]
                    existing.email = identity.email[:254]
                    existing.email_verified = bool(identity.email_verified)
                    existing.provider = (identity.provider or existing.provider)[:32]
                    if identity.joined_at:
                        existing.joined_at = identity.joined_at[:64]
                    existing.last_login_at = now_iso

                session.add(
                    UserSessionRecord(
                        token_hash=token_hash,
                        user_id=existing.id,
                        expires_at=expires_iso,
                        created_at=now_iso,
                    )
                )
                session.commit()
                security_logger.info(
                    "sso_session_created user_id=%s provider=%s",
                    existing.id,
                    existing.provider,
                )
                return raw_session, _to_user_item(existing)

    async def exchange_code(
        self,
        *,
        code: str,
        redirect_uri: str,
        credentials: CredentialStore,
        http_client: httpx.AsyncClient | None = None,
    ) -> tuple[str, KrutixUserItem]:
        identity = await self._adapter.exchange_code(
            code=code,
            redirect_uri=redirect_uri,
            credentials=credentials,
            http_client=http_client,
        )
        return self._upsert_user_and_session(identity)


KrutixAuthRepository = IdentitySessionRepository
