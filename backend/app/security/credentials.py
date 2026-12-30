"""Secure OS-backed credential storage (Windows DPAPI + Linux encrypted vault) and log redaction."""

from __future__ import annotations

import base64
import ctypes
from ctypes import wintypes
import hashlib
import hmac
import json
import os
import re
import secrets
import sys
from pathlib import Path


class _DataBlob(ctypes.Structure):
    _fields_ = [
        ("cbData", wintypes.DWORD),
        ("pbData", ctypes.POINTER(ctypes.c_char)),
    ]


def _dpapi_protect(plaintext: bytes) -> bytes:
    if sys.platform != "win32":
        raise RuntimeError("DPAPI is only available on Windows")
    crypt32 = ctypes.windll.crypt32
    kernel32 = ctypes.windll.kernel32
    blob_in = _DataBlob(len(plaintext), ctypes.create_string_buffer(plaintext, len(plaintext)))
    blob_out = _DataBlob()
    if not crypt32.CryptProtectData(
        ctypes.byref(blob_in),
        "bhaiAI Credential",
        None,
        None,
        None,
        0,
        ctypes.byref(blob_out),
    ):
        raise ctypes.WinError()
    try:
        return ctypes.string_at(blob_out.pbData, blob_out.cbData)
    finally:
        kernel32.LocalFree(blob_out.pbData)


def _dpapi_unprotect(ciphertext: bytes) -> bytes:
    if sys.platform != "win32":
        raise RuntimeError("DPAPI is only available on Windows")
    crypt32 = ctypes.windll.crypt32
    kernel32 = ctypes.windll.kernel32
    blob_in = _DataBlob(len(ciphertext), ctypes.create_string_buffer(ciphertext, len(ciphertext)))
    blob_out = _DataBlob()
    if not crypt32.CryptUnprotectData(
        ctypes.byref(blob_in),
        None,
        None,
        None,
        None,
        0,
        ctypes.byref(blob_out),
    ):
        raise ctypes.WinError()
    try:
        return ctypes.string_at(blob_out.pbData, blob_out.cbData)
    finally:
        kernel32.LocalFree(blob_out.pbData)


def _xor_keystream(master_key: bytes, salt: bytes, length: int) -> bytes:
    out = bytearray()
    counter = 0
    while len(out) < length:
        block = hmac.new(
            master_key,
            salt + counter.to_bytes(4, "big"),
            hashlib.sha256,
        ).digest()
        out.extend(block)
        counter += 1
    return bytes(out[:length])


def _vault_protect(plaintext: bytes, vault_key: bytes) -> bytes:
    """Encrypt secret bytes using PBKDF2-derived stream cipher + HMAC-SHA256 tag."""
    salt = secrets.token_bytes(16)
    derived = hashlib.pbkdf2_hmac("sha256", vault_key, salt, 60_000, dklen=64)
    enc_key, mac_key = derived[:32], derived[32:]
    stream = _xor_keystream(enc_key, salt, len(plaintext))
    ciphertext = bytes(a ^ b for a, b in zip(plaintext, stream))
    tag = hmac.new(mac_key, salt + ciphertext, hashlib.sha256).digest()
    return salt + ciphertext + tag


def _vault_unprotect(payload: bytes, vault_key: bytes) -> bytes:
    if len(payload) < 48:
        raise ValueError("Corrupted local credential entry")
    salt = payload[:16]
    ciphertext = payload[16:-32]
    tag = payload[-32:]
    derived = hashlib.pbkdf2_hmac("sha256", vault_key, salt, 60_000, dklen=64)
    enc_key, mac_key = derived[:32], derived[32:]
    expected_tag = hmac.new(mac_key, salt + ciphertext, hashlib.sha256).digest()
    if not hmac.compare_digest(tag, expected_tag):
        raise ValueError("Invalid local credential MAC")
    stream = _xor_keystream(enc_key, salt, len(ciphertext))
    return bytes(a ^ b for a, b in zip(ciphertext, stream))


_COMMON_KEY_PATTERNS = (
    re.compile(r"AIza[0-9A-Za-z_-]{20,}"),
    re.compile(r"gsk_[0-9A-Za-z_-]{20,}"),
    re.compile(r"sk-or-v1-[0-9A-Za-z]{20,}"),
    re.compile(r"pk_[0-9A-Za-z_-]{16,}"),
)


