"""Application paths and runtime configuration for bhaiAI."""

from __future__ import annotations

import os
from pathlib import Path

APP_NAME = "bhaiAI"
APP_VERSION = "0.1.0"
DEVELOPER = "Krushna Kale"
TAGLINE = "Your Personal AI. Your Development Partner."
PROJECT_ROOT = Path(__file__).resolve().parents[2]


def get_data_dir() -> Path:
    """Return the writable local application data directory."""
    override = os.environ.get("BHAIAI_DATA_DIR")
    if override:
        path = Path(override).expanduser().resolve()
        path.mkdir(parents=True, exist_ok=True)
        return path

    appdata = os.environ.get("APPDATA")
    candidates = [
        Path(appdata) / APP_NAME if appdata else Path.home() / f".{APP_NAME.lower()}",
        PROJECT_ROOT / ".data",
    ]
    for candidate in candidates:
        try:
            candidate.mkdir(parents=True, exist_ok=True)
            probe = candidate / ".write_check"
            probe.touch()
            probe.unlink(missing_ok=True)
            return candidate
        except OSError:
            continue

    raise RuntimeError("No writable data directory available for bhaiAI.")


def get_db_path(data_dir: Path | None = None) -> Path:
    """Return the SQLite database file path."""
    root = data_dir or get_data_dir()
    return root / "bhaiai.db"


_DEFAULT_CORS_ORIGINS = [
    "http://127.0.0.1:5173",
    "http://localhost:5173",
    "http://127.0.0.1:4173",
    "http://localhost:4173",
]


def get_cors_origins() -> list[str]:
    """Return allowed CORS origins from env (plus local Vite dev defaults)."""
    extra = os.environ.get("BHAIAI_CORS_ORIGINS", "").strip()
    if not extra:
        return list(_DEFAULT_CORS_ORIGINS)
    parsed = [item.strip().rstrip("/") for item in extra.split(",") if item.strip()]
    if "*" in parsed:
        return ["*"]
    seen: list[str] = []
    for origin in [*_DEFAULT_CORS_ORIGINS, *parsed]:
        if origin not in seen:
            seen.append(origin)
    return seen


def get_static_dist_dir() -> Path | None:
    """Return built SPA directory if explicitly set or pre-built next to backend."""
    override = os.environ.get("BHAIAI_STATIC_DIR", "").strip()
    candidates = (
        [Path(override).expanduser().resolve()]
        if override
        else [
            PROJECT_ROOT / "frontend" / "dist",
            Path(__file__).resolve().parents[1] / "static",
        ]
    )
    for candidate in candidates:
        if (candidate / "index.html").is_file():
            return candidate
    return None


def _read_local_env_map() -> dict[str, str]:
    """Read key=value entries from local .env files when not running under pytest."""
    if os.environ.get("PYTEST_CURRENT_TEST"):
        return {}
    values: dict[str, str] = {}
    for env_path in (PROJECT_ROOT / "backend" / ".env", PROJECT_ROOT / ".env"):
        if not env_path.is_file():
            continue
        try:
            lines = env_path.read_text(encoding="utf-8-sig").splitlines()
        except OSError:
            continue
        for raw_line in lines:
            line = raw_line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, val = line.split("=", 1)
            key = key.strip()
            val = val.strip().strip('"').strip("'")
            if key and key not in values:
                values[key] = val
    return values


def _get_config_value(key: str, default: str = "") -> str:
    env_file_val = _read_local_env_map().get(key, "").strip()
    if env_file_val:
        return env_file_val
    return os.environ.get(key, default).strip()


def load_local_env() -> None:
    """Populate environment variables from local .env files when not running pytest."""
    for key, val in _read_local_env_map().items():
        if key not in os.environ:
            os.environ[key] = val


def get_krutix_base_url() -> str:
    """Return the KRUTIX Tech auth portal base URL."""
    raw = _get_config_value("KRUTIX_BASE_URL", "https://krutix-tech.vercel.app").rstrip("/")
    if raw.startswith(("https://", "http://")):
        return raw
    return "https://krutix-tech.vercel.app"


def get_krutix_client_id() -> str:
    """Return the registered KRUTIX OAuth/SSO client identifier."""
    return _get_config_value("KRUTIX_CLIENT_ID", "bhaiai-web") or "bhaiai-web"


def get_access_token() -> str | None:
    """Optional API passcode required via X-BhaiAI-Token header when deployed publicly."""
    val = os.environ.get("BHAIAI_ACCESS_TOKEN", "").strip()
    return val or None


def is_cross_origin_cookies_enabled() -> bool:
    """Return True only when frontend and backend are explicitly deployed on separate HTTPS origins."""
    return _get_config_value("BHAIAI_CROSS_ORIGIN_COOKIES", "false").lower() == "true"


def is_auth_required_for_uploads() -> bool:
    """Optional flag requiring an authenticated SSO session for all file uploads."""
    return _get_config_value("BHAIAI_REQUIRE_AUTH_FOR_UPLOADS", "false").lower() == "true"
