"""Integration tests for Gemini discovery, DPAPI credentials, streaming, rate-limit fallback, usage DB, timeout, and cancellation."""

from __future__ import annotations

import base64
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import threading
import time
from typing import Any

from fastapi.testclient import TestClient

from app.main import create_app
from app.security.credentials import CredentialStore, redact_secrets
from app.services.images import invalidate_image_quota_cache


class _MockGeminiState:
    def __init__(self) -> None:
        self.last_gemini_body: dict[str, Any] | None = None
        self.last_model_called: str | None = None
        self.models_get_count: int = 0
        self.delay_sec: float = 0.0
        self.rate_limit_model: str | None = None
        self.retired_model: str | None = None
        self.image_limit_zero: bool = False
        self.image_generate_calls: int = 0
        self.valid_gemini_key: str = "AIzaTestValidKey123456"


def _start_mock_gemini_server(state: _MockGeminiState) -> tuple[ThreadingHTTPServer, int]:
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
            return

        def do_GET(self) -> None:
            if self.path.startswith("/models"):
                state.models_get_count += 1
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
                            {
                                "name": "models/gemini-3.5-flash-lite",
                                "displayName": "Gemini 3.5 Flash-Lite",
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

                if state.retired_model == model_segment:
                    err = json.dumps(
                        {
                            "error": {
                                "message": (
                                    f"This model models/{model_segment} is no longer available to new users. "
                                    "Please update your code to use models/gemini-3.5-flash-lite for the latest features."
                                )
                            }
                        }
                    ).encode("utf-8")
                    self.send_response(404)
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
                has_google_search = any(
                    isinstance(t, dict) and "google_search" in t
                    for t in (parsed.get("tools") or [])
                )
                second_candidate: dict[str, Any] = {
                    "content": {"parts": [{"text": "verified reply."}]},
                    "finishReason": "STOP",
                }
                if has_google_search:
                    second_candidate["groundingMetadata"] = {
                        "webSearchQueries": ["latest python fastapi release"],
                        "groundingChunks": [
                            {
                                "web": {
                                    "uri": "https://fastapi.tiangolo.com/release-notes/",
                                    "title": "FastAPI Release Notes",
                                }
                            },
                            {
                                "web": {
                                    "uri": "https://fastapi.tiangolo.com/release-notes/",
                                    "title": "Duplicate URL",
                                }
                            },
                            {
                                "web": {
                                    "uri": "javascript:alert(1)",
                                    "title": "Blocked Script",
                                }
                            },
                            {
                                "web": {
                                    "uri": "https://docs.python.org/3/",
                                    "title": "Python Docs",
                                }
                            },
                        ],
                    }
                events = [
                    {"candidates": [{"content": {"parts": [{"text": f"[{model_segment}] Gemini "}]}}]},
                    {
                        "candidates": [second_candidate],
                        "usageMetadata": {"promptTokenCount": 20, "candidatesTokenCount": 5, "totalTokenCount": 25},
                    },
                ]
                for idx, ev in enumerate(events):
                    if state.delay_sec > 0 and idx == 1:
                        time.sleep(state.delay_sec)
                    self.wfile.write(f"data: {json.dumps(ev)}\n\n".encode("utf-8"))
                    self.wfile.flush()
                return

            if self.path.startswith("/models/") and ":generateContent" in self.path:
                model_segment = self.path.split("/models/")[1].split(":")[0]
                if "image" not in model_segment and "nano-banana" not in model_segment:
                    raw_text = ""
                    try:
                        raw_text = str(parsed["contents"][0]["parts"][0]["text"])
                    except Exception:
                        pass
                    enhanced_text = (
                        f"Photorealistic 85mm DSLR photograph of {raw_text}, natural lighting, "
                        "authentic skin textures, shallow depth of field, razor-sharp focus"
                    )
                    body = json.dumps(
                        {"candidates": [{"content": {"parts": [{"text": enhanced_text}]}}]}
                    ).encode("utf-8")
                    self.send_response(200)
                    self.send_header("Content-Type", "application/json")
                    self.send_header("Content-Length", str(len(body)))
                    self.end_headers()
                    self.wfile.write(body)
                    return

                state.image_generate_calls += 1
                if state.image_limit_zero:
                    err = json.dumps(
                        {
                            "error": {
                                "code": 429,
                                "message": (
                                    f"Quota exceeded for metric: generativelanguage.googleapis.com/"
                                    f"generate_content_free_tier_input_token_count, limit: 0, model: {model_segment}"
                                ),
                            }
                        }
                    ).encode("utf-8")
                    self.send_response(429)
                    self.send_header("Content-Type", "application/json")
                    self.send_header("Content-Length", str(len(err)))
                    self.end_headers()
                    self.wfile.write(err)
                    return

                png_b64 = base64.b64encode(b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDRfakeimg").decode("ascii")
                body = json.dumps(
                    {
                        "candidates": [
                            {
                                "content": {
                                    "parts": [
                                        {"text": f"Artwork ready from {model_segment}."},
                                        {"inlineData": {"mimeType": "image/png", "data": png_b64}},
                                    ]
                                }
                            }
                        ],
                        "usageMetadata": {"promptTokenCount": 14, "candidatesTokenCount": 120, "totalTokenCount": 134},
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
            client.post(
                "/api/memories",
                json={"content": "Project uses SQLite local database", "category": "project", "pinned": True},
            )

            # Invalid key fails verification and is NOT saved
            bad = client.post(
                "/api/providers/gemini/verify",
                json={"api_key": "AIzaInvalidKey000", "save": True},
            )
            assert bad.json()["ok"] is False
            assert bad.json()["saved"] is False

            # Valid key saves encrypted, ranks free-tier Flash first, and enables full model access by default
            ok = client.post(
                "/api/providers/gemini/verify",
                json={"api_key": state.valid_gemini_key, "save": True},
            )
            body = ok.json()
            assert body["ok"] is True
            assert body["saved"] is True
            assert body["models"][0]["id"] == "gemini-3.5-flash-lite"
            assert body["models"][0]["is_free_tier"] is True
            assert body["models"][0]["available"] is True

            pro_model = next(m for m in body["models"] if m["id"] == "gemini-2.5-pro")
            assert pro_model["is_free_tier"] is False
            assert pro_model["available"] is True

            # Test saved key connectivity without re-entering
            tested = client.post("/api/providers/gemini/test").json()
            assert tested["ok"] is True

            # When paid/Pro models are explicitly restricted, attempting Pro model is blocked cleanly
            client.patch("/api/settings", json={"ai_models": {"allow_paid_models": False}})
            restricted_models = {
                m["id"]: m
                for m in client.get("/api/providers/status").json()["models"]
            }
            assert restricted_models["gemini-2.5-pro"]["available"] is False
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
            client.patch("/api/settings", json={"ai_models": {"allow_paid_models": True}})

            # Zero-preflight check: normal streaming calls /streamGenerateContent without extra GET /models
            state.models_get_count = 0
            stream_resp = client.post(
                "/api/chat/stream",
                json={
                    "provider_id": "gemini",
                    "model_id": "gemini-2.5-flash",
                    "response_style": "concise",
                    "messages": [
                        {"role": "user", "content": "Hi"},
                        {"role": "assistant", "content": "Hello!"},
                        {"role": "user", "content": "Explain SSE"},
                    ],
                },
            )
            assert stream_resp.status_code == 200
            assert state.models_get_count == 0
            events = _parse_sse(stream_resp.text)
            deltas = "".join(d["text"] for name, d in events if name == "delta")
            assert deltas == "[gemini-2.5-flash] Gemini verified reply."
            assert state.last_gemini_body is not None
            sys_txt = state.last_gemini_body["systemInstruction"]["parts"][0]["text"]
            assert "Answer clarity rules:" in sys_txt
            assert "Direct & Crisp" in sys_txt
            assert "Uses Python and React" in sys_txt
            assert "Project uses SQLite local database" in sys_txt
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

            # Simulate 429 on gemini-2.5-flash -> falls back ONLY to free-tier gemini-3.5-flash-lite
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
            assert notices and "gemini-3.5-flash-lite" in notices[0]["message"]
            deltas = "".join(d["text"] for name, d in events if name == "delta")
            assert "[gemini-3.5-flash-lite]" in deltas

            # Simulate retired model 404 ("no longer available to new users") -> falls back to suggested model
            state.rate_limit_model = None
            state.retired_model = "gemini-2.5-flash"
            retired_resp = client.post(
                "/api/chat/stream",
                json={
                    "provider_id": "gemini",
                    "model_id": "gemini-2.5-flash",
                    "messages": [{"role": "user", "content": "Retired fallback test"}],
                },
            )
            retired_events = _parse_sse(retired_resp.text)
            retired_notices = [d for name, d in retired_events if name == "notice"]
            assert retired_notices and "gemini-3.5-flash-lite" in retired_notices[0]["message"]
            assert "[gemini-3.5-flash-lite]" in "".join(
                d["text"] for name, d in retired_events if name == "delta"
            )
            state.retired_model = None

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


def test_upload_images_text_and_gemini_multimodal_streaming(tmp_path: Path, monkeypatch) -> None:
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

            # Reject unsupported executable upload cleanly
            bad_upload = client.post(
                "/api/uploads?filename=payload.exe",
                content=b"MZ\x00\x00",
                headers={"Content-Type": "application/octet-stream"},
            )
            assert bad_upload.status_code == 415

            # Upload an image and verify GET + DELETE lifecycle
            png_bytes = b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR"
            img_up = client.post(
                "/api/uploads?filename=screenshot.png",
                content=png_bytes,
                headers={"Content-Type": "image/png"},
            )
            assert img_up.status_code == 200
            img_meta = img_up.json()
            assert img_meta["kind"] == "image"
            assert img_meta["mime_type"] == "image/png"
            fetched = client.get(img_meta["url"])
            assert fetched.status_code == 200
            assert fetched.content == png_bytes

            # Upload a Python source file
            code_up = client.post(
                "/api/uploads?filename=helper.py",
                content=b"def add(a, b):\n    return a + b\n",
                headers={"Content-Type": "text/x-python"},
            )
            assert code_up.status_code == 200
            code_meta = code_up.json()
            assert code_meta["kind"] == "text"

            # Stream Gemini chat referencing both attachments even without text prompt
            stream_resp = client.post(
                "/api/chat/stream",
                json={
                    "provider_id": "gemini",
                    "model_id": "gemini-3.5-flash-lite",
                    "messages": [
                        {
                            "role": "user",
                            "content": "",
                            "attachment_ids": [img_meta["id"], code_meta["id"]],
                        }
                    ],
                },
            )
            assert stream_resp.status_code == 200
            events = _parse_sse(stream_resp.text)
            deltas = "".join(d["text"] for name, d in events if name == "delta")
            assert "[gemini-3.5-flash-lite]" in deltas
            assert state.last_gemini_body is not None
            parts = state.last_gemini_body["contents"][0]["parts"]
            assert any(
                "inlineData" in p and p["inlineData"]["mimeType"] == "image/png"
                for p in parts
            )
            assert any(
                "text" in p and "def add(a, b):" in p["text"]
                for p in parts
            )

            # Delete uploaded asset
            deleted = client.delete(f"/api/uploads/{img_meta['id']}").json()
            assert deleted["deleted"] is True
            assert client.get(img_meta["url"]).status_code == 404
    finally:
        server.shutdown()


def test_image_generation_gemini_and_pollinations_fallback(tmp_path: Path, monkeypatch) -> None:
    invalidate_image_quota_cache()
    state = _MockGeminiState()
    gemini_server, gemini_port = _start_mock_gemini_server(state)
    pollinations_calls = 0
    studio_calls = 0
    last_studio_auth = ""
    last_studio_path = ""

    class PollinationsHandler(BaseHTTPRequestHandler):
        def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
            return

        def do_GET(self) -> None:
            nonlocal pollinations_calls, studio_calls, last_studio_auth, last_studio_path
            if self.path.startswith("/account/profile"):
                auth = self.headers.get("Authorization", "")
                if auth == "Bearer pk_valid_studio_key":
                    body = json.dumps({"tier": "free", "valid": True}).encode("utf-8")
                    self.send_response(200)
                    self.send_header("Content-Type", "application/json")
                    self.send_header("Content-Length", str(len(body)))
                    self.end_headers()
                    self.wfile.write(body)
                else:
                    err = json.dumps({"error": {"message": "Invalid key"}}).encode("utf-8")
                    self.send_response(401)
                    self.send_header("Content-Type", "application/json")
                    self.send_header("Content-Length", str(len(err)))
                    self.end_headers()
                    self.wfile.write(err)
                return

            if self.path.startswith("/studio/"):
                studio_calls += 1
                last_studio_auth = self.headers.get("Authorization", "")
                last_studio_path = self.path
            else:
                pollinations_calls += 1

            fake_jpeg = b"\xff\xd8\xff\xe0" + (b"0" * 400)
            self.send_response(200)
            self.send_header("Content-Type", "image/jpeg")
            self.send_header("Content-Length", str(len(fake_jpeg)))
            self.end_headers()
            self.wfile.write(fake_jpeg)

    poll_server = ThreadingHTTPServer(("127.0.0.1", 0), PollinationsHandler)
    poll_port = poll_server.server_address[1]
    threading.Thread(target=poll_server.serve_forever, daemon=True).start()

    monkeypatch.setenv("BHAIAI_GEMINI_BASE_URL", f"http://127.0.0.1:{gemini_port}")
    monkeypatch.setenv("BHAIAI_POLLINATIONS_BASE_URL", f"http://127.0.0.1:{poll_port}/prompt")
    monkeypatch.setenv("BHAIAI_POLLINATIONS_STUDIO_URL", f"http://127.0.0.1:{poll_port}/studio")
    monkeypatch.setenv("BHAIAI_POLLINATIONS_ACCOUNT_URL", f"http://127.0.0.1:{poll_port}/account/profile")
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    try:
        app = create_app(data_dir=tmp_path)
        with TestClient(app) as client:
            client.post(
                "/api/providers/gemini/verify",
                json={"api_key": state.valid_gemini_key, "save": True},
            )

            # 1) Gemini Nano Banana succeeds directly with Prompt Director realistic enhancement
            ok_img = client.post(
                "/api/images/generate",
                json={
                    "prompt": "Minimal cyan robot logo",
                    "aspect_ratio": "1:1",
                    "style": "realistic",
                    "auto_enhance": True,
                },
            )
            assert ok_img.status_code == 200
            body_ok = ok_img.json()
            assert body_ok["provider_id"] == "gemini"
            assert "Photorealistic 85mm DSLR photograph" in (body_ok["enhanced_prompt"] or "")
            assert len(body_ok["attachments"]) == 1
            assert client.get(body_ok["attachments"][0]["url"]).status_code == 200

            # 2) When Gemini returns limit: 0 free-tier quota error, falls back to Pollinations & caches cooldown
            state.image_limit_zero = True
            state.image_generate_calls = 0
            fb_img = client.post(
                "/api/images/generate",
                json={"prompt": "Sahyadri mountain sunset", "aspect_ratio": "16:9", "style": "cinematic"},
            )
            assert fb_img.status_code == 200
            body_fb = fb_img.json()
            assert body_fb["provider_id"] == "pollinations"
            assert body_fb["dimensions"] == "768x432"
            assert "limit: 0" in (body_fb["notice"] or "")
            assert client.get(body_fb["attachments"][0]["url"]).status_code == 200
            assert pollinations_calls == 1
            assert state.image_generate_calls == 1

            # Subsequent call during cooldown skips straight to Pollinations without another Gemini 429 hit
            fb_img2 = client.post(
                "/api/images/generate",
                json={"prompt": "Cyberpunk workspace", "aspect_ratio": "1:1"},
            )
            assert fb_img2.status_code == 200
            assert state.image_generate_calls == 1
            assert pollinations_calls == 2

            # 3) Pollinations Studio API key verification, DPAPI save, and HD 1024px Studio routing
            bad_poll = client.post(
                "/api/providers/pollinations/verify",
                json={"api_key": "pk_bad_key", "save": True},
            )
            assert bad_poll.json()["ok"] is False
            assert bad_poll.json()["saved"] is False

            good_poll = client.post(
                "/api/providers/pollinations/verify",
                json={"api_key": "pk_valid_studio_key", "save": True},
            )
            assert good_poll.json()["ok"] is True
            assert good_poll.json()["saved"] is True

            hd_img = client.post(
                "/api/images/generate",
                json={
                    "prompt": "ek marathi warrior portrait",
                    "aspect_ratio": "1:1",
                    "style": "portrait",
                    "quality": "hd",
                    "image_model": "flux-klein",
                },
            )
            assert hd_img.status_code == 200
            hd_body = hd_img.json()
            assert hd_body["provider_id"] == "pollinations-studio"
            assert hd_body["model_id"] == "flux-klein"
            assert hd_body["dimensions"] == "1024x1024"
            assert studio_calls == 1
            assert last_studio_auth == "Bearer pk_valid_studio_key"
            assert "width=1024" in last_studio_path and "negative_prompt=" in last_studio_path

            assert client.delete("/api/providers/pollinations/key").json()["removed"] is True
    finally:
        invalidate_image_quota_cache()
        gemini_server.shutdown()
        poll_server.shutdown()


def test_cross_platform_local_vault_and_env_fallbacks(tmp_path: Path, monkeypatch) -> None:
    store = CredentialStore(tmp_path)
    store._use_dpapi = False
    store._path = tmp_path / "credentials.local.json"

    secret = "gsk_TestCrossPlatformVaultKey987654"
    store.set_secret("groq", secret)
    raw = (tmp_path / "credentials.local.json").read_text(encoding="utf-8")
    assert secret not in raw
    assert (tmp_path / ".vault.key").exists()
    assert store.get_secret("groq") == secret
    assert "REDACTED" in redact_secrets(f"Failed calling {secret} / sk-or-v1-abc123def456ghi789jkl")

    assert store.delete_secret("groq") is True
    monkeypatch.setenv("GROQ_API_KEY", "gsk_EnvFallbackKey12345")
    monkeypatch.setenv("OPENROUTER_API_KEY", "sk-or-v1-envfallback12345")
    assert store.get_secret("groq") == "gsk_EnvFallbackKey12345"
    assert store.get_secret("openrouter") == "sk-or-v1-envfallback12345"


def test_groq_and_openrouter_discovery_streaming_fallback_and_guard(tmp_path: Path, monkeypatch) -> None:
    for env_key in ("GEMINI_API_KEY", "GOOGLE_API_KEY", "GROQ_API_KEY", "OPENROUTER_API_KEY"):
        monkeypatch.delenv(env_key, raising=False)

    observed: dict[str, Any] = {
        "last_body": None,
        "rate_limited_once": False,
        "calls": [],
    }

    class OpenAICompatHandler(BaseHTTPRequestHandler):
        def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
            return

        def do_GET(self) -> None:
            auth = self.headers.get("Authorization", "")
            is_groq = auth == "Bearer gsk_valid_groq_key"
            is_or = auth == "Bearer sk-or-v1-valid_or_key"
            if self.path == "/models" and (is_groq or is_or):
                models_payload = (
                    {
                        "data": [
                            {"id": "llama-3.3-70b-versatile", "context_window": 131072, "active": True},
                            {"id": "llama-3.1-8b-instant", "context_window": 131072, "active": True},
                            {"id": "whisper-large-v3", "context_window": 1000, "active": True},
                        ]
                    }
                    if is_groq
                    else {
                        "data": [
                            {
                                "id": "meta-llama/llama-3.3-70b-instruct:free",
                                "name": "Llama 3.3 70B Free",
                                "context_length": 131072,
                                "pricing": {"prompt": "0", "completion": "0"},
                            },
                            {
                                "id": "openai/gpt-4o",
                                "name": "GPT-4o (Paid)",
                                "context_length": 128000,
                                "pricing": {"prompt": "0.000005", "completion": "0.000015"},
                            },
                        ]
                    }
                )
                body = json.dumps(models_payload).encode("utf-8")
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
                return

            err = json.dumps({"error": {"message": "Unauthorized"}}).encode("utf-8")
            self.send_response(401)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(err)))
            self.end_headers()
            self.wfile.write(err)

        def do_POST(self) -> None:
            if self.path != "/chat/completions":
                self.send_response(404)
                self.end_headers()
                return
            length = int(self.headers.get("Content-Length", "0"))
            body = json.loads(self.rfile.read(length).decode("utf-8"))
            observed["last_body"] = body
            model = body.get("model", "")
            observed["calls"].append(model)

            if model == "llama-3.3-70b-versatile" and not observed["rate_limited_once"]:
                observed["rate_limited_once"] = True
                err = json.dumps({"error": {"message": "Groq 429 rate limit"}}).encode("utf-8")
                self.send_response(429)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(err)))
                self.end_headers()
                self.wfile.write(err)
                return

            chunks = [
                {"choices": [{"delta": {"content": f"[{model}] Fast "}, "finish_reason": None}]},
                {
                    "choices": [{"delta": {"content": "multi-provider answer."}, "finish_reason": "stop"}],
                    "usage": {"prompt_tokens": 12, "completion_tokens": 6, "total_tokens": 18},
                },
            ]
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream")
            self.end_headers()
            for ch in chunks:
                self.wfile.write(f"data: {json.dumps(ch)}\n\n".encode("utf-8"))
            self.wfile.write(b"data: [DONE]\n\n")
            self.wfile.flush()

    server = ThreadingHTTPServer(("127.0.0.1", 0), OpenAICompatHandler)
    port = server.server_address[1]
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()

    try:
        monkeypatch.setenv("BHAIAI_GROQ_BASE_URL", f"http://127.0.0.1:{port}")
        monkeypatch.setenv("BHAIAI_OPENROUTER_BASE_URL", f"http://127.0.0.1:{port}")

        app = create_app(data_dir=tmp_path)
        with TestClient(app) as client:
            assert client.post(
                "/api/providers/groq/verify",
                json={"api_key": "gsk_bad_key", "save": True},
            ).json()["ok"] is False

            verify_groq = client.post(
                "/api/providers/groq/verify",
                json={"api_key": "gsk_valid_groq_key", "save": True},
            ).json()
            assert verify_groq["ok"] is True
            assert [m["id"] for m in verify_groq["models"]] == [
                "llama-3.3-70b-versatile",
                "llama-3.1-8b-instant",
            ]

            verify_or = client.post(
                "/api/providers/openrouter/verify",
                json={"api_key": "sk-or-v1-valid_or_key", "save": True},
            ).json()
            assert verify_or["ok"] is True
            or_models = {m["id"]: m for m in verify_or["models"]}
            assert or_models["meta-llama/llama-3.3-70b-instruct:free"]["available"] is True
            assert or_models["openai/gpt-4o"]["available"] is True

            # Upload image attachment and verify Groq forwards base64 data URI + falls back on 429
            img_up = client.post(
                "/api/uploads?filename=shot.png",
                content=b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDRfake",
                headers={"Content-Type": "image/png"},
            )
            assert img_up.status_code == 200
            att_id = img_up.json()["id"]

            groq_stream = client.post(
                "/api/chat/stream",
                json={
                    "provider_id": "groq",
                    "model_id": "llama-3.3-70b-versatile",
                    "messages": [{"role": "user", "content": "Inspect image", "attachment_ids": [att_id]}],
                },
            )
            assert groq_stream.status_code == 200
            events = _parse_sse(groq_stream.text)
            assert any(ev == "notice" and "llama-3.1-8b-instant" in data["message"] for ev, data in events)
            assert "".join(d["text"] for ev, d in events if ev == "delta") == "[llama-3.1-8b-instant] Fast multi-provider answer."
            user_blocks = observed["last_body"]["messages"][1]["content"]
            assert any(
                isinstance(b, dict) and b.get("type") == "image_url" and b["image_url"]["url"].startswith("data:image/png;base64,")
                for b in user_blocks
            )

            # Paid OpenRouter model blocked when allow_paid_models is disabled; free OpenRouter model streams cleanly
            client.patch("/api/settings", json={"ai_models": {"allow_paid_models": False}})
            paid_block = client.post(
                "/api/chat/stream",
                json={
                    "provider_id": "openrouter",
                    "model_id": "openai/gpt-4o",
                    "messages": [{"role": "user", "content": "Hi"}],
                },
            )
            assert any(
                ev == "error" and data.get("code") == "PAID_MODEL_APPROVAL_REQUIRED"
                for ev, data in _parse_sse(paid_block.text)
            )
            client.patch("/api/settings", json={"ai_models": {"allow_paid_models": True}})

            or_stream = client.post(
                "/api/chat/stream",
                json={
                    "provider_id": "openrouter",
                    "model_id": "meta-llama/llama-3.3-70b-instruct:free",
                    "messages": [{"role": "user", "content": "Hi"}],
                },
            )
            or_events = _parse_sse(or_stream.text)
            assert "".join(d["text"] for ev, d in or_events if ev == "delta") == "[meta-llama/llama-3.3-70b-instruct:free] Fast multi-provider answer."

            usage = client.get("/api/usage").json()
            assert usage["total_tokens"] == 36
            providers_seen = {row["provider_id"] for row in usage["by_model"]}
            assert {"groq", "openrouter"} <= providers_seen

            assert client.post("/api/providers/groq/test").json()["ok"] is True
            assert client.delete("/api/providers/groq/key").json()["removed"] is True
            assert client.delete("/api/providers/openrouter/key").json()["removed"] is True
    finally:
        server.shutdown()


