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
            del_upload = other_client.delete(f"/api/uploads/{krushna_upload_id}")
            assert del_upload.status_code == 200
            assert del_upload.json() == {"deleted": False}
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

        # Guest after logout cannot see Krushna's data either, plus rate limiter
        with TestClient(create_app(data_dir=tmp_path)) as anon_client:
            anon_convs = anon_client.get("/api/conversations").json()["conversations"]
            assert [c["id"] for c in anon_convs] == ["conv_guest_1"]
            assert anon_client.get(f"/api/uploads/{krushna_upload_id}").status_code == 403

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

        # Krushna session still owns everything intact + CSRF guard blocks untrusted Origin
        with TestClient(create_app(data_dir=tmp_path)) as restored_krushna:
            restored_krushna.cookies.set("bhaiai_krutix_session", krushna_cookie)
            kr_convs = restored_krushna.get("/api/conversations").json()["conversations"]
            assert [c["id"] for c in kr_convs] == ["conv_krushna_private"]
            assert kr_convs[0]["title"] == "Krushna Private Strategy"
            assert restored_krushna.get(f"/api/uploads/{krushna_upload_id}").status_code == 200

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

            # 7) Non-operator users cannot view/overwrite/delete KRUTIX secrets or AI provider keys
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
