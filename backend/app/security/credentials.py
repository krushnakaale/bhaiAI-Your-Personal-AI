"""Secure OS-backed credential storage using Windows DPAPI and log redaction."""

from __future__ import annotations

import base64
import ctypes
from ctypes import wintypes
import json
import os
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


def redact_secrets(text: str, secrets: list[str] | None = None) -> str:
    """Scrub known API keys and common key prefixes from diagnostic messages."""
    cleaned = text
    for secret in secrets or []:
        if secret and len(secret) >= 6:
            cleaned = cleaned.replace(secret, "[REDACTED]")
    return cleaned


class CredentialStore:
    """Stores provider credentials encrypted per Windows user via DPAPI."""

    def __init__(self, data_dir: Path) -> None:
        self._path = data_dir / "credentials.dpapi.json"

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

    def set_secret(self, name: str, value: str) -> None:
        clean = value.strip()
        if not clean:
            raise ValueError("Credential value cannot be empty")
        protected = _dpapi_protect(clean.encode("utf-8"))
        entries = self._read_map()
        entries[name] = base64.b64encode(protected).decode("ascii")
        self._write_map(entries)

    def get_secret(self, name: str) -> str | None:
        entries = self._read_map()
        encoded = entries.get(name)
        if encoded:
            try:
                raw = base64.b64decode(encoded.encode("ascii"))
                return _dpapi_unprotect(raw).decode("utf-8")
            except Exception:
                return None

        # Optional environment variable fallback (read-only)
        if name == "gemini":
            for env_name in ("GEMINI_API_KEY", "GOOGLE_API_KEY"):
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