def test_project_workspace_context_injected_into_chat_stream(tmp_path: Path, monkeypatch) -> None:
    state = _MockGeminiState()
    server, port = _start_mock_gemini_server(state)
    monkeypatch.setenv("BHAIAI_GEMINI_BASE_URL", f"http://127.0.0.1:{port}")
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    try:
        app = create_app(data_dir=tmp_path / "appdata")
        with TestClient(app) as client:
            client.post(
                "/api/providers/gemini/verify",
                json={"api_key": state.valid_gemini_key, "save": True},
            )
            proj = client.post(
                "/api/projects",
                json={
                    "name": "FastAPI Workspace",
                    "root_path": str(tmp_path / "api_proj"),
                    "starter_template": "python-fastapi",
                },
            ).json()

            stream_res = client.post(
                "/api/chat/stream",
                json={
                    "provider_id": "gemini",
                    "model_id": "gemini-2.5-flash",
                    "project_id": proj["id"],
                    "context_files": ["app/main.py"],
                    "messages": [{"role": "user", "content": "Add a version endpoint"}],
                },
            )
            assert stream_res.status_code == 200
            assert state.last_gemini_body is not None
            sys_txt = state.last_gemini_body["systemInstruction"]["parts"][0]["text"]
            assert "Authorized Active Project Workspace:" in sys_txt
            assert "Workspace Tree:" in sys_txt
            assert "File `app/main.py`:" in sys_txt
            assert 'app = FastAPI(title="FastAPI Workspace")' in sys_txt
    finally:
        server.shutdown()


