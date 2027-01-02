"""Integration tests for exclusive KRUTIX Tech Option A SSO integration."""

from __future__ import annotations

from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import threading
from typing import Any

from fastapi.testclient import TestClient

from app.db import UserSessionRecord, create_db_session_factory
from app.main import create_app


class _MockKrutixState:
    def __init__(self) -> None:
        self.expected_secret = "krutix_sso_super_secret_key_12345"
        self.valid_codes: set[str] = {"one_time_code_abc123"}
        self.code_users: dict[str, dict[str, Any]] = {}
        self.exchange_calls: list[dict[str, Any]] = []


def _start_mock_krutix_server(state: _MockKrutixState) -> tuple[ThreadingHTTPServer, int]:
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
            return

        def _send_json(self, status: int, body: dict[str, Any]) -> None:
            raw = json.dumps(body).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)

        def do_POST(self) -> None:
            if self.path != "/api/v1/sso/exchange":
                self._send_json(404, {"error": "Not found", "code": "NOT_FOUND"})
                return

            secret = self.headers.get("X-Krutix-Client-Secret", "")
            if secret != state.expected_secret:
                self._send_json(401, {"error": "Invalid client credentials.", "code": "UNAUTHORIZED_CLIENT"})
                return

            length = int(self.headers.get("Content-Length", "0"))
            payload = json.loads(self.rfile.read(length).decode("utf-8"))
            state.exchange_calls.append(payload)

            code = str(payload.get("code") or "")
            redirect_uri = str(payload.get("redirect_uri") or "")
            if payload.get("client_id") != "bhaiai-web" or not redirect_uri.endswith("/auth/krutix/callback"):
                self._send_json(400, {"error": "Authorization code is invalid or expired.", "code": "INVALID_CODE"})
                return

            if code not in state.valid_codes:
                self._send_json(400, {"error": "Authorization code is invalid or expired.", "code": "INVALID_CODE"})
                return

            state.valid_codes.remove(code)
            user_payload = state.code_users.get(code) or {
                "id": "usr_krutix_01",
                "name": "Krushna Kale",
                "email": "krushna@krutix-tech.example",
                "emailVerified": True,
                "joinedAt": "2026-12-30T10:00:00.000Z",
                "provider": "google",
            }
            self._send_json(
                200,
                {
                    "ok": True,
                    "user": user_payload,
                },
            )

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    port = server.server_address[1]
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    return server, port


def test_krutix_sso_lifecycle_and_security_guards(tmp_path: Path, monkeypatch) -> None:
    monkeypatch.delenv("KRUTIX_CLIENT_SECRET", raising=False)
    monkeypatch.delenv("KRUTIX_SSO_CLIENT_SECRET", raising=False)

    mock_state = _MockKrutixState()
    server, port = _start_mock_krutix_server(mock_state)
    monkeypatch.setenv("KRUTIX_BASE_URL", f"http://127.0.0.1:{port}")
    monkeypatch.setenv("KRUTIX_CLIENT_ID", "bhaiai-web")

    try:
        app_one = create_app(data_dir=tmp_path)
        with TestClient(app_one) as client:
            # 1) Unconfigured secret returns sso_configured=False and blocks authorize URL cleanly with 503
            sess = client.get("/api/auth/session")
            assert sess.status_code == 200
            assert sess.json()["authenticated"] is False
            assert sess.json()["sso_configured"] is False

            blocked_url = client.get(
                "/api/auth/krutix/url",
                params={
                    "intent": "register",
                    "redirect_uri": "http://127.0.0.1:5173/auth/krutix/callback",
                    "state": "state_nonce_123456",
                },
            )
            assert blocked_url.status_code == 503

            # 2) Save shared secret into DPAPI/local encrypted store
            saved = client.post(
                "/api/auth/krutix/secret",
                json={"client_secret": mock_state.expected_secret},
            )
            assert saved.status_code == 200
            assert saved.json()["sso_configured"] is True

            # Reject arbitrary open-redirect callback URLs cleanly
            evil = client.get(
                "/api/auth/krutix/url",
                params={
                    "intent": "login",
                    "redirect_uri": "https://evil.example/auth/krutix/callback",
                    "state": "state_nonce_123456",
                },
            )
            assert evil.status_code == 400

            # Generate valid login & register authorize URLs
            reg_url = client.get(
                "/api/auth/krutix/url",
                params={
                    "intent": "register",
                    "redirect_uri": "http://127.0.0.1:5173/auth/krutix/callback",
                    "state": "state_nonce_123456",
                },
            )
            assert reg_url.status_code == 200
            auth_target = reg_url.json()["authorize_url"]
            assert auth_target.startswith(f"http://127.0.0.1:{port}/sso/authorize?")
            assert "client_id=bhaiai-web" in auth_target
            assert "intent=register" in auth_target
            assert "state=state_nonce_123456" in auth_target

            # 3) Exchange valid one-time code -> creates SQLite user + hashed session cookie
            ex = client.post(
                "/api/auth/krutix/callback",
                json={
                    "code": "one_time_code_abc123",
                    "redirect_uri": "http://127.0.0.1:5173/auth/krutix/callback",
                },
            )
            assert ex.status_code == 200
            ex_body = ex.json()
            assert set(ex_body.keys()) == {"authenticated", "user", "sso_configured"}
            assert ex_body["authenticated"] is True
            assert ex_body["user"]["id"] == "usr_krutix_01"
            assert ex_body["user"]["email"] == "krushna@krutix-tech.example"
            cookie_val = ex.cookies.get("bhaiai_krutix_session")
            assert cookie_val and len(cookie_val) > 20

            # Session token is hashed (never stored plaintext) in SQLite user_sessions
            sf = create_db_session_factory(tmp_path / "bhaiai.db")
            with sf() as db_sess:
                rows = db_sess.query(UserSessionRecord).all()
                assert len(rows) == 1
                assert rows[0].token_hash != cookie_val

            # Replaying the exact same single-use code returns 400 cleanly
            replay = client.post(
                "/api/auth/krutix/callback",
                json={
                    "code": "one_time_code_abc123",
                    "redirect_uri": "http://127.0.0.1:5173/auth/krutix/callback",
                },
            )
            assert replay.status_code == 400

        # 4) Persisted user session survives app restart cleanly, then revokes on logout
        app_two = create_app(data_dir=tmp_path)
        with TestClient(app_two) as client2:
            client2.cookies.set("bhaiai_krutix_session", cookie_val)
            restored = client2.get("/api/auth/session")
            assert restored.status_code == 200
            assert set(restored.json().keys()) == {"authenticated", "user", "sso_configured"}
            assert restored.json()["authenticated"] is True
            assert restored.json()["user"]["name"] == "Krushna Kale"

            out = client2.post("/api/auth/logout")
            assert out.status_code == 200
            assert out.json()["authenticated"] is False

            after_out = client2.get("/api/auth/session")
            assert after_out.json()["authenticated"] is False
    finally:
        server.shutdown()


