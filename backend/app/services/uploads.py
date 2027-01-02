"""Local upload storage and validation for images, PDFs, audio, and code/text attachments."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone
import json
from pathlib import Path
import re
from typing import Iterable, Literal
import uuid

AttachmentKind = Literal["image", "pdf", "audio", "text"]

MAX_UPLOAD_BYTES = 15 * 1024 * 1024  # 15 MB per file (safe for Gemini inlineData)
MAX_TEXT_DECODE_CHARS = 120_000
UPLOAD_ID_PATTERN = re.compile(r"^att_[a-f0-9]{12}$")

IMAGE_MIMES: dict[str, str] = {
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".gif": "image/gif",
}

AUDIO_MIMES: dict[str, str] = {
    ".webm": "audio/webm",
    ".wav": "audio/wav",
    ".mp3": "audio/mpeg",
    ".ogg": "audio/ogg",
    ".m4a": "audio/mp4",
    ".aac": "audio/aac",
    ".flac": "audio/flac",
}

TEXT_EXTENSIONS: set[str] = {
    ".txt",
    ".md",
    ".markdown",
    ".csv",
    ".tsv",
    ".json",
    ".jsonl",
    ".xml",
    ".yaml",
    ".yml",
    ".html",
    ".htm",
    ".css",
    ".scss",
    ".js",
    ".mjs",
    ".cjs",
    ".jsx",
    ".ts",
    ".tsx",
    ".py",
    ".pyw",
    ".java",
    ".c",
    ".h",
    ".cpp",
    ".hpp",
    ".cs",
    ".go",
    ".rs",
    ".rb",
    ".php",
    ".sql",
    ".sh",
    ".bash",
    ".bat",
    ".cmd",
    ".ps1",
    ".toml",
    ".ini",
    ".cfg",
    ".conf",
    ".log",
    ".gitignore",
    ".dockerfile",
}

TEXT_MIMES: set[str] = {
    "text/plain",
    "text/markdown",
    "text/csv",
    "text/tab-separated-values",
    "text/html",
    "text/css",
    "text/javascript",
    "text/xml",
    "text/yaml",
    "application/json",
    "application/xml",
    "application/javascript",
    "application/x-yaml",
    "application/yaml",
    "application/sql",
}

MIME_ALIASES: dict[str, str] = {
    "image/jpg": "image/jpeg",
    "audio/mp3": "audio/mpeg",
    "audio/x-wav": "audio/wav",
    "audio/x-m4a": "audio/mp4",
    "application/x-pdf": "application/pdf",
}


@dataclass(frozen=True)
class AttachmentRecord:
    id: str
    name: str
    mime_type: str
    size_bytes: int
    kind: AttachmentKind
    owner_id: str = "guest"


class UploadValidationError(ValueError):
    def __init__(self, message: str, status_code: int = 400) -> None:
        super().__init__(message)
        self.status_code = status_code


def _sanitize_filename(raw_name: str) -> str:
    base = Path(raw_name.replace("\\", "/")).name.strip()
    cleaned = re.sub(r"[\x00-\x1f\x7f<>:\"/|?*]+", "_", base)
    return cleaned[:140] or "attachment"


def _normalize_mime(raw_mime: str | None) -> str:
    if not raw_mime:
        return ""
    head = raw_mime.split(";", 1)[0].strip().lower()
    return MIME_ALIASES.get(head, head)


def _has_valid_image_magic(mime_type: str, data: bytes) -> bool:
    if mime_type == "image/png":
        return data.startswith(b"\x89PNG\r\n\x1a\n")
    if mime_type == "image/jpeg":
        return data.startswith(b"\xff\xd8\xff")
    if mime_type == "image/gif":
        return data.startswith(b"GIF87a") or data.startswith(b"GIF89a")
    if mime_type == "image/webp":
        return len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP"
    return False


def classify_upload(filename: str, content_type: str | None, data: bytes) -> tuple[AttachmentKind, str]:
    ext = Path(filename).suffix.lower()
    mime = _normalize_mime(content_type)

    if ext == ".pdf" or mime == "application/pdf":
        if not data.startswith(b"%PDF"):
            raise UploadValidationError("The uploaded PDF file appears invalid or corrupted.", 415)
        return ("pdf", "application/pdf")

    if ext in IMAGE_MIMES or (mime in IMAGE_MIMES.values() and not ext):
        resolved_mime = IMAGE_MIMES.get(ext, mime)
        if resolved_mime in IMAGE_MIMES.values():
            if not _has_valid_image_magic(resolved_mime, data):
                raise UploadValidationError(
                    f"The uploaded file '{filename}' does not match a valid {resolved_mime} signature.",
                    415,
                )
            return ("image", resolved_mime)

    if ext in AUDIO_MIMES or (mime.startswith("audio/") and mime != "audio/"):
        resolved_mime = AUDIO_MIMES.get(ext, mime)
        if resolved_mime.startswith("audio/"):
            return ("audio", resolved_mime)

    if ext in TEXT_EXTENSIONS or mime in TEXT_MIMES or mime.startswith("text/"):
        if b"\x00" in data[:4096]:
            raise UploadValidationError(
                f"File '{filename}' contains binary data and cannot be read as text.",
                415,
            )
        resolved_mime = mime if (mime.startswith("text/") or mime in TEXT_MIMES) else "text/plain"
        return ("text", resolved_mime)

    # Heuristic fallback only if extension is known code/config style without leading dot filename
    if filename.lower() in {"dockerfile", "makefile", "readme", "license"} and b"\x00" not in data[:4096]:
        return ("text", "text/plain")

    raise UploadValidationError(
        f"Unsupported file type for '{filename}'. Upload images (PNG/JPG/WebP/GIF), PDFs, audio clips, or text/code/CSV/JSON files.",
        415,
    )


class UploadStore:
    """Stores user-uploaded chat attachments cleanly under data_dir/uploads."""

    def __init__(self, data_dir: Path) -> None:
        self._dir = data_dir / "uploads"
        self._dir.mkdir(parents=True, exist_ok=True)

    def _validate_id(self, attachment_id: str) -> str:
        if not UPLOAD_ID_PATTERN.match(attachment_id):
            raise UploadValidationError("Invalid attachment ID.", 400)
        return attachment_id

    def save(
        self,
        *,
        filename: str,
        content_type: str | None,
        data: bytes,
        owner_id: str = "guest",
    ) -> AttachmentRecord:
        if not data:
            raise UploadValidationError("Cannot upload an empty file.", 400)
        if len(data) > MAX_UPLOAD_BYTES:
            limit_mb = MAX_UPLOAD_BYTES // (1024 * 1024)
            raise UploadValidationError(f"File exceeds {limit_mb} MB limit.", 413)

        safe_name = _sanitize_filename(filename)
        kind, mime_type = classify_upload(safe_name, content_type, data)
        att_id = f"att_{uuid.uuid4().hex[:12]}"

        bin_path = self._dir / f"{att_id}.bin"
        meta_path = self._dir / f"{att_id}.meta.json"
        record = AttachmentRecord(
            id=att_id,
            name=safe_name,
            mime_type=mime_type,
            size_bytes=len(data),
            kind=kind,
            owner_id=owner_id,
        )
        bin_path.write_bytes(data)
        meta_path.write_text(
            json.dumps(
                {
                    "id": record.id,
                    "name": record.name,
                    "mime_type": record.mime_type,
                    "size_bytes": record.size_bytes,
                    "kind": record.kind,
                    "owner_id": record.owner_id,
                    "created_at": datetime.now(timezone.utc).isoformat(),
                },
                indent=2,
            ),
            encoding="utf-8",
        )
        return record

    def _safe_paths(self, attachment_id: str) -> tuple[Path, Path]:
        clean_id = self._validate_id(attachment_id)
        root = self._dir.resolve()
        raw_meta = root / f"{clean_id}.meta.json"
        raw_bin = root / f"{clean_id}.bin"
        if raw_meta.is_symlink() or raw_bin.is_symlink():
            raise UploadValidationError("Invalid attachment symlink.", 403)
        meta_path = raw_meta.resolve()
        bin_path = raw_bin.resolve()
        if not meta_path.is_relative_to(root) or not bin_path.is_relative_to(root):
            raise UploadValidationError("Invalid attachment path.", 400)
        return meta_path, bin_path

    def get(
        self,
        attachment_id: str,
        *,
        owner_id: str | None = None,
    ) -> tuple[AttachmentRecord, bytes] | None:
        meta_path, bin_path = self._safe_paths(attachment_id)
        if not meta_path.exists() or not bin_path.exists():
            return None
        meta = json.loads(meta_path.read_text(encoding="utf-8"))
        # Unattributed legacy files must NEVER default to "guest"
        record_owner = str(meta.get("owner_id") or "legacy")
        if owner_id is not None and record_owner != owner_id:
            raise UploadValidationError(
                "You do not have permission to access this attachment.",
                403,
            )
        record = AttachmentRecord(
            id=str(meta["id"]),
            name=str(meta["name"]),
            mime_type=str(meta["mime_type"]),
            size_bytes=int(meta["size_bytes"]),
            kind=meta["kind"],
            owner_id=record_owner,
        )
        return record, bin_path.read_bytes()

    def get_text_content(
        self,
        attachment_id: str,
        max_chars: int = MAX_TEXT_DECODE_CHARS,
        *,
        owner_id: str | None = None,
    ) -> str | None:
        loaded = self.get(attachment_id, owner_id=owner_id)
        if not loaded:
            return None
        record, raw = loaded
        if record.kind != "text":
            return None
        decoded = raw.decode("utf-8", errors="replace")
        if len(decoded) > max_chars:
            return (
                decoded[:max_chars]
                + f"\n\n[Truncated after {max_chars:,} characters; total size {len(decoded):,} chars]"
            )
        return decoded

    def delete(self, attachment_id: str, *, owner_id: str | None = None) -> bool:
        try:
            meta_path, bin_path = self._safe_paths(attachment_id)
        except UploadValidationError:
            return False
        if not meta_path.exists() and not bin_path.exists():
            return False
        if owner_id is not None and meta_path.exists():
            try:
                meta = json.loads(meta_path.read_text(encoding="utf-8"))
                record_owner = str(meta.get("owner_id") or "legacy")
            except Exception as exc:
                raise UploadValidationError(
                    "Unable to verify attachment ownership.",
                    403,
                ) from exc
            if record_owner != owner_id:
                raise UploadValidationError(
                    "You do not have permission to delete this attachment.",
                    403,
                )
        deleted = False
        for target in (bin_path, meta_path):
            if target.exists():
                target.unlink()
                deleted = True
        return deleted

    def cleanup_unreferenced_for_owner(
        self,
        candidate_ids: Iterable[str],
        referenced_ids: set[str],
        *,
        owner_id: str,
    ) -> int:
        """Delete orphaned attachments belonging strictly to owner_id that are no longer referenced."""
        if not owner_id or owner_id == "legacy":
            return 0
        removed = 0
        for raw_id in set(candidate_ids):
            if not raw_id or raw_id in referenced_ids:
                continue
            try:
                meta_path, bin_path = self._safe_paths(raw_id)
            except UploadValidationError:
                continue
            if not meta_path.exists():
                continue
            try:
                meta = json.loads(meta_path.read_text(encoding="utf-8"))
                record_owner = str(meta.get("owner_id") or "legacy")
            except Exception:
                continue
            if record_owner != owner_id:
                continue
            for target in (bin_path, meta_path):
                if target.exists():
                    target.unlink()
            removed += 1
        return removed
