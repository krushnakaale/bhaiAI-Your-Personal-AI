"""Pytest suite for bhaiAI health, settings persistence, legacy migration, and cloud provider status."""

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
    assert body["architecture"] == "cloud-gemini-primary"


def test_settings_defaults_migration_and_persistence(tmp_path: Path) -> None:
    app_one = create_app(data_dir=tmp_path)
    with TestClient(app_one) as client:
        initial = client.get("/api/settings")
        assert initial.status_code == 200
        data = initial.json()
        assert data["appearance"]["theme_mode"] == "dark"
        assert data["ai_models"]["default_provider"] == "gemini"
        assert data["ai_models"]["allow_paid_models"] is False

        patch = client.patch(
            "/api/settings",
            json={
                "appearance": {"theme_mode": "light", "dia_atmosphere": "crimson"},
                "custom_instructions": {"about_user": "Cloud developer"},
                "ai_models": {"enable_free_fallback": False},
            },
        )
        assert patch.status_code == 200
        updated = patch.json()
        assert updated["appearance"]["theme_mode"] == "light"
        assert updated["appearance"]["dia_atmosphere"] == "crimson"
        assert updated["custom_instructions"]["about_user"] == "Cloud developer"
        assert updated["ai_models"]["enable_free_fallback"] is False

    app_two = create_app(data_dir=tmp_path)
    with TestClient(app_two) as client:
        reloaded = client.get("/api/settings").json()
        assert reloaded["appearance"]["theme_mode"] == "light"
        assert reloaded["ai_models"]["enable_free_fallback"] is False


def test_concurrent_initial_settings_access_does_not_fail(tmp_path: Path) -> None:
    from concurrent.futures import ThreadPoolExecutor

    app = create_app(data_dir=tmp_path)
    with TestClient(app) as client:
        with ThreadPoolExecutor(max_workers=6) as pool:
            results = list(pool.map(lambda _: client.get("/api/settings").status_code, range(6)))
    assert all(code == 200 for code in results)


def test_providers_status_reports_honest_cloud_state(tmp_path: Path, monkeypatch) -> None:
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    monkeypatch.delenv("GOOGLE_API_KEY", raising=False)
    app = create_app(data_dir=tmp_path)
    with TestClient(app) as client:
        res = client.get("/api/providers/status")
    assert res.status_code == 200
    payload = res.json()
    providers = {p["id"]: p for p in payload["providers"]}
    assert "ollama" not in providers
    assert providers["gemini"]["status"] == "not_configured"
    assert providers["groq"]["status"] == "planned"
    assert providers["openrouter"]["status"] == "planned"
    assert payload["has_ready_provider"] is False
    assert payload["models"] == []


def test_usage_reset_endpoint(tmp_path: Path) -> None:
    app = create_app(data_dir=tmp_path)
    with TestClient(app) as client:
        initial = client.get("/api/usage").json()
        assert initial["total_tokens"] == 0
        reset = client.post("/api/usage/reset").json()
        assert reset["total_tokens"] == 0