def redact_secrets(text: str, secrets_list: list[str] | None = None) -> str:
    """Scrub known API keys and common key prefixes from diagnostic messages."""
    cleaned = text
    for secret in secrets_list or []:
        if secret and len(secret) >= 6:
            cleaned = cleaned.replace(secret, "[REDACTED]")
    for pattern in _COMMON_KEY_PATTERNS:
        cleaned = pattern.sub("[REDACTED]", cleaned)
    return cleaned


_ENV_SECRET_MAP: dict[str, tuple[str, ...]] = {
    "gemini": ("GEMINI_API_KEY", "GOOGLE_API_KEY"),
    "groq": ("GROQ_API_KEY",),
    "openrouter": ("OPENROUTER_API_KEY",),
    "pollinations": ("POLLINATIONS_API_KEY",),
    "krutix": ("KRUTIX_CLIENT_SECRET", "KRUTIX_SSO_CLIENT_SECRET"),
}


class CredentialStore:
    """Stores provider credentials via Windows DPAPI or an encrypted Linux local vault."""

    def __init__(self, data_dir: Path) -> None:
        self._data_dir = data_dir
        self._use_dpapi = sys.platform == "win32"
        self._path = data_dir / (
            "credentials.dpapi.json" if self._use_dpapi else "credentials.local.json"
        )
        self._vault_key_path = data_dir / ".vault.key"

    def _get_or_create_vault_key(self) -> bytes:
        env_secret = os.environ.get("BHAIAI_VAULT_SECRET", "").strip()
        if env_secret:
            return hashlib.sha256(env_secret.encode("utf-8")).digest()
        if self._vault_key_path.exists():
            raw = self._vault_key_path.read_text(encoding="utf-8").strip()
            if raw:
                return base64.b64decode(raw.encode("ascii"))
        self._data_dir.mkdir(parents=True, exist_ok=True)
        generated = secrets.token_bytes(32)
        self._vault_key_path.write_text(
            base64.b64encode(generated).decode("ascii"),
            encoding="utf-8",
        )
        try:
            os.chmod(self._vault_key_path, 0o600)
        except OSError:
            pass
        return generated

    def _protect(self, plaintext: bytes) -> bytes:
        if self._use_dpapi:
            return _dpapi_protect(plaintext)
        return _vault_protect(plaintext, self._get_or_create_vault_key())

    def _unprotect(self, payload: bytes) -> bytes:
        if self._use_dpapi:
            return _dpapi_unprotect(payload)
        return _vault_unprotect(payload, self._get_or_create_vault_key())

    def _read_map(self) -> dict[str, str]:
        if not self._path.exists():
            return {}
        try:
            raw = json.loads(self._path.read_text(encoding="utf-8"))
        except Exception:
            return {}
        if not isinstance(raw, dict):
            return {}
        return {str(k): str(v) for k, v in raw.items()}

    def _write_map(self, data: dict[str, str]) -> None:
        self._path.parent.mkdir(parents=True, exist_ok=True)
        self._path.write_text(json.dumps(data, indent=2), encoding="utf-8")
        try:
            os.chmod(self._path, 0o600)
        except OSError:
            pass

    def set_secret(self, name: str, value: str) -> None:
        clean = value.strip()
        if not clean:
            raise ValueError("Credential value cannot be empty")
        protected = self._protect(clean.encode("utf-8"))
        entries = self._read_map()
        entries[name] = base64.b64encode(protected).decode("ascii")
        self._write_map(entries)

    def get_secret(self, name: str) -> str | None:
        entries = self._read_map()
        encoded = entries.get(name)
        if encoded:
            try:
                raw = base64.b64decode(encoded.encode("ascii"))
                return self._unprotect(raw).decode("utf-8")
            except Exception:
                return None

        # Optional environment variable fallback (for headless/cloud deployments)
        for env_name in _ENV_SECRET_MAP.get(name, ()):
            val = os.environ.get(env_name, "").strip()
            if val:
                return val
        return None

    def has_secret(self, name: str) -> bool:
        val = self.get_secret(name)
        return bool(val and val.strip())

    def delete_secret(self, name: str) -> bool:
        entries = self._read_map()
        if name not in entries:
            return False
        del entries[name]
        self._write_map(entries)
        return True
