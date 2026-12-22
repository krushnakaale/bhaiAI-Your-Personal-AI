"""Integration tests for Gemini discovery, DPAPI credentials, streaming, rate-limit fallback, usage DB, timeout, and cancellation."""

from __future__ import annotations

from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import threading
import time
from typing import Any

from fastapi.testclient import TestClient

from app.main import create_app
from app.security.credentials import CredentialStore, redact_secrets


class _MockGeminiState:
    def __init__(self) -> None:
        self.last_gemini_body: dict[str, Any] | None = None
        self.last_model_called: str | None = None
        self.delay_sec: float = 0.0
        self.rate_limit_model: str | None = None
        self.valid_gemini_key: str = "AIzaTestValidKey123456"


def _start_mock_gemini_server(state: _MockGeminiState) -> tuple[ThreadingHTTPServer, int]:
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
            return

        def do_GET(self) -> None:
            if self.path.startswith("/models"):
                key = self.headers.get("x-goog-api-key")
                if key != state.valid_gemini_key:
                    err = json.dumps({"error": {"message": "API key not valid."}}).encode("utf-8")
                    self.send_response(400)
                    self.send_header("Content-Type", "application/json")
                    self.send_header("Content-Length", str(len(err)))
                    self.end_headers()
                    self.wfile.write(err)
                    return

                body = json.dumps(
                    {
                        "models": [
                            {
                                "name": "models/gemini-2.5-pro",
                                "displayName": "Gemini 2.5 Pro",
                                "supportedGenerationMethods": ["generateContent"],
                                "inputTokenLimit": 1048576,
                            },
                            {
                                "name": "models/gemini-2.5-flash",
                                "displayName": "Gemini 2.5 Flash",
                                "supportedGenerationMethods": ["generateContent"],
                                "inputTokenLimit": 1048576,
                            },
                            {
                                "name": "models/gemini-2.5-flash-lite",
                                "displayName": "Gemini 2.5 Flash-Lite",
                                "supportedGenerationMethods": ["generateContent"],
                                "inputTokenLimit": 1048576,
                            },
                        ]
                    }
                ).encode("utf-8")
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
                return

            self.send_response(404)
            self.end_headers()

        def do_POST(self) -> None:
            length = int(self.headers.get("Content-Length", "0"))
            raw = self.rfile.read(length).decode("utf-8")
            parsed = json.loads(raw)

            if self.path.startswith("/models/") and ":streamGenerateContent" in self.path:
                state.last_gemini_body = parsed
                model_segment = self.path.split("/models/")[1].split(":")[0]
                state.last_model_called = model_segment

                key = self.headers.get("x-goog-api-key")
                if key != state.valid_gemini_key:
                    err = json.dumps({"error": {"message": "Invalid Gemini key"}}).encode("utf-8")
                    self.send_response(403)
                    self.send_header("Content-Type", "application/json")
                    self.send_header("Content-Length", str(len(err)))
                    self.end_headers()
                    self.wfile.write(err)
                    return

                if state.rate_limit_model == model_segment:
                    err = json.dumps({"error": {"message": "Quota exceeded"}}).encode("utf-8")
                    self.send_response(429)
                    self.send_header("Content-Type", "application/json")
                    self.send_header("Retry-After", "2")
                    self.send_header("Content-Length", str(len(err)))
                    self.end_headers()
                    self.wfile.write(err)
                    return

                self.send_response(200)
                self.send_header("Content-Type", "text/event-stream")
                self.end_headers()
                events = [
                    {"candidates": [{"content": {"parts": [{"text": f"[{model_segment}] Gemini "}]}}]},
                    {
                        "candidates": [{"content": {"parts": [{"text": "verified reply."}]}, "finishReason": "STOP"}],
                        "usageMetadata": {"promptTokenCount": 20, "candidatesTokenCount": 5, "totalTokenCount": 25},
                    },
                ]
                for idx, ev in enumerate(events):
                    if state.delay_sec > 0 and idx == 1:
                        time.sleep(state.delay_sec)
                    self.wfile.write(f"data: {json.dumps(ev)}\n\n".encode("utf-8"))
                    self.wfile.flush()
                return

            self.send_response(404)
            self.end_headers()

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    port = server.server_address[1]
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    return server, port


def _parse_sse(text: str) -> list[tuple[str, dict[str, Any]]]:
    events: list[tuple[str, dict[str, Any]]] = []
    current_event = "message"
    for line in text.splitlines():
        if line.startswith("event:"):
            current_event = line[6:].strip()
        elif line.startswith("data:"):
            events.append((current_event, json.loads(line[5:].strip())))
    return events


def test_dpapi_credential_encryption_and_redaction(tmp_path: Path, monkeypatch) -> None:
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    store = CredentialStore(tmp_path)
    secret = "AIzaSuperSecretKeyValue999"
    store.set_secret("gemini", secret)

    raw_file = (tmp_path / "credentials.dpapi.json").read_text(encoding="utf-8")
    assert secret not in raw_file
    assert store.get_secret("gemini") == secret
    assert "REDACTED" in redact_secrets(f"Failure with {secret}", [secret])
    assert store.delete_secret("gemini") is True
    assert store.get_secret("gemini") is None