def test_per_user_isolation_csrf_headers_and_rate_limit(tmp_path: Path, monkeypatch) -> None:
    mock_state = _MockKrutixState()
    mock_state.valid_codes = {"code_krushna", "code_other"}
    mock_state.code_users = {
        "code_krushna": {
            "id": "usr_krushna",
            "name": "Krushna",
            "email": "krushna@krutix-tech.example",
            "emailVerified": True,
            "joinedAt": "2026-12-30T10:00:00.000Z",
            "provider": "google",
        },
        "code_other": {
            "id": "usr_other",
            "name": "Other User",
            "email": "other@krutix-tech.example",
            "emailVerified": True,
            "joinedAt": "2026-12-30T10:05:00.000Z",
            "provider": "google",
        },
    }
    server, port = _start_mock_krutix_server(mock_state)
    monkeypatch.setenv("KRUTIX_BASE_URL", f"http://127.0.0.1:{port}")
    monkeypatch.setenv("KRUTIX_CLIENT_ID", "bhaiai-web")
    monkeypatch.setenv("KRUTIX_CLIENT_SECRET", mock_state.expected_secret)

    workspace_root = tmp_path / "workspaces"
    workspace_root.mkdir()
    (workspace_root / "krushna_app").mkdir()

    try:
        # 1) Guest data must never bleed into authenticated KRUTIX users
        with TestClient(create_app(data_dir=tmp_path)) as guest_client:
            guest_conv = guest_client.put(
                "/api/conversations/conv_guest_1",
                json={
                    "id": "conv_guest_1",
                    "title": "Guest Draft",
                    "createdAt": "2026-12-30T10:00:00Z",
                    "updatedAt": "2026-12-30T10:00:00Z",
                    "providerId": "gemini",
                    "modelId": "gemini-2.5-flash",
                    "nodes": {},
                    "rootIds": [],
                },
            )
            assert guest_conv.status_code == 200
            assert guest_conv.headers.get("x-content-type-options") == "nosniff"
            assert guest_conv.headers.get("x-frame-options") == "DENY"
            assert "no-store" in (guest_conv.headers.get("cache-control") or "")

        # 2) Sign in as Krushna -> create private chat, memory, upload, and project
        with TestClient(create_app(data_dir=tmp_path)) as krushna_client:
            kr_cb = krushna_client.post(
                "/api/auth/krutix/callback",
                json={"code": "code_krushna", "redirect_uri": "http://127.0.0.1:5173/auth/krutix/callback"},
            )
            assert kr_cb.status_code == 200
            krushna_cookie = kr_cb.cookies.get("bhaiai_krutix_session")
            assert krushna_cookie

            # Does NOT see Guest's chat
            assert krushna_client.get("/api/conversations").json()["conversations"] == []

            assert (
                krushna_client.put(
                    "/api/conversations/conv_krushna_private",
                    json={
                        "id": "conv_krushna_private",
                        "title": "Krushna Private Strategy",
                        "createdAt": "2026-12-30T10:01:00Z",
                        "updatedAt": "2026-12-30T10:01:00Z",
                        "providerId": "gemini",
                        "modelId": "gemini-2.5-flash",
                        "nodes": {},
                        "rootIds": [],
                    },
                ).status_code
                == 200
            )
            mem_resp = krushna_client.post(
                "/api/memories",
                json={"content": "Krushna private architectural preference", "category": "preference"},
            )
            assert mem_resp.status_code == 200
            krushna_mem_id = mem_resp.json()["id"]

            upload_resp = krushna_client.post(
                "/api/uploads",
                params={"filename": "secret_notes.txt"},
                content=b"Krushna confidential spec",
                headers={"Content-Type": "text/plain"},
            )
            assert upload_resp.status_code == 200
            krushna_upload_id = upload_resp.json()["id"]

            proj_resp = krushna_client.post(
                "/api/projects",
                json={"name": "Krushna App", "root_path": str(workspace_root / "krushna_app")},
            )
            assert proj_resp.status_code == 200
            krushna_proj_id = proj_resp.json()["id"]

        # 3) Sign in as another user -> strictly zero access to Krushna's resources
        with TestClient(create_app(data_dir=tmp_path)) as other_client:
            ot_cb = other_client.post(
                "/api/auth/krutix/callback",
                json={"code": "code_other", "redirect_uri": "http://127.0.0.1:5173/auth/krutix/callback"},
            )
            assert ot_cb.status_code == 200

            assert other_client.get("/api/conversations").json()["conversations"] == []
            assert other_client.get("/api/memories").json()["memories"] == []
            assert other_client.get("/api/projects").json()["projects"] == []

            # Direct ID access attempts fail cleanly
            assert (
                other_client.put(
                    "/api/conversations/conv_krushna_private",
                    json={
                        "id": "conv_krushna_private",
                        "title": "Hijacked Title",
                        "createdAt": "2026-12-30T10:02:00Z",
                        "updatedAt": "2026-12-30T10:02:00Z",
                        "providerId": "gemini",
                        "modelId": "gemini-2.5-flash",
                        "nodes": {},
                        "rootIds": [],
                    },
                ).status_code
                == 403
            )
            del_conv = other_client.delete("/api/conversations/conv_krushna_private")
            assert del_conv.status_code == 200
            assert del_conv.json() == {"deleted": False}
            assert other_client.get(f"/api/uploads/{krushna_upload_id}").status_code == 403
            assert other_client.delete(f"/api/uploads/{krushna_upload_id}").status_code == 403
            assert (
                other_client.patch(
                    f"/api/memories/{krushna_mem_id}",
                    json={"content": "Tampered"},
                ).status_code
                == 404
            )
            del_mem = other_client.delete(f"/api/memories/{krushna_mem_id}")
            assert del_mem.status_code == 200
            assert del_mem.json() == {"deleted": False}
            assert other_client.get(f"/api/projects/{krushna_proj_id}/tree").status_code == 404

            # Settings & Usage isolation checks across accounts
            assert (
                krushna_client.patch(
                    "/api/settings",
                    json={"custom_instructions": {"about_user": "Krushna private instructions"}},
                ).status_code
                == 200
            )
            other_settings = other_client.get("/api/settings").json()
            assert other_settings["custom_instructions"]["about_user"] == ""
            other_client.patch(
                "/api/settings",
                json={"custom_instructions": {"about_user": "Other user instructions"}},
            )
            other_client.post("/api/settings/reset")
            assert (
                krushna_client.get("/api/settings").json()["custom_instructions"]["about_user"]
                == "Krushna private instructions"
            )

            # Usage logs & resets are strictly scoped per account
            app_ref = other_client.app
            app_ref.state.settings_repo.record_usage(
                provider_id="gemini",
                model_id="gemini-3-flash-preview",
                prompt_tokens=100,
                completion_tokens=50,
                total_tokens=150,
                owner_id="user:usr_krushna",
            )
            app_ref.state.settings_repo.record_usage(
                provider_id="gemini",
                model_id="gemini-3-flash-preview",
                prompt_tokens=10,
                completion_tokens=5,
                total_tokens=15,
                owner_id="user:usr_other",
            )
            assert krushna_client.get("/api/usage").json()["total_tokens"] == 150
            assert other_client.get("/api/usage").json()["total_tokens"] == 15
            other_client.post("/api/usage/reset")
            assert other_client.get("/api/usage").json()["total_tokens"] == 0
            assert krushna_client.get("/api/usage").json()["total_tokens"] == 150

            # Managed project isolation + cross-user streaming attachment guard
            kr_managed = krushna_client.post(
                "/api/projects",
                json={"name": "Managed Workspace"},
            )
            assert kr_managed.status_code == 200
            kr_managed_root = kr_managed.json()["rootPath"]
            assert (
                other_client.post(
                    "/api/projects",
                    json={"name": "Hijack Managed", "root_path": kr_managed_root},
                ).status_code
                == 403
            )
            monkeypatch.setenv("GEMINI_API_KEY", "AIzaDummyTestKeyForAttachmentCheck123")
            cross_stream = other_client.post(
                "/api/chat/stream",
                json={
                    "provider_id": "gemini",
                    "model_id": "gemini-3-flash-preview",
                    "messages": [
                        {
                            "role": "user",
                            "content": "Read Krushna attachment",
                            "attachment_ids": [krushna_upload_id],
                        }
                    ],
                },
            )
            assert cross_stream.status_code == 403
            monkeypatch.delenv("GEMINI_API_KEY", raising=False)

        # Unattributed legacy attachment metadata (missing owner_id) stays blocked for guests & users
        legacy_meta = tmp_path / "uploads" / "att_deadbeef1234.meta.json"
        legacy_bin = tmp_path / "uploads" / "att_deadbeef1234.bin"
        legacy_meta.write_text(
            json.dumps(
                {
                    "id": "att_deadbeef1234",
                    "name": "legacy_secret.txt",
                    "mime_type": "text/plain",
                    "size_bytes": 11,
                    "kind": "text",
                }
            ),
            encoding="utf-8",
        )
        legacy_bin.write_bytes(b"legacy file")

        # Guest after logout cannot see Krushna's data either, plus rate limiter
        with TestClient(create_app(data_dir=tmp_path)) as anon_client:
            anon_convs = anon_client.get("/api/conversations").json()["conversations"]
            assert [c["id"] for c in anon_convs] == ["conv_guest_1"]
            assert anon_client.get(f"/api/uploads/{krushna_upload_id}").status_code == 403
            assert anon_client.get("/api/uploads/att_deadbeef1234").status_code == 403

            # Auth-required upload guard rejects anonymous guests cleanly when enabled
            monkeypatch.setenv("BHAIAI_REQUIRE_AUTH_FOR_UPLOADS", "true")
            assert (
                anon_client.post(
                    "/api/uploads",
                    params={"filename": "guest.txt"},
                    content=b"blocked",
                    headers={"Content-Type": "text/plain"},
                ).status_code
                == 401
            )
            monkeypatch.delenv("BHAIAI_REQUIRE_AUTH_FOR_UPLOADS", raising=False)

            # Rate limiter enforces 429 on excessive auth requests
            statuses = [
                anon_client.get(
                    "/api/auth/krutix/url",
                    params={
                        "intent": "login",
                        "redirect_uri": "http://127.0.0.1:5173/auth/krutix/callback",
                        "state": "nonce_rate_limit_1234",
                    },
                ).status_code
                for _ in range(30)
            ]
            assert 429 in statuses

        # Krushna session still owns everything intact + attachment headers + CSRF + orphan cleanup
        with TestClient(create_app(data_dir=tmp_path)) as restored_krushna:
            restored_krushna.cookies.set("bhaiai_krutix_session", krushna_cookie)
            kr_convs = restored_krushna.get("/api/conversations").json()["conversations"]
            assert [c["id"] for c in kr_convs] == ["conv_krushna_private"]
            assert kr_convs[0]["title"] == "Krushna Private Strategy"

            kr_att_res = restored_krushna.get(f"/api/uploads/{krushna_upload_id}")
            assert kr_att_res.status_code == 200
            assert "no-store" in (kr_att_res.headers.get("cache-control") or "")
            assert kr_att_res.headers.get("x-content-type-options") == "nosniff"

            # Conversation linking attachment -> deleting conversation cleans up orphaned upload safely
            assert (
                restored_krushna.put(
                    "/api/conversations/conv_krushna_with_file",
                    json={
                        "id": "conv_krushna_with_file",
                        "title": "File Cleanup Chat",
                        "createdAt": "2026-12-30T10:03:00Z",
                        "updatedAt": "2026-12-30T10:03:00Z",
                        "providerId": "gemini",
                        "modelId": "gemini-3-flash-preview",
                        "nodes": {
                            "n1": {
                                "id": "n1",
                                "role": "user",
                                "content": "Attached",
                                "attachments": [{"id": krushna_upload_id, "name": "secret_notes.txt"}],
                            }
                        },
                        "rootIds": ["n1"],
                    },
                ).status_code
                == 200
            )
            assert restored_krushna.delete("/api/conversations/conv_krushna_with_file").json() == {"deleted": True}
            assert restored_krushna.get(f"/api/uploads/{krushna_upload_id}").status_code == 404
            # Legacy unattributed file is untouched during orphan cleanup
            assert legacy_bin.exists()

            csrf_blocked = restored_krushna.post(
                "/api/auth/logout",
                headers={"Origin": "https://evil.attacker.example"},
            )
            assert csrf_blocked.status_code == 403

            # 6) Public /api/health omits internal filesystem path & host runtime details
            health = restored_krushna.get("/api/health").json()
            assert health["status"] == "ok"
            assert "data_dir" not in health
            assert "runtime" not in health

            # 7) Non-operator users cannot view/overwrite/delete secrets or AI provider keys
            monkeypatch.setenv("BHAIAI_ALLOW_UI_CREDENTIAL_MANAGEMENT", "false")
            assert (
                restored_krushna.post(
                    "/api/auth/krutix/secret",
                    json={"client_secret": "attempted_override_secret_123456"},
                ).status_code
                == 403
            )
            assert restored_krushna.delete("/api/auth/krutix/secret").status_code == 403
            assert (
                restored_krushna.post(
                    "/api/providers/gemini/verify",
                    json={"api_key": "AIzaFakeKey123", "save": True},
                ).status_code
                == 403
            )
            assert restored_krushna.delete("/api/providers/gemini/key").status_code == 403
            assert restored_krushna.delete("/api/providers/pollinations/key").status_code == 403

            # Operator secret header unlocks operator credential routes cleanly when configured
            monkeypatch.setenv("BHAIAI_OPERATOR_SECRET", "krutix_ops_master_secret_999")
            assert restored_krushna.delete("/api/providers/pollinations/key").status_code == 403
            ops_ok = restored_krushna.delete(
                "/api/providers/pollinations/key",
                headers={"X-Operator-Secret": "krutix_ops_master_secret_999"},
            )
            assert ops_ok.status_code == 200
    finally:
        server.shutdown()


