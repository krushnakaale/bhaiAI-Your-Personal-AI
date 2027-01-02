"""Authorized local project workspace repository with strict path isolation and diff/backup support."""

from __future__ import annotations

from datetime import datetime, timezone
import difflib
import io
import os
from pathlib import Path, PurePosixPath
import re
import threading
import uuid
import zipfile

from sqlalchemy import desc, select
from sqlalchemy.orm import Session, sessionmaker

from app.db import ProjectRecord
from app.schemas.chat import (
    ProjectApplyResponse,
    ProjectCreateRequest,
    ProjectFileDiff,
    ProjectFileProposal,
    ProjectFileResponse,
    ProjectFolderResponse,
    ProjectItem,
    ProjectTreeEntry,
)

_IGNORED_DIRS = frozenset(
    {
        ".git",
        ".venv",
        "venv",
        "node_modules",
        "__pycache__",
        ".pytest_cache",
        ".bhaiai-backups",
        "dist",
        ".vite",
    }
)

_BLOCKED_FILENAMES = frozenset(
    {
        ".env",
        ".vault.key",
        "credentials.dpapi.json",
        "credentials.local.json",
        "bhaiai.db",
        ".npmrc",
        ".pypirc",
        ".netrc",
        ".git-credentials",
        "id_rsa",
        "id_dsa",
        "id_ecdsa",
        "id_ed25519",
    }
)

_BLOCKED_EXTENSIONS = frozenset({".pem", ".key", ".p12", ".pfx", ".keystore"})

_STARTER_TEMPLATES: dict[str, dict[str, str]] = {
    "python-fastapi": {
        "README.md": "# {name}\n\n{description}\n",
        "requirements.txt": "fastapi>=0.115.0\nuvicorn>=0.34.0\n",
        "app/main.py": (
            '"""FastAPI service entrypoint."""\n\n'
            "from fastapi import FastAPI\n\n"
            'app = FastAPI(title="{name}")\n\n\n'
            '@app.get("/health")\n'
            "def health() -> dict[str, str]:\n"
            '    return {{"status": "ok"}}\n'
        ),
    },
    "web-app": {
        "README.md": "# {name}\n\n{description}\n",
        "index.html": (
            "<!doctype html>\n"
            '<html lang="en">\n'
            "  <head>\n"
            '    <meta charset="UTF-8" />\n'
            "    <title>{name}</title>\n"
            '    <link rel="stylesheet" href="styles.css" />\n'
            "  </head>\n"
            "  <body>\n"
            "    <main>\n"
            "      <h1>{name}</h1>\n"
            "      <p>{description}</p>\n"
            "    </main>\n"
            '    <script src="app.js"></script>\n'
            "  </body>\n"
            "</html>\n"
        ),
        "styles.css": (
            ":root {{\n"
            "  font-family: system-ui, sans-serif;\n"
            "  background: #0f172a;\n"
            "  color: #f8fafc;\n"
            "}}\n"
            "main {{\n"
            "  max-width: 720px;\n"
            "  margin: 4rem auto;\n"
            "  padding: 2rem;\n"
            "}}\n"
        ),
        "app.js": 'console.log("{name} initialized");\n',
    },
}


class ProjectWorkspaceError(Exception):
    def __init__(self, message: str, status_code: int = 400) -> None:
        super().__init__(message)
        self.status_code = status_code


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _slugify(name: str) -> str:
    cleaned = re.sub(r"[^a-zA-Z0-9_-]+", "-", name.strip().lower()).strip("-_")
    return cleaned[:48] or f"project-{uuid.uuid4().hex[:6]}"


def _is_blocked_name(part: str) -> bool:
    lower = part.lower()
    if lower in _BLOCKED_FILENAMES or lower in _IGNORED_DIRS:
        return True
    if lower.startswith(".env.") and lower != ".env.example":
        return True
    if any(lower.endswith(ext) for ext in _BLOCKED_EXTENSIONS):
        return True
    return False


def _resolve_safe_project_path(root: Path, rel_path: str) -> tuple[str, Path]:
    """Validate and resolve rel_path strictly inside authorized project root."""
    normalized = rel_path.replace("\\", "/").strip().lstrip("/")
    if not normalized:
        raise ProjectWorkspaceError("File path cannot be empty.", 400)

    pure = PurePosixPath(normalized)
    if pure.is_absolute() or any(part in ("", ".", "..") for part in pure.parts):
        raise ProjectWorkspaceError(f"Unsafe relative path: '{rel_path}'.", 400)

    for part in pure.parts:
        if _is_blocked_name(part):
            raise ProjectWorkspaceError(
                f"Access to protected/ignored path segment '{part}' is restricted.",
                403,
            )

    root_resolved = root.resolve()
    curr = root_resolved
    for part in pure.parts:
        curr = curr / part
        if curr.is_symlink():
            raise ProjectWorkspaceError(
                f"Symlink segment '{part}' is blocked inside project workspace.",
                403,
            )

    target = (root_resolved / Path(*pure.parts)).resolve()
    if not target.is_relative_to(root_resolved) or target == root_resolved:
        raise ProjectWorkspaceError(f"Path '{rel_path}' escapes project root.", 403)

    return pure.as_posix(), target