def test_web_search_grounding_sources_and_routing(tmp_path: Path, monkeypatch) -> None:
    state = _MockGeminiState()
    gemini_server, gemini_port = _start_mock_gemini_server(state)
    monkeypatch.setenv("BHAIAI_GEMINI_BASE_URL", f"http://127.0.0.1:{gemini_port}")
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    monkeypatch.setenv("GROQ_API_KEY", "gsk_WebSearchTestKey123")
    try:
        app = create_app(data_dir=tmp_path / "appdata")
        with TestClient(app) as client:
            client.post(
                "/api/providers/gemini/verify",
                json={"api_key": state.valid_gemini_key, "save": True},
            )

            # 1) Direct Gemini request with web_search=True sends google_search tool & filters citations
            direct_res = client.post(
                "/api/chat/stream",
                json={
                    "provider_id": "gemini",
                    "model_id": "gemini-2.5-flash",
                    "web_search": True,
                    "messages": [{"role": "user", "content": "Latest FastAPI version?"}],
                },
            )
            assert direct_res.status_code == 200
            assert state.last_gemini_body is not None
            assert state.last_gemini_body.get("tools") == [{"google_search": {}}]
            sys_txt = state.last_gemini_body["systemInstruction"]["parts"][0]["text"]
            assert "Web Search Grounding Mode is active" in sys_txt

            events = _parse_sse(direct_res.text)
            sources_ev = next((d for name, d in events if name == "sources"), None)
            assert sources_ev is not None
            assert sources_ev["queries"] == ["latest python fastapi release"]
            urls = [item["url"] for item in sources_ev["sources"]]
            assert urls == [
                "https://fastapi.tiangolo.com/release-notes/",
                "https://docs.python.org/3/",
            ]

            # 2) Groq turn with web_search=True transparently routes via Gemini with notice + citations
            routed_res = client.post(
                "/api/chat/stream",
                json={
                    "provider_id": "groq",
                    "model_id": "llama-3.3-70b-versatile",
                    "web_search": True,
                    "messages": [{"role": "user", "content": "Check today's updates"}],
                },
            )
            assert routed_res.status_code == 200
            routed_events = _parse_sse(routed_res.text)
            start_ev = next(d for name, d in routed_events if name == "start")
            assert start_ev["provider_id"] == "gemini"
            assert any(
                name == "notice" and "live Web Search grounding" in d["message"]
                for name, d in routed_events
            )
            assert any(name == "sources" for name, _ in routed_events)

            # 3) Removing Gemini key fails cleanly with actionable HTTP 400 when web_search=True
            client.delete("/api/providers/gemini/key")
            blocked_res = client.post(
                "/api/chat/stream",
                json={
                    "provider_id": "groq",
                    "model_id": "llama-3.3-70b-versatile",
                    "web_search": True,
                    "messages": [{"role": "user", "content": "Need live web search"}],
                },
            )
            assert blocked_res.status_code == 400
            assert "Google Gemini API key" in blocked_res.json()["detail"]
    finally:
        gemini_server.shutdown()