def test_invalid_identity_expired_session_cross_origin_cookies_and_legacy_migrations(
    tmp_path: Path,
    monkeypatch,
) -> None:
    import sqlite3

    mock_state = _MockKrutixState()
    mock_state.valid_codes = {"code_unverified", "code_missing_email", "code_valid_cookie"}
    mock_state.code_users = {
        "code_unverified": {
            "id": "usr_unverified",
            "name": "Unverified",
            "email": "unverified@krutix-tech.example",
            "emailVerified": False,
            "provider": "credential",
        },
        "code_missing_email": {
            "id": "usr_no_email",
            "name": "NoEmail",
            "email": "",
            "emailVerified": True,
            "provider": "google",
        },
        "code_valid_cookie": {
            "id": "usr_cookie",
            "name": "Cookie User",
            "email": "cookie@krutix-tech.example",
            "emailVerified": True,
            "provider": "google",
        },
    }
    server, port = _start_mock_krutix_server(mock_state)
    monkeypatch.setenv("KRUTIX_BASE_URL", f"http://127.0.0.1:{port}")
    monkeypatch.setenv("KRUTIX_CLIENT_ID", "bhaiai-web")
    monkeypatch.setenv("KRUTIX_CLIENT_SECRET", mock_state.expected_secret)

    try:
        # 1) Legacy pre-isolation SQLite DB migration preserves old rows safely under 'legacy'
        legacy_dir = tmp_path / "legacy_data"
        legacy_dir.mkdir()
        legacy_db = legacy_dir / "bhaiai.db"
        conn = sqlite3.connect(legacy_db)
        conn.executescript(
            """
            CREATE TABLE settings (
                key VARCHAR(64) PRIMARY KEY,
                payload_json TEXT NOT NULL,
                updated_at DATETIME NOT NULL
            );
            CREATE TABLE usage_logs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                provider_id VARCHAR(32) NOT NULL,
                model_id VARCHAR(128) NOT NULL,
                prompt_tokens INTEGER NOT NULL,
                completion_tokens INTEGER NOT NULL,
                total_tokens INTEGER NOT NULL,
                status VARCHAR(32) NOT NULL,
                created_at DATETIME NOT NULL
            );
            CREATE TABLE conversations (
                id VARCHAR(64) PRIMARY KEY,
                title VARCHAR(200) NOT NULL,
                pinned BOOLEAN NOT NULL,
                archived BOOLEAN NOT NULL,
                provider_id VARCHAR(32) NOT NULL,
                model_id VARCHAR(200) NOT NULL,
                payload_json TEXT NOT NULL,
                updated_at VARCHAR(64) NOT NULL
            );
            CREATE TABLE memories (
                id VARCHAR(64) PRIMARY KEY,
                content TEXT NOT NULL,
                category VARCHAR(32) NOT NULL,
                pinned BOOLEAN NOT NULL,
                created_at VARCHAR(64) NOT NULL,
                updated_at VARCHAR(64) NOT NULL
            );
            CREATE TABLE projects (
                id VARCHAR(64) PRIMARY KEY,
                name VARCHAR(120) NOT NULL,
                root_path TEXT NOT NULL,
                description TEXT NOT NULL,
                created_at VARCHAR(64) NOT NULL,
                updated_at VARCHAR(64) NOT NULL
            );
            INSERT INTO settings (key, payload_json, updated_at)
            VALUES ('default', '{"personalization":{"display_name":"Legacy Pre-Auth User"}}', '2026-12-01T00:00:00Z');
            INSERT INTO usage_logs (provider_id, model_id, prompt_tokens, completion_tokens, total_tokens, status, created_at)
            VALUES ('gemini', 'gemini-3-flash-preview', 500, 499, 999, 'complete', '2026-12-01T00:00:00Z');
            INSERT INTO conversations (id, title, pinned, archived, provider_id, model_id, payload_json, updated_at)
            VALUES ('conv_legacy', 'Old Legacy Chat', 0, 0, 'gemini', 'gemini-3-flash-preview', '{"id":"conv_legacy","title":"Old Legacy Chat","createdAt":"2026-12-01T00:00:00Z","updatedAt":"2026-12-01T00:00:00Z","providerId":"gemini","modelId":"gemini-3-flash-preview","nodes":{},"rootIds":[]}', '2026-12-01T00:00:00Z');
            INSERT INTO memories (id, content, category, pinned, created_at, updated_at)
            VALUES ('mem_legacy', 'Old legacy memory', 'fact', 0, '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z');
            INSERT INTO projects (id, name, root_path, description, created_at, updated_at)
            VALUES ('proj_legacy', 'Legacy Project', 'E:\\\\legacy_proj', '', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z');
            """
        )
        conn.commit()
        conn.close()

        # Run migrations twice idempotently
        create_db_session_factory(legacy_db)
        sf = create_db_session_factory(legacy_db)

        conn2 = sqlite3.connect(legacy_db)
        for tbl in ("settings", "usage_logs", "conversations", "memories", "projects"):
            rows = conn2.execute(f"SELECT user_id FROM {tbl}").fetchall()
            assert rows == [("legacy",)]
        conn2.close()

        with TestClient(create_app(data_dir=legacy_dir)) as mig_client:
            # Guest does NOT inherit pre-migration legacy rows
            assert mig_client.get("/api/conversations").json()["conversations"] == []
            assert mig_client.get("/api/memories").json()["memories"] == []
            assert mig_client.get("/api/projects").json()["projects"] == []
            assert mig_client.get("/api/usage").json()["total_tokens"] == 0
            assert mig_client.get("/api/settings").json()["personalization"]["display_name"] != "Legacy Pre-Auth User"

            # 2) Invalid / unverified identities are rejected without creating sessions
            assert (
                mig_client.post(
                    "/api/auth/krutix/callback",
                    json={"code": "code_unverified", "redirect_uri": "http://127.0.0.1:5173/auth/krutix/callback"},
                ).status_code
                == 403
            )
            assert (
                mig_client.post(
                    "/api/auth/krutix/callback",
                    json={"code": "code_missing_email", "redirect_uri": "http://127.0.0.1:5173/auth/krutix/callback"},
                ).status_code
                == 502
            )
            with sf() as db_sess:
                assert db_sess.query(UserSessionRecord).count() == 0

            # Expired sessions are rejected and cleaned up automatically
            with sf() as db_sess:
                from app.db import KrutixUserRecord
                import hashlib

                db_sess.add(
                    KrutixUserRecord(
                        id="usr_exp",
                        name="Expired",
                        email="expired@krutix-tech.example",
                        email_verified=True,
                        provider="google",
                        joined_at="",
                        last_login_at="2025-01-01T00:00:00+00:00",
                    )
                )
                db_sess.add(
                    UserSessionRecord(
                        token_hash=hashlib.sha256(b"expired_raw_token_123").hexdigest(),
                        user_id="usr_exp",
                        expires_at="2025-01-02T00:00:00+00:00",
                        created_at="2025-01-01T00:00:00+00:00",
                    )
                )
                db_sess.commit()

            mig_client.cookies.set("bhaiai_krutix_session", "expired_raw_token_123")
            assert mig_client.get("/api/auth/session").json()["authenticated"] is False
            mig_client.cookies.clear()

        # 3) Explicit CORS + cross-origin SameSite=None; Secure cookie policy & wildcard guard
        monkeypatch.setenv("BHAIAI_CORS_ORIGINS", "https://app.bhaiai.example")
        monkeypatch.setenv("BHAIAI_CROSS_ORIGIN_COOKIES", "true")
        with TestClient(create_app(data_dir=tmp_path / "cors_explicit")) as cors_client:
            pre = cors_client.options(
                "/api/auth/session",
                headers={
                    "Origin": "https://app.bhaiai.example",
                    "Access-Control-Request-Method": "GET",
                },
            )
            assert pre.headers.get("access-control-allow-origin") == "https://app.bhaiai.example"
            assert pre.headers.get("access-control-allow-credentials") == "true"

            cb = cors_client.post(
                "/api/auth/krutix/callback",
                json={"code": "code_valid_cookie", "redirect_uri": "https://app.bhaiai.example/auth/krutix/callback"},
                headers={"Origin": "https://app.bhaiai.example"},
            )
            assert cb.status_code == 200
            set_cookie = cb.headers.get("set-cookie", "").lower()
            assert "httponly" in set_cookie
            assert "samesite=none" in set_cookie
            assert "secure" in set_cookie

            out = cors_client.post(
                "/api/auth/logout",
                headers={"Origin": "https://app.bhaiai.example"},
            )
            assert out.status_code == 200
            del_cookie = out.headers.get("set-cookie", "").lower()
            assert "samesite=none" in del_cookie
            assert "secure" in del_cookie

        # Wildcard origin NEVER combines with allow-credentials=true
        monkeypatch.setenv("BHAIAI_CORS_ORIGINS", "*")
        with TestClient(create_app(data_dir=tmp_path / "cors_wildcard")) as wild_client:
            wild = wild_client.options(
                "/api/auth/session",
                headers={
                    "Origin": "https://any.example",
                    "Access-Control-Request-Method": "GET",
                },
            )
            assert wild.headers.get("access-control-allow-credentials") != "true"
    finally:
        server.shutdown()


