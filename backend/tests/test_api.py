"""Pytest suite for bhaiAI Phase 01-02 backend endpoints and SQLite persistence."""

from __future__ import annotations

import json
from pathlib import Path

from fastapi.testclient import TestClient

from app.main import create_app


def test_health_endpoint(tmp_path: Path) -> None:
    app = create_app(data_dir=tmp_path)
    with TestClient(app) as client:
        res = client.get("/api/health")
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "ok"
    assert body["app"] == "bhaiAI"
    assert body["version"] == "0.1.0"
    assert body["developer"] == "Krushna Kale"
    assert body["runtime"]["python"].startswith("3.")


def test_settings_defaults_and_sqlite_persistence(tmp_path: Path) -> None:
    app_one = create_app(data_dir=tmp_path)
    with TestClient(app_one) as client:
        initial = client.get("/api/settings")
        assert initial.status_code == 200
        data = initial.json()
        assert data["appearance"]["theme_mode"] == "dark"
        assert data["appearance"]["dia_atmosphere"] == "charcoal"
        assert data["about"]["version"] == "0.1.0"

        patch = client.patch(
            "/api/settings",
            json={
                "appearance": {"theme_mode": "light", "dia_atmosphere": "crimson"},
                "custom_instructions": {"about_user": "Full-stack builder"},
                "ai_models": {"default_mode": "developer"},
            },
        )
        assert patch.status_code == 200
        updated = patch.json()
        assert updated["appearance"]["theme_mode"] == "light"
        assert updated["appearance"]["dia_atmosphere"] == "crimson"
        assert updated["custom_instructions"]["about_user"] == "Full-stack builder"
        assert updated["ai_models"]["default_mode"] == "developer"

    # Re-open app pointing to same data_dir to confirm SQLite persistence
    app_two = create_app(data_dir=tmp_path)
    with TestClient(app_two) as client:
        reloaded = client.get("/api/settings").json()
        assert reloaded["appearance"]["theme_mode"] == "light"
        assert reloaded["appearance"]["dia_atmosphere"] == "crimson"
        assert reloaded["custom_instructions"]["about_user"] == "Full-stack builder"
        assert reloaded["ai_models"]["default_mode"] == "developer"


def test_settings_validation_and_reset_and_export(tmp_path: Path) -> None:
    app = create_app(data_dir=tmp_path)
    with TestClient(app) as client:
        bad = client.patch("/api/settings", json={"appearance": {"dia_atmosphere": "neon-invalid"}})
        assert bad.status_code == 422

        client.patch("/api/settings", json={"appearance": {"theme_mode": "light"}})
        exported = client.get("/api/settings/export")
        assert exported.status_code == 200
        assert "attachment" in exported.headers.get("content-disposition", "")
        assert json.loads(exported.text)["appearance"]["theme_mode"] == "light"

        reset = client.post("/api/settings/reset")
        assert reset.status_code == 200
        assert reset.json()["appearance"]["theme_mode"] == "dark"


def test_model_catalog_contains_no_secrets_and_reports_honest_status(tmp_path: Path) -> None:
    app = create_app(data_dir=tmp_path)
    with TestClient(app) as client:
        res = client.get("/api/models/catalog")
    assert res.status_code == 200
    payload = res.json()
    provider_ids = {p["id"] for p in payload["providers"]}
    assert {"gemini", "openai", "anthropic", "deepseek", "ollama", "custom"}.issubset(provider_ids)
    for provider in payload["providers"]:
        assert "api_key" not in provider
        assert "secret" not in provider
    assert len(payload["models"]) >= 6
