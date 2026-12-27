"""Pytest suite for bhaiAI health, settings persistence, legacy migration, and cloud provider status."""

from __future__ import annotations

import json
from pathlib import Path
import io
import zipfile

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
    assert body["architecture"] == "cloud-multi-provider"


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
    for env_key in ("GEMINI_API_KEY", "GOOGLE_API_KEY", "GROQ_API_KEY", "OPENROUTER_API_KEY"):
        monkeypatch.delenv(env_key, raising=False)
    app = create_app(data_dir=tmp_path)
    with TestClient(app) as client:
        res = client.get("/api/providers/status")
    assert res.status_code == 200
    payload = res.json()
    providers = {p["id"]: p for p in payload["providers"]}
    assert "ollama" not in providers
    assert providers["gemini"]["status"] == "not_configured"
    assert providers["groq"]["status"] == "not_configured"
    assert providers["openrouter"]["status"] == "not_configured"
    assert payload["has_ready_provider"] is False
    assert payload["models"] == []


def test_access_token_gate_and_spa_static_serving(tmp_path: Path, monkeypatch) -> None:
    static_dir = tmp_path / "dist"
    (static_dir / "assets").mkdir(parents=True)
    (static_dir / "index.html").write_text("<html><body>bhaiAI SPA</body></html>", encoding="utf-8")
    (static_dir / "assets" / "app.js").write_text("console.log('ok');", encoding="utf-8")

    monkeypatch.setenv("BHAIAI_STATIC_DIR", str(static_dir))
    monkeypatch.setenv("BHAIAI_ACCESS_TOKEN", "secret-passcode-123")
    monkeypatch.setenv("BHAIAI_CORS_ORIGINS", "https://bhaiai.vercel.app")

    app = create_app(data_dir=tmp_path / "data")
    with TestClient(app) as client:
        # Health endpoint and SPA root stay reachable
        assert client.get("/api/health").status_code == 200
        spa_res = client.get("/")
        assert spa_res.status_code == 200
        assert "bhaiAI SPA" in spa_res.text
        assert client.get("/assets/app.js").status_code == 200

        # Protected API routes reject missing token and accept valid X-BhaiAI-Token
        assert client.get("/api/settings").status_code == 401
        ok_res = client.get("/api/settings", headers={"X-BhaiAI-Token": "secret-passcode-123"})
        assert ok_res.status_code == 200
        assert client.get("/api/unknown-route", headers={"X-BhaiAI-Token": "secret-passcode-123"}).status_code == 404


def test_usage_reset_endpoint(tmp_path: Path) -> None:
    app = create_app(data_dir=tmp_path)
    with TestClient(app) as client:
        initial = client.get("/api/usage").json()
        assert initial["total_tokens"] == 0
        reset = client.post("/api/usage/reset").json()
        assert reset["total_tokens"] == 0


def test_sqlite_conversation_persistence_sync_and_temporary_guard(tmp_path: Path) -> None:
    conv_a = {
        "id": "conv_alpha",
        "title": "FastAPI Architecture",
        "createdAt": "2026-12-25T10:00:00.000Z",
        "updatedAt": "2026-12-25T10:05:00.000Z",
        "pinned": False,
        "archived": False,
        "temporary": False,
        "providerId": "gemini",
        "modelId": "gemini-3.1-flash-lite",
        "nodes": {
            "msg_1": {
                "id": "msg_1",
                "parentId": None,
                "role": "user",
                "content": "Design modular API",
                "createdAt": "2026-12-25T10:00:00.000Z",
                "childrenIds": [],
                "activeChildIndex": 0,
            }
        },
        "rootIds": ["msg_1"],
        "activeRootIndex": 0,
    }
    conv_pinned = {
        "id": "conv_pinned",
        "title": "Pinned Groq Benchmark",
        "createdAt": "2026-12-25T09:00:00.000Z",
        "updatedAt": "2026-12-25T09:30:00.000Z",
        "pinned": True,
        "archived": False,
        "temporary": False,
        "providerId": "groq",
        "modelId": "llama-3.3-70b-versatile",
        "nodes": {},
        "rootIds": [],
        "activeRootIndex": 0,
    }
    conv_temp = {**conv_a, "id": "conv_temp", "temporary": True}

    app_one = create_app(data_dir=tmp_path)
    with TestClient(app_one) as client:
        assert client.get("/api/conversations").json() == {"conversations": [], "count": 0}
        assert client.put("/api/conversations/conv_temp", json=conv_temp).status_code == 400
        assert client.put("/api/conversations/conv_alpha", json=conv_a).status_code == 200

        synced = client.post(
            "/api/conversations/sync",
            json={"conversations": [conv_pinned, conv_temp]},
        )
        assert synced.status_code == 200
        data = synced.json()
        assert data["count"] == 2
        # Pinned conversation sorts before unpinned even if updatedAt is older
        assert [c["id"] for c in data["conversations"]] == ["conv_pinned", "conv_alpha"]

    # Restart app on the same SQLite directory and verify persistence + deletes
    app_two = create_app(data_dir=tmp_path)
    with TestClient(app_two) as client:
        loaded = client.get("/api/conversations").json()
        assert loaded["count"] == 2
        assert loaded["conversations"][0]["title"] == "Pinned Groq Benchmark"

        assert client.delete("/api/conversations/conv_pinned").json() == {"deleted": True}
        assert client.get("/api/conversations").json()["count"] == 1
        assert client.delete("/api/conversations").json() == {"deleted_count": 1}
        assert client.get("/api/conversations").json()["count"] == 0