def test_multi_session_revocation_stream_ownership_upload_magic_and_headers(
    tmp_path: Path, monkeypatch
) -> None:
    mock_state = _MockKrutixState()
    mock_state.valid_codes = {
        "code_alpha_device1",
        "code_alpha_device2",
        "code_alpha_device3",
        "code_other_device1",
    }
    mock_state.code_users = {
        "code_other_device1": {
            "id": "usr_other_99",
            "name": "Other User",
            "email": "other@krutix-tech.example",
            "emailVerified": True,
            "joinedAt": "2026-12-30T10:00:00.000Z",
            "provider": "google",
        }
    }
    server, port = _start_mock_krutix_server(mock_state)
    monkeypatch.setenv("KRUTIX_BASE_URL", f"http://127.0.0.1:{port}")
    monkeypatch.setenv("KRUTIX_CLIENT_ID", "bhaiai-web")
    monkeypatch.setenv("KRUTIX_CLIENT_SECRET", mock_state.expected_secret)

    try:
        app = create_app(data_dir=tmp_path)
        with (
            TestClient(app) as client_a,
            TestClient(app) as client_b,
            TestClient(app) as other_client,
            TestClient(app) as guest_client,
        ):
            # 1) Unauthenticated access to session management is rejected (401)
            assert guest_client.get("/api/auth/sessions").status_code == 401
            assert guest_client.post("/api/auth/sessions/revoke-others").status_code == 401

            # 2) Multi-device sign in & selective / global revocation isolation
            assert (
                client_a.post(
                    "/api/auth/krutix/callback",
                    json={"code": "code_alpha_device1", "redirect_uri": "http://127.0.0.1:5173/auth/krutix/callback"},
                ).status_code
                == 200
            )
            assert (
                client_b.post(
                    "/api/auth/krutix/callback",
                    json={"code": "code_alpha_device2", "redirect_uri": "http://127.0.0.1:5173/auth/krutix/callback"},
                ).status_code
                == 200
            )
            assert (
                other_client.post(
                    "/api/auth/krutix/callback",
                    json={"code": "code_other_device1", "redirect_uri": "http://127.0.0.1:5173/auth/krutix/callback"},
                ).status_code
                == 200
            )

            sess_res = client_a.get("/api/auth/sessions")
            assert sess_res.status_code == 200
            sess_body = sess_res.json()
            assert sess_body["active_count"] == 2
            assert any(item["current"] is True for item in sess_body["sessions"])
            assert "token_hash" not in json.dumps(sess_body)

            rev_others = client_a.post("/api/auth/sessions/revoke-others")
            assert rev_others.status_code == 200
            assert rev_others.json()["revoked_count"] == 1
            assert rev_others.json()["active_count"] == 1
            assert client_a.get("/api/auth/session").json()["authenticated"] is True
            assert client_b.get("/api/auth/session").json()["authenticated"] is False
            assert other_client.get("/api/auth/session").json()["authenticated"] is True

            # Sign in client_b again and verify logout-all wipes both of Krushna's sessions only
            assert (
                client_b.post(
                    "/api/auth/krutix/callback",
                    json={"code": "code_alpha_device3", "redirect_uri": "http://127.0.0.1:5173/auth/krutix/callback"},
                ).status_code
                == 200
            )
            logout_all = client_a.post("/api/auth/logout-all")
            assert logout_all.status_code == 200
            assert logout_all.json()["authenticated"] is False
            assert client_b.get("/api/auth/session").json()["authenticated"] is False
            assert other_client.get("/api/auth/session").json()["authenticated"] is True

            # 3) Cross-owner stream cancellation blocked (403) while owner cancel succeeds
            evt = app.state.active_streams.register("req_other_owned", owner_id="user:usr_other_99")
            try:
                assert guest_client.post("/api/chat/cancel/req_other_owned").status_code == 403
                assert not evt.is_set()
                owner_cancel = other_client.post("/api/chat/cancel/req_other_owned")
                assert owner_cancel.status_code == 200
                assert owner_cancel.json()["cancelled"] is True
                assert evt.is_set()
            finally:
                app.state.active_streams.unregister("req_other_owned")

            # 4) Upload image magic-byte validation rejects spoofed payload & accepts valid GIF89a
            spoofed = other_client.post(
                "/api/uploads",
                params={"filename": "avatar.png"},
                content=b"<script>alert(1)</script>",
                headers={"Content-Type": "image/png"},
            )
            assert spoofed.status_code == 415

            valid_gif = other_client.post(
                "/api/uploads",
                params={"filename": "badge.gif"},
                content=b"GIF89a\x01\x00\x01\x00\x80\x00\x00\x00\x00\x00\xff\xff\xff!\xf9\x04\x01\x00\x00\x00\x00,\x00\x00\x00\x00\x01\x00\x01\x00\x00\x02\x02D\x01\x00;",
                headers={"Content-Type": "image/gif"},
            )
            assert valid_gif.status_code == 200

            # 5) Workspace private key extensions blocked (403)
            proj_dir = tmp_path / "sec_proj"
            proj_dir.mkdir(parents=True, exist_ok=True)
            (proj_dir / "main.py").write_text("print('ok')\n", encoding="utf-8")
            (proj_dir / "private.pem").write_text("SECRET_KEY", encoding="utf-8")
            proj_item = other_client.post(
                "/api/projects",
                json={"name": "SecProj", "root_path": str(proj_dir)},
            ).json()
            assert (
                other_client.get(
                    f"/api/projects/{proj_item['id']}/file",
                    params={"path": "private.pem"},
                ).status_code
                == 403
            )
            assert (
                other_client.get(
                    f"/api/projects/{proj_item['id']}/file",
                    params={"path": "id_ed25519"},
                ).status_code
                == 403
            )

            # 6) Security headers applied even on CSRF 403 early rejection + Retry-After on 429
            csrf_rej = guest_client.post(
                "/api/usage/reset",
                headers={"Origin": "https://attacker.example"},
            )
            assert csrf_rej.status_code == 403
            assert csrf_rej.headers.get("x-content-type-options") == "nosniff"
            assert csrf_rej.headers.get("x-frame-options") == "DENY"
            assert csrf_rej.headers.get("cross-origin-opener-policy") == "same-origin-allow-popups"
            assert csrf_rej.headers.get("cache-control") == "private, no-store"

            app.state.auth_rate_limiter._max_requests = 1
            app.state.auth_rate_limiter._buckets.clear()
            assert (
                guest_client.get(
                    "/api/auth/krutix/url",
                    params={
                        "redirect_uri": "http://127.0.0.1:5173/auth/krutix/callback",
                        "state": "state_rate_header_1",
                    },
                ).status_code
                == 200
            )
            limited = guest_client.get(
                "/api/auth/krutix/url",
                params={
                    "redirect_uri": "http://127.0.0.1:5173/auth/krutix/callback",
                    "state": "state_rate_header_2",
                },
            )
            assert limited.status_code == 429
            assert limited.headers.get("retry-after") == "60"
    finally:
        server.shutdown()
