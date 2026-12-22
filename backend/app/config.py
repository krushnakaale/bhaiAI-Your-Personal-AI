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