def _to_item(row: ProjectRecord) -> ProjectItem:
    return ProjectItem(
        id=row.id,
        name=row.name,
        rootPath=row.root_path,
        description=row.description,
        exists=Path(row.root_path).is_dir(),
        createdAt=row.created_at,
        updatedAt=row.updated_at,
    )


def _owner_folder_segment(owner_id: str) -> str:
    clean = re.sub(r"[^a-zA-Z0-9_-]+", "_", (owner_id or "guest").strip())
    return clean[:80] or "guest"


class ProjectsRepository:
    """Manages authorized project folders and safe diff-gated file operations."""

    def __init__(self, data_dir: Path, session_factory: sessionmaker[Session]) -> None:
        self._projects_base = data_dir / "projects"
        self._projects_base.mkdir(parents=True, exist_ok=True)
        self._session_factory = session_factory
        self._lock = threading.RLock()

    def list_projects(self, owner_id: str = "guest") -> list[ProjectItem]:
        with self._lock:
            with self._session_factory() as session:
                rows = session.scalars(
                    select(ProjectRecord)
                    .where(ProjectRecord.user_id == owner_id)
                    .order_by(desc(ProjectRecord.updated_at))
                ).all()
                return [_to_item(r) for r in rows]

    def get_project(self, project_id: str, owner_id: str = "guest") -> ProjectItem:
        with self._lock:
            with self._session_factory() as session:
                row = session.get(ProjectRecord, project_id)
                if row is None or row.user_id != owner_id:
                    raise ProjectWorkspaceError("Project workspace not found.", 404)
                return _to_item(row)

    def create_project(self, payload: ProjectCreateRequest, owner_id: str = "guest") -> ProjectItem:
        clean_name = payload.name.strip()
        if not clean_name:
            raise ProjectWorkspaceError("Project name cannot be empty.", 400)

        owner_managed_base = (self._projects_base / _owner_folder_segment(owner_id)).resolve()
        managed_root = self._projects_base.resolve()

        if payload.root_path and payload.root_path.strip():
            raw_root = payload.root_path.strip().strip('"').strip("'").strip()
            if not raw_root:
                raise ProjectWorkspaceError("Project folder path cannot be empty.", 400)
            try:
                target_root = Path(raw_root).expanduser().resolve()
            except OSError as exc:
                raise ProjectWorkspaceError(f"Invalid folder path '{raw_root}': {exc}", 400) from exc
            if target_root == managed_root or (
                target_root.is_relative_to(managed_root)
                and not target_root.is_relative_to(owner_managed_base)
            ):
                raise ProjectWorkspaceError(
                    "Access to another user's managed workspace directory is forbidden.",
                    403,
                )
        else:
            owner_managed_base.mkdir(parents=True, exist_ok=True)
            slug = _slugify(clean_name)
            candidate = (owner_managed_base / slug).resolve()
            if candidate.exists():
                candidate = (owner_managed_base / f"{slug}-{uuid.uuid4().hex[:4]}").resolve()
            target_root = candidate

        if target_root.exists() and not target_root.is_dir():
            raise ProjectWorkspaceError("Target workspace path is a file, not a directory.", 400)

        if not target_root.exists():
            if not payload.create_if_missing:
                raise ProjectWorkspaceError(f"Directory does not exist: {target_root}", 404)
            try:
                target_root.mkdir(parents=True, exist_ok=True)
            except OSError as exc:
                raise ProjectWorkspaceError(
                    f"Could not create directory '{target_root}': {exc}",
                    400,
                ) from exc

        root_str = str(target_root)
        now = _now_iso()

        with self._lock:
            with self._session_factory() as session:
                existing = session.scalar(
                    select(ProjectRecord).where(
                        ProjectRecord.user_id == owner_id,
                        ProjectRecord.root_path == root_str,
                    )
                )
                if existing is not None:
                    existing.name = clean_name
                    existing.description = payload.description.strip()
                    existing.updated_at = now
                    session.commit()
                    return _to_item(existing)

                template_files = _STARTER_TEMPLATES.get(payload.starter_template, {})
                if template_files and not any(target_root.iterdir()):
                    desc_text = payload.description.strip() or "Built with bhaiAI"
                    for rel, tpl in template_files.items():
                        _, dest = _resolve_safe_project_path(target_root, rel)
                        dest.parent.mkdir(parents=True, exist_ok=True)
                        dest.write_text(
                            tpl.format(name=clean_name, description=desc_text),
                            encoding="utf-8",
                        )

                record = ProjectRecord(
                    id=f"proj_{uuid.uuid4().hex[:10]}",
                    user_id=owner_id,
                    name=clean_name,
                    root_path=root_str,
                    description=payload.description.strip(),
                    created_at=now,
                    updated_at=now,
                )
                session.add(record)
                session.commit()
                return _to_item(record)

    def delete_project(self, project_id: str, owner_id: str = "guest") -> bool:
        with self._lock:
            with self._session_factory() as session:
                row = session.get(ProjectRecord, project_id)
                if row is None or row.user_id != owner_id:
                    return False
                session.delete(row)
                session.commit()
                return True

    def create_folder(
        self,
        project_id: str,
        rel_path: str,
        owner_id: str = "guest",
    ) -> ProjectFolderResponse:
        project = self.get_project(project_id, owner_id=owner_id)
        root = Path(project.rootPath)
        if not root.is_dir():
            raise ProjectWorkspaceError("Project root directory missing on disk.", 404)
        clean_rel, target = _resolve_safe_project_path(root, rel_path)
        if target.exists() and not target.is_dir():
            raise ProjectWorkspaceError(
                f"A file already exists at '{clean_rel}'.",
                400,
            )
        try:
            target.mkdir(parents=True, exist_ok=True)
        except OSError as exc:
            raise ProjectWorkspaceError(
                f"Could not create folder '{clean_rel}': {exc}",
                400,
            ) from exc
        return ProjectFolderResponse(ok=True, path=clean_rel)

    def list_tree(
        self,
        project_id: str,
        max_entries: int = 300,
        owner_id: str = "guest",
    ) -> tuple[ProjectItem, list[ProjectTreeEntry], bool]:
        project = self.get_project(project_id, owner_id=owner_id)
        root = Path(project.rootPath)
        if not root.is_dir():
            raise ProjectWorkspaceError(
                f"Workspace directory no longer exists on disk: {root}",
                404,
            )

        entries: list[ProjectTreeEntry] = []
        truncated = False
        root_resolved = root.resolve()

        for current_dir, dirnames, filenames in os.walk(root_resolved):
            dirnames[:] = sorted(
                d for d in dirnames if not _is_blocked_name(d)
            )
            rel_parent = Path(current_dir).resolve().relative_to(root_resolved)
            for dname in dirnames:
                rel = (rel_parent / dname).as_posix() if rel_parent != Path(".") else dname
                entries.append(ProjectTreeEntry(path=rel, name=dname, kind="dir", size_bytes=0))
                if len(entries) >= max_entries:
                    truncated = True
                    return project, entries, truncated

            for fname in sorted(filenames):
                if _is_blocked_name(fname):
                    continue
                fpath = Path(current_dir) / fname
                if not fpath.is_file():
                    continue
                rel = (rel_parent / fname).as_posix() if rel_parent != Path(".") else fname
                try:
                    size = fpath.stat().st_size
                except OSError:
                    size = 0
                entries.append(
                    ProjectTreeEntry(path=rel, name=fname, kind="file", size_bytes=size)
                )
                if len(entries) >= max_entries:
                    truncated = True
                    return project, entries, truncated

        return project, entries, truncated

    def read_file(
        self,
        project_id: str,
        rel_path: str,
        max_bytes: int = 180_000,
        owner_id: str = "guest",
    ) -> ProjectFileResponse:
        project = self.get_project(project_id, owner_id=owner_id)
        root = Path(project.rootPath)
        clean_rel, target = _resolve_safe_project_path(root, rel_path)
        if not target.is_file():
            raise ProjectWorkspaceError(f"File not found: '{clean_rel}'.", 404)

        raw = target.read_bytes()
        if b"\x00" in raw[:4096]:
            raise ProjectWorkspaceError(
                f"File '{clean_rel}' appears to be binary and cannot be edited as text.",
                415,
            )
        truncated = len(raw) > max_bytes
        text = raw[:max_bytes].decode("utf-8", errors="replace")
        return ProjectFileResponse(
            path=clean_rel,
            content=text,
            size_bytes=len(raw),
            truncated=truncated,
        )

    def preview_changes(
        self,
        project_id: str,
        changes: list[ProjectFileProposal],
        owner_id: str = "guest",
    ) -> list[ProjectFileDiff]:
        project = self.get_project(project_id, owner_id=owner_id)
        root = Path(project.rootPath)
        if not root.is_dir():
            raise ProjectWorkspaceError("Project root directory missing on disk.", 404)

        results: list[ProjectFileDiff] = []
        for change in changes:
            clean_rel, target = _resolve_safe_project_path(root, change.path)
            if target.exists() and not target.is_file():
                raise ProjectWorkspaceError(f"Target path '{clean_rel}' is a directory.", 400)

            new_text = change.content
            if target.exists():
                old_raw = target.read_bytes()
                if b"\x00" in old_raw[:4096]:
                    raise ProjectWorkspaceError(
                        f"Refusing to overwrite binary file '{clean_rel}'.",
                        415,
                    )
                old_text = old_raw.decode("utf-8", errors="replace")
                action = "unchanged" if old_text == new_text else "update"
            else:
                old_text = ""
                action = "create"

            diff_lines = difflib.unified_diff(
                old_text.splitlines(keepends=True),
                new_text.splitlines(keepends=True),
                fromfile=f"a/{clean_rel}",
                tofile=f"b/{clean_rel}",
            )
            results.append(
                ProjectFileDiff(
                    path=clean_rel,
                    action=action,
                    diff="".join(diff_lines),
                    size_bytes=len(new_text.encode("utf-8")),
                )
            )
        return results

    def apply_changes(
        self,
        project_id: str,
        changes: list[ProjectFileProposal],
        owner_id: str = "guest",
    ) -> ProjectApplyResponse:
        project = self.get_project(project_id, owner_id=owner_id)
        root = Path(project.rootPath)
        previews = self.preview_changes(project_id, changes, owner_id=owner_id)

        backup_root_rel: str | None = None
        stamp = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S")
        applied_count = 0

        for change, diff_item in zip(changes, previews):
            if diff_item.action == "unchanged":
                continue
            clean_rel, target = _resolve_safe_project_path(root, change.path)
            if target.exists():
                backup_dir = root.resolve() / ".bhaiai-backups" / stamp
                backup_file = backup_dir / Path(clean_rel)
                backup_file.parent.mkdir(parents=True, exist_ok=True)
                backup_file.write_bytes(target.read_bytes())
                backup_root_rel = f".bhaiai-backups/{stamp}"

            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_text(change.content, encoding="utf-8")
            applied_count += 1

        with self._lock:
            with self._session_factory() as session:
                row = session.get(ProjectRecord, project_id)
                if row is not None:
                    row.updated_at = _now_iso()
                    session.commit()

        return ProjectApplyResponse(
            ok=True,
            applied_count=applied_count,
            backup_dir=backup_root_rel,
            results=previews,
        )

    def build_context_snippet(
        self,
        project_id: str,
        selected_paths: list[str] | None = None,
        max_total_chars: int = 18_000,
        owner_id: str = "guest",
    ) -> str:
        project, entries, truncated = self.list_tree(project_id, max_entries=200, owner_id=owner_id)
        tree_lines = [
            f"- [{e.kind}] {e.path}" for e in entries[:120]
        ]
        parts: list[str] = [
            f"Project: {project.name} ({project.rootPath})",
        ]
        if project.description:
            parts.append(f"Description: {project.description}")
        if tree_lines:
            suffix = "\n... (tree truncated)" if truncated or len(entries) > 120 else ""
            parts.append("Workspace Tree:\n" + "\n".join(tree_lines) + suffix)

        remaining = max_total_chars
        for rel in selected_paths or []:
            if remaining <= 200:
                break
            try:
                loaded = self.read_file(
                    project_id,
                    rel,
                    max_bytes=min(remaining, 12_000),
                    owner_id=owner_id,
                )
                snippet = loaded.content[:remaining]
                remaining -= len(snippet)
                parts.append(f"File `{loaded.path}`:\n```\n{snippet}\n```")
            except ProjectWorkspaceError:
                continue

        return "\n\n".join(parts)

    def build_zip_archive(self, project_id: str, owner_id: str = "guest") -> tuple[str, bytes]:
        project, entries, _ = self.list_tree(project_id, max_entries=500, owner_id=owner_id)
        root_resolved = Path(project.rootPath).resolve()
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
            for entry in entries:
                if entry.kind != "file":
                    continue
                _, fpath = _resolve_safe_project_path(root_resolved, entry.path)
                if fpath.is_file():
                    zf.write(fpath, arcname=entry.path)
        return f"{_slugify(project.name)}.zip", buf.getvalue()
