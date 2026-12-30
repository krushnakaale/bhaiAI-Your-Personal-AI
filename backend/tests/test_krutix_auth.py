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
            self._send_json(
                200,
                {
                    "ok": True,
                    "user": {
                        "id": "usr_krutix_01",
                        "name": "Krushna Kale",
                        "email": "krushna@krutix-tech.example",
                        "emailVerified": True,
                        "joinedAt": "2026-12-30T10:00:00.000Z",
                        "provider": "google",
                    },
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