def test_gemini_discovery_streaming_usage_and_paid_guard(tmp_path: Path, monkeypatch) -> None:
    state = _MockGeminiState()
    server, port = _start_mock_gemini_server(state)
    monkeypatch.setenv("BHAIAI_GEMINI_BASE_URL", f"http://127.0.0.1:{port}")
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    try:
        app = create_app(data_dir=tmp_path)
        with TestClient(app) as client:
            client.patch(
                "/api/settings",
                json={"custom_instructions": {"about_user": "Uses Python and React"}},
            )

            # Invalid key fails verification and is NOT saved
            bad = client.post(
                "/api/providers/gemini/verify",
                json={"api_key": "AIzaInvalidKey000", "save": True},
            )
            assert bad.json()["ok"] is False
            assert bad.json()["saved"] is False

            # Valid key saves encrypted, ranks free-tier Flash first, locks Pro by default
            ok = client.post(
                "/api/providers/gemini/verify",
                json={"api_key": state.valid_gemini_key, "save": True},
            )
            body = ok.json()
            assert body["ok"] is True
            assert body["saved"] is True
            assert body["models"][0]["id"] == "gemini-2.5-flash"
            assert body["models"][0]["is_free_tier"] is True
            assert body["models"][0]["available"] is True

            pro_model = next(m for m in body["models"] if m["id"] == "gemini-2.5-pro")
            assert pro_model["is_free_tier"] is False
            assert pro_model["available"] is False

            # Test saved key connectivity without re-entering
            tested = client.post("/api/providers/gemini/test").json()
            assert tested["ok"] is True

            # Attempting paid model without approval is blocked cleanly
            paid_blocked = client.post(
                "/api/chat/stream",
                json={
                    "provider_id": "gemini",
                    "model_id": "gemini-2.5-pro",
                    "messages": [{"role": "user", "content": "Hello"}],
                },
            )
            events_blocked = _parse_sse(paid_blocked.text)
            assert any(n == "error" and d["code"] == "PAID_MODEL_APPROVAL_REQUIRED" for n, d in events_blocked)

            # Streaming free-tier Flash forwards custom instructions & records SQLite token usage
            stream_resp = client.post(
                "/api/chat/stream",
                json={
                    "provider_id": "gemini",
                    "model_id": "gemini-2.5-flash",
                    "messages": [
                        {"role": "user", "content": "Hi"},
                        {"role": "assistant", "content": "Hello!"},
                        {"role": "user", "content": "Explain SSE"},
                    ],
                },
            )
            assert stream_resp.status_code == 200
            events = _parse_sse(stream_resp.text)
            deltas = "".join(d["text"] for name, d in events if name == "delta")
            assert deltas == "[gemini-2.5-flash] Gemini verified reply."
            assert state.last_gemini_body is not None
            assert "Uses Python and React" in state.last_gemini_body["systemInstruction"]["parts"][0]["text"]
            assert len(state.last_gemini_body["contents"]) == 3

            usage = client.get("/api/usage").json()
            assert usage["total_tokens"] == 25
            assert usage["request_count"] == 1
            assert usage["by_model"][0]["model_id"] == "gemini-2.5-flash"
    finally:
        server.shutdown()


def test_gemini_rate_limit_free_fallback_and_cancellation(tmp_path: Path, monkeypatch) -> None:
    state = _MockGeminiState()
    server, port = _start_mock_gemini_server(state)
    monkeypatch.setenv("BHAIAI_GEMINI_BASE_URL", f"http://127.0.0.1:{port}")
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    try:
        app = create_app(data_dir=tmp_path)
        with TestClient(app) as client:
            client.post(
                "/api/providers/gemini/verify",
                json={"api_key": state.valid_gemini_key, "save": True},
            )

            # Simulate 429 on gemini-2.5-flash -> falls back ONLY to free-tier gemini-2.5-flash-lite
            state.rate_limit_model = "gemini-2.5-flash"
            fallback_resp = client.post(
                "/api/chat/stream",
                json={
                    "provider_id": "gemini",
                    "model_id": "gemini-2.5-flash",
                    "messages": [{"role": "user", "content": "Rate limit test"}],
                },
            )
            events = _parse_sse(fallback_resp.text)
            notices = [d for name, d in events if name == "notice"]
            assert notices and "gemini-2.5-flash-lite" in notices[0]["message"]
            deltas = "".join(d["text"] for name, d in events if name == "delta")
            assert "[gemini-2.5-flash-lite]" in deltas

            # Test mid-stream cancellation
            state.rate_limit_model = None
            state.delay_sec = 1.5
            req_id = "req_cancel_gemini"

            def trigger_cancel() -> None:
                time.sleep(0.3)
                client.post(f"/api/chat/cancel/{req_id}")

            t = threading.Thread(target=trigger_cancel, daemon=True)
            t.start()
            cancel_resp = client.post(
                "/api/chat/stream",
                json={
                    "request_id": req_id,
                    "provider_id": "gemini",
                    "model_id": "gemini-2.5-flash",
                    "messages": [{"role": "user", "content": "Cancel test"}],
                },
            )
            t.join(timeout=2.0)
            cancel_events = _parse_sse(cancel_resp.text)
            done_events = [d for name, d in cancel_events if name == "done"]
            assert done_events and done_events[-1]["finish_reason"] == "cancelled"
    finally:
        server.shutdown()
