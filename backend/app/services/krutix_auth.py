"""KRUTIX Tech exclusive SSO authentication service and SQLite session store."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
import hashlib
import secrets
import threading
import time
from urllib.parse import urlencode, urlparse

import httpx
from sqlalchemy.orm import Session, sessionmaker

from app.config import (
    get_cors_origins,
    get_krutix_base_url,
    get_krutix_client_id,
)
from app.db import KrutixUserRecord, UserSessionRecord
from app.schemas.auth import AuthIntent, KrutixAuthStatusResponse, KrutixUserItem
from app.security.credentials import CredentialStore, redact_secrets

SESSION_COOKIE_NAME = "bhaiai_krutix_session"
_SESSION_TTL_DAYS = 14
_CALLBACK_PATH = "/auth/krutix/callback"


class KrutixAuthError(Exception):
    def __init__(self, message: str, *, status_code: int = 400, code: str = "AUTH_ERROR") -> None:
        super().__init__(message)
        self.status_code = status_code
        self.code = code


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
    """Allow only explicit local dev callbacks or configured CORS frontend origins."""
    clean = redirect_uri.strip()
    parsed = urlparse(clean)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        raise KrutixAuthError("Invalid callback redirect_uri.", status_code=400, code="INVALID_REDIRECT_URI")
    if parsed.path != _CALLBACK_PATH or parsed.query or parsed.fragment:
        raise KrutixAuthError(
            f"Callback URI must point cleanly to {_CALLBACK_PATH}.",
            status_code=400,
            code="INVALID_REDIRECT_URI",
        )

    origin = f"{parsed.scheme}://{parsed.netloc}"
    allowed_origins = set(get_cors_origins())
    if "*" not in allowed_origins and origin not in allowed_origins:
        raise KrutixAuthError(
            f"Callback origin '{origin}' is not allowlisted for KRUTIX SSO.",
            status_code=400,
            code="DISALLOWED_REDIRECT_URI",
        )
    return f"{origin}{_CALLBACK_PATH}"


def build_authorize_url(
    *,
    redirect_uri: str,
    state: str,
    intent: AuthIntent = "login",
) -> str:
    """Construct the sanctioned KRUTIX Tech GET /sso/authorize URL."""
    safe_redirect = validate_redirect_uri(redirect_uri)
    clean_state = state.strip()
    if not clean_state or len(clean_state) > 500:
        raise KrutixAuthError("Missing or invalid CSRF state.", status_code=400, code="INVALID_STATE")

    base_url = get_krutix_base_url()
    client_id = get_krutix_client_id()
    query = urlencode(
        {
            "client_id": client_id,
            "redirect_uri": safe_redirect,
            "state": clean_state,
            "intent": intent,
        }
    )
    return f"{base_url}/sso/authorize?{query}"


class SlidingWindowRateLimiter:
    """Thread-safe in-memory rate limiter for auth and secret configuration endpoints."""

    def __init__(self, max_requests: int = 25, window_sec: float = 60.0) -> None:
        self._max_requests = max_requests
        self._window_sec = window_sec
        self._buckets: dict[str, list[float]] = {}
        self._lock = threading.Lock()

    def check_and_consume(self, key: str) -> None:
        now = time.monotonic()
        cutoff = now - self._window_sec
        with self._lock:
            entries = [ts for ts in self._buckets.get(key, []) if ts > cutoff]
            if len(entries) >= self._max_requests:
                self._buckets[key] = entries
                raise KrutixAuthError(
                    "Too many authentication attempts. Please wait a minute and retry.",
                    status_code=429,
                    code="RATE_LIMITED",
                )
            entries.append(now)
            self._buckets[key] = entries


class KrutixAuthRepository:
    """Exchanges KRUTIX one-time SSO codes and persists verified user sessions in SQLite."""

    def __init__(self, session_factory: sessionmaker[Session]) -> None:
        self._session_factory = session_factory
        self._lock = threading.RLock()

    def build_status(
        self,
        *,
        user: KrutixUserItem | None,
        credentials: CredentialStore,
    ) -> KrutixAuthStatusResponse:
        base_url = get_krutix_base_url()
        secret = credentials.get_secret("krutix") or ""
        return KrutixAuthStatusResponse(
            authenticated=user is not None,
            user=user,
            sso_configured=len(secret.strip()) >= 16,
            krutix_base_url=base_url,
            client_id=get_krutix_client_id(),
            authorize_endpoint=f"{base_url}/sso/authorize",
            register_portal_url=f"{base_url}/register",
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
                session.delete(sess_row)
                session.commit()
                return True

    def _upsert_user_and_session(self, user_data: dict[str, object]) -> tuple[str, KrutixUserItem]:
        user_id = str(user_data.get("id") or "").strip()
        email = str(user_data.get("email") or "").strip().lower()
        name = str(user_data.get("name") or "").strip() or email.split("@", 1)[0]
        if not user_id or not email:
            raise KrutixAuthError(
                "KRUTIX returned an incomplete user identity.",
                status_code=502,
                code="INVALID_UPSTREAM_USER",
            )

        now = _now_utc()
        now_iso = now.isoformat()
        expires_iso = (now + timedelta(days=_SESSION_TTL_DAYS)).isoformat()
        raw_session = secrets.token_urlsafe(32)
        token_hash = _hash_token(raw_session)

        with self._lock:
            with self._session_factory() as session:
                existing = session.get(KrutixUserRecord, user_id)
                if existing is None:
                    existing = KrutixUserRecord(
                        id=user_id,
                        name=name[:160],
                        email=email[:254],
                        email_verified=bool(user_data.get("emailVerified", True)),
                        provider=str(user_data.get("provider") or "krutix")[:32],
                        joined_at=str(user_data.get("joinedAt") or "")[:64],
                        last_login_at=now_iso,
                    )
                    session.add(existing)
                else:
                    existing.name = name[:160]
                    existing.email = email[:254]
                    existing.email_verified = bool(user_data.get("emailVerified", True))
                    existing.provider = str(user_data.get("provider") or existing.provider or "krutix")[:32]
                    if user_data.get("joinedAt"):
                        existing.joined_at = str(user_data["joinedAt"])[:64]
                    existing.last_login_at = now_iso

                session.add(
                    UserSessionRecord(
                        token_hash=token_hash,
                        user_id=user_id,
                        expires_at=expires_iso,
                        created_at=now_iso,
                    )
                )
                session.commit()
                return raw_session, _to_user_item(existing)

    async def exchange_code(
        self,
        *,
        code: str,
        redirect_uri: str,
        credentials: CredentialStore,
        http_client: httpx.AsyncClient | None = None,
    ) -> tuple[str, KrutixUserItem]:
        safe_redirect = validate_redirect_uri(redirect_uri)
        clean_code = code.strip()
        if not clean_code:
            raise KrutixAuthError("Authorization code is missing.", status_code=400, code="INVALID_CODE")

        client_secret = (credentials.get_secret("krutix") or "").strip()
        if len(client_secret) < 16:
            raise KrutixAuthError(
                "KRUTIX_CLIENT_SECRET is not configured in bhaiAI. Set it in backend/.env or the KRUTIX Sign In dialog.",
                status_code=503,
                code="SSO_UNCONFIGURED",
            )

        base_url = get_krutix_base_url()
        client_id = get_krutix_client_id()
        exchange_url = f"{base_url}/api/v1/sso/exchange"

        try:
            if http_client is not None:
                resp = await http_client.post(
                    exchange_url,
                    headers={
                        "Content-Type": "application/json",
                        "X-Krutix-Client-Secret": client_secret,
                    },
                    json={
                        "client_id": client_id,
                        "code": clean_code,
                        "redirect_uri": safe_redirect,
                    },
                    timeout=12.0,
                )
            else:
                async with httpx.AsyncClient(timeout=12.0) as client:
                    resp = await client.post(
                        exchange_url,
                        headers={
                            "Content-Type": "application/json",
                            "X-Krutix-Client-Secret": client_secret,
                        },
                        json={
                            "client_id": client_id,
                            "code": clean_code,
                            "redirect_uri": safe_redirect,
                        },
                    )
        except httpx.TimeoutException as exc:
            raise KrutixAuthError(
                "Timed out verifying KRUTIX SSO code.",
                status_code=504,
                code="UPSTREAM_TIMEOUT",
            ) from exc
        except httpx.ConnectError as exc:
            raise KrutixAuthError(
                f"Cannot reach KRUTIX Tech auth server ({base_url}).",
                status_code=502,
                code="UPSTREAM_UNREACHABLE",
            ) from exc
        except Exception as exc:
            safe_msg = redact_secrets(str(exc), [client_secret])
            raise KrutixAuthError(
                f"KRUTIX SSO verification failed: {safe_msg}",
                status_code=502,
                code="UPSTREAM_ERROR",
            ) from exc

        try:
            payload = resp.json()
        except Exception:
            payload = {}

        if resp.status_code != 200 or not isinstance(payload, dict) or not payload.get("ok"):
            raw_err = str(payload.get("error") or f"KRUTIX authentication failed (HTTP {resp.status_code}).")
            safe_err = redact_secrets(raw_err, [client_secret])
            err_code = str(payload.get("code") or f"HTTP_{resp.status_code}")
            mapped_status = resp.status_code if 400 <= resp.status_code < 600 else 502
            raise KrutixAuthError(safe_err, status_code=mapped_status, code=err_code)

        user_obj = payload.get("user")
        if not isinstance(user_obj, dict):
            raise KrutixAuthError(
                "KRUTIX exchange response did not include user profile.",
                status_code=502,
                code="INVALID_UPSTREAM_USER",
            )

        return self._upsert_user_and_session(user_obj)
