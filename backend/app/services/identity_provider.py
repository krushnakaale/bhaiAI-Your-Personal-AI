"""Generic external Identity Provider abstraction and Krutix Tech SSO adapter."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Protocol
from urllib.parse import urlencode, urlparse

import httpx

from app.config import (
    get_cors_origins,
    get_krutix_base_url,
    get_krutix_client_id,
)
from app.schemas.auth import AuthIntent
from app.security.credentials import CredentialStore, redact_secrets

CALLBACK_PATH = "/auth/krutix/callback"


class IdentityProviderError(Exception):
    """Structured authentication or upstream SSO error."""

    def __init__(
        self,
        message: str,
        *,
        status_code: int = 400,
        code: str = "AUTH_ERROR",
    ) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.code = code


@dataclass(frozen=True)
class ExternalIdentity:
    """Minimal verified identity returned by an external identity provider."""

    external_id: str
    name: str
    email: str
    email_verified: bool
    provider: str
    joined_at: str = ""


class IdentityProviderAdapter(Protocol):
    """Protocol decoupling Bhai AI sessions and workspace from external auth vendors."""

    provider_slug: str

    def is_configured(self, credentials: CredentialStore) -> bool: ...

    def validate_redirect_uri(self, redirect_uri: str) -> str: ...

    def build_authorize_url(
        self,
        *,
        redirect_uri: str,
        state: str,
        intent: AuthIntent = "login",
    ) -> str: ...

    async def exchange_code(
        self,
        *,
        code: str,
        redirect_uri: str,
        credentials: CredentialStore,
        http_client: httpx.AsyncClient | None = None,
    ) -> ExternalIdentity: ...


def validate_sso_redirect_uri(redirect_uri: str) -> str:
    """Allow only explicit Bhai AI callback path on configured frontend origins."""
    clean = redirect_uri.strip()
    parsed = urlparse(clean)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        raise IdentityProviderError(
            "Invalid callback redirect_uri.",
            status_code=400,
            code="INVALID_REDIRECT_URI",
        )
    if parsed.path != CALLBACK_PATH or parsed.query or parsed.fragment:
        raise IdentityProviderError(
            f"Callback URI must point cleanly to {CALLBACK_PATH}.",
            status_code=400,
            code="INVALID_REDIRECT_URI",
        )

    origin = f"{parsed.scheme}://{parsed.netloc}"
    allowed_origins = set(get_cors_origins())
    if "*" not in allowed_origins and origin not in allowed_origins:
        raise IdentityProviderError(
            f"Callback origin '{origin}' is not allowlisted for SSO.",
            status_code=400,
            code="DISALLOWED_REDIRECT_URI",
        )
    return f"{origin}{CALLBACK_PATH}"


class KrutixIdentityAdapter:
    """Server-to-server Krutix Tech SSO adapter following the verified Option A contract."""

    provider_slug = "krutix"

    def is_configured(self, credentials: CredentialStore) -> bool:
        secret = (credentials.get_secret("krutix") or "").strip()
        return len(secret) >= 16

    def validate_redirect_uri(self, redirect_uri: str) -> str:
        return validate_sso_redirect_uri(redirect_uri)

    def build_authorize_url(
        self,
        *,
        redirect_uri: str,
        state: str,
        intent: AuthIntent = "login",
    ) -> str:
        safe_redirect = self.validate_redirect_uri(redirect_uri)
        clean_state = state.strip()
        if not clean_state or len(clean_state) > 500:
            raise IdentityProviderError(
                "Missing or invalid CSRF state.",
                status_code=400,
                code="INVALID_STATE",
            )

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

    async def exchange_code(
        self,
        *,
        code: str,
        redirect_uri: str,
        credentials: CredentialStore,
        http_client: httpx.AsyncClient | None = None,
    ) -> ExternalIdentity:
        safe_redirect = self.validate_redirect_uri(redirect_uri)
        clean_code = code.strip()
        if len(clean_code) < 10:
            raise IdentityProviderError(
                "Authorization code is missing or invalid.",
                status_code=400,
                code="INVALID_CODE",
            )

        client_secret = (credentials.get_secret("krutix") or "").strip()
        if len(client_secret) < 16:
            raise IdentityProviderError(
                "SSO authentication is not configured on this server.",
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
            raise IdentityProviderError(
                "Timed out verifying SSO authorization code.",
                status_code=504,
                code="UPSTREAM_TIMEOUT",
            ) from exc
        except httpx.ConnectError as exc:
            raise IdentityProviderError(
                "Cannot reach identity provider authentication service.",
                status_code=502,
                code="UPSTREAM_UNREACHABLE",
            ) from exc
        except Exception as exc:
            safe_msg = redact_secrets(str(exc), [client_secret])
            raise IdentityProviderError(
                f"SSO code verification failed: {safe_msg}",
                status_code=502,
                code="UPSTREAM_ERROR",
            ) from exc

        try:
            payload = resp.json()
        except Exception:
            payload = {}

        if resp.status_code != 200 or not isinstance(payload, dict) or not payload.get("ok"):
            raw_err = str(
                payload.get("error")
                or f"Authentication provider rejected code (HTTP {resp.status_code})."
            )
            safe_err = redact_secrets(raw_err, [client_secret])
            err_code = str(payload.get("code") or f"HTTP_{resp.status_code}")
            mapped_status = resp.status_code if 400 <= resp.status_code < 600 else 502
            raise IdentityProviderError(safe_err, status_code=mapped_status, code=err_code)

        user_obj = payload.get("user")
        if not isinstance(user_obj, dict):
            raise IdentityProviderError(
                "Identity provider returned an invalid profile payload.",
                status_code=502,
                code="INVALID_UPSTREAM_USER",
            )

        user_id = str(user_obj.get("id") or "").strip()
        email = str(user_obj.get("email") or "").strip().lower()
        name = str(user_obj.get("name") or "").strip() or (email.split("@", 1)[0] if email else "")
        email_verified = bool(user_obj.get("emailVerified", False))
        if not user_id or not email or "@" not in email or not email_verified:
            raise IdentityProviderError(
                "Identity provider returned an unverified or incomplete user identity.",
                status_code=403 if user_id and email and not email_verified else 502,
                code="INVALID_UPSTREAM_USER",
            )

        return ExternalIdentity(
            external_id=user_id,
            name=name,
            email=email,
            email_verified=email_verified,
            provider=str(user_obj.get("provider") or self.provider_slug)[:32],
            joined_at=str(user_obj.get("joinedAt") or "")[:64],
        )
