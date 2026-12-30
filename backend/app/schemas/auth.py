"""Pydantic schemas for exclusive KRUTIX Tech SSO authentication in bhaiAI."""

from __future__ import annotations

from typing import Literal
from pydantic import BaseModel, Field

AuthIntent = Literal["login", "register"]


class KrutixUserItem(BaseModel):
    id: str
    name: str
    email: str
    email_verified: bool = True
    provider: str = "krutix"
    joined_at: str = ""
    last_login_at: str = ""


class KrutixAuthStatusResponse(BaseModel):
    authenticated: bool
    user: KrutixUserItem | None = None
    sso_configured: bool
    krutix_base_url: str
    client_id: str
    authorize_endpoint: str
    register_portal_url: str


class KrutixAuthorizeUrlResponse(BaseModel):
    authorize_url: str
    intent: AuthIntent
    state: str


class KrutixCallbackRequest(BaseModel):
    code: str = Field(min_length=4, max_length=512)
    redirect_uri: str = Field(min_length=10, max_length=500)


class KrutixSecretRequest(BaseModel):
    client_secret: str = Field(min_length=16, max_length=512)


class KrutixSecretResponse(BaseModel):
    ok: bool
    saved: bool
    sso_configured: bool
    message: str