def test_personal_memory_crud_sensitive_guard_and_retrieval(tmp_path: Path) -> None:
    app = create_app(data_dir=tmp_path)
    with TestClient(app) as client:
        # Reject sensitive credentials / passwords automatically
        bad_key = client.post(
            "/api/memories",
            json={"content": "My Gemini key is AIzaSuperSecretTokenValue123456", "category": "fact"},
        )
        assert bad_key.status_code == 400
        bad_pwd = client.post(
            "/api/memories",
            json={"content": "password=MySecretPass123", "category": "fact"},
        )
        assert bad_pwd.status_code == 400

        # Create categorized & pinned memories and verify deduplication
        m1 = client.post(
            "/api/memories",
            json={"content": "Prefer strict TypeScript and Tailwind v4", "category": "preference", "pinned": True},
        )
        assert m1.status_code == 200
        m1_id = m1.json()["id"]

        dup = client.post(
            "/api/memories",
            json={"content": "Prefer strict TypeScript and Tailwind v4", "category": "preference"},
        )
        assert dup.status_code == 200
        assert dup.json()["id"] == m1_id

        m2 = client.post(
            "/api/memories",
            json={"content": "bhaiAI uses FastAPI backend on port 8000", "category": "project"},
        )
        assert m2.status_code == 200
        m2_id = m2.json()["id"]

        filtered = client.get("/api/memories?q=FastAPI").json()
        assert filtered["count"] == 1
        assert filtered["memories"][0]["id"] == m2_id

        exported = client.get("/api/memories/export")
        assert exported.status_code == 200
        assert exported.json()["count"] == 2

        patched = client.patch(
            f"/api/memories/{m2_id}",
            json={"content": "bhaiAI backend runs FastAPI + SQLite", "pinned": True},
        )
        assert patched.status_code == 200
        assert patched.json()["pinned"] is True

        assert client.delete(f"/api/memories/{m1_id}").json() == {"deleted": True}
        assert client.get("/api/memories").json()["count"] == 1
        assert client.delete("/api/memories").json() == {"deleted_count": 1}
        assert client.get("/api/memories").json()["count"] == 0


def test_project_workspace_isolation_diff_backup_and_zip_export(tmp_path: Path) -> None:
    project_dir = tmp_path / "authorized_site"
    app = create_app(data_dir=tmp_path / "appdata")
    with TestClient(app) as client:
        created = client.post(
            "/api/projects",
            json={
                "name": "Demo Web App",
                "root_path": f'"{project_dir}"',
                "description": "Portfolio landing page",
                "starter_template": "web-app",
            },
        )
        assert created.status_code == 200
        proj = created.json()
        pid = proj["id"]
        assert proj["exists"] is True

        # Create a subfolder directly inside the workspace
        mk = client.post(f"/api/projects/{pid}/folders", json={"path": "src/components"})
        assert mk.status_code == 200
        assert mk.json() == {"ok": True, "path": "src/components"}
        assert (project_dir / "src" / "components").is_dir()

        # Tree lists starter files & created subfolder
        tree_res = client.get(f"/api/projects/{pid}/tree")
        assert tree_res.status_code == 200
        paths = [e["path"] for e in tree_res.json()["entries"]]
        assert "index.html" in paths
        assert "app.js" in paths
        assert "src/components" in paths

        # Traversal & protected filenames must be rejected
        assert client.get(f"/api/projects/{pid}/file", params={"path": "../appdata/bhaiai.db"}).status_code in (400, 403)
        assert client.post(
            f"/api/projects/{pid}/apply",
            json={"changes": [{"path": ".env", "content": "SECRET=123"}]},
        ).status_code == 403

        # Preview diff without modifying disk
        preview = client.post(
            f"/api/projects/{pid}/preview",
            json={
                "changes": [
                    {"path": "index.html", "content": "<!doctype html>\n<h1>Updated Demo</h1>\n"},
                    {"path": "src/helper.js", "content": "export const ready = true;\n"},
                ]
            },
        )
        assert preview.status_code == 200
        diffs = {item["path"]: item for item in preview.json()["results"]}
        assert diffs["index.html"]["action"] == "update"
        assert "+<h1>Updated Demo</h1>" in diffs["index.html"]["diff"]
        assert diffs["src/helper.js"]["action"] == "create"
        assert not (project_dir / "src" / "helper.js").exists()

        # Apply approved changes creates automatic backup of replaced files
        applied = client.post(
            f"/api/projects/{pid}/apply",
            json={
                "changes": [
                    {"path": "index.html", "content": "<!doctype html>\n<h1>Updated Demo</h1>\n"},
                    {"path": "src/helper.js", "content": "export const ready = true;\n"},
                ]
            },
        )
        assert applied.status_code == 200
        apply_body = applied.json()
        assert apply_body["applied_count"] == 2
        assert apply_body["backup_dir"] is not None
        assert (project_dir / apply_body["backup_dir"] / "index.html").is_file()
        assert "<h1>Updated Demo</h1>" in (project_dir / "index.html").read_text(encoding="utf-8")

        # Download ZIP excludes backup directory & exposes real project files
        zip_res = client.get(f"/api/projects/{pid}/archive")
        assert zip_res.status_code == 200
        assert zip_res.headers["content-type"] == "application/zip"
        with zipfile.ZipFile(io.BytesIO(zip_res.content)) as zf:
            names = set(zf.namelist())
            assert {"index.html", "src/helper.js"} <= names
            assert not any(".bhaiai-backups" in n for n in names)

        assert client.delete(f"/api/projects/{pid}").json() == {"removed": True}
