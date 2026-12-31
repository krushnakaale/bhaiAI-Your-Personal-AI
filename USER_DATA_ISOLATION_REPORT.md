# Bhai AI User Data Isolation & Migration Report

## 1. Server-Side Ownership Resolution

Bhai AI **never** trusts any frontend-supplied user ID header or JSON field for authorization. Ownership is resolved on every API request in `backend/app/api/routes.py` (`_owner_id(request)`):

- Valid `bhaiai_krutix_session` cookie (SHA-256 hash matched against non-expired `user_sessions`) -> `f"user:{user.id}"`.
- Missing, invalid, expired, or logged-out cookie -> `"guest"`.

---

## 2. Per-Resource Isolation Matrix

| Resource | Storage / Table | Ownership Enforcement | Cross-User Result |
| :--- | :--- | :--- | :--- |
| **Conversations & Messages** | SQLite `conversations.user_id` + index `(user_id, updated_at)` | `list_all`, `upsert`, `sync_batch`, `delete`, `clear_all` filter strictly by `owner_id` | Empty list on read; `403` on overwrite; `{"deleted": false}` on foreign delete |
| **Personal Memories** | SQLite `memories.user_id` + index `(user_id, updated_at)` | `list_all`, `create`, `update`, `delete`, `clear_all`, `retrieve_for_query` scoped by `owner_id` | Empty list on read/search; `404` on update; `{"deleted": false}` on delete |
| **Authorized Projects** | SQLite `projects.user_id` + index `(user_id, updated_at)` + `data_dir/projects/<owner_segment>/` | `list_projects`, `get_project`, `create_project`, `delete_project`, `tree`, `file`, `preview`, `apply`, `folders`, `archive` scoped by `owner_id`; foreign managed `root_path` rejected | `404` on read/tree/apply/archive; `403` if passing another user's managed workspace path |
| **Uploaded Attachments & Images** | `data_dir/uploads/<id>.bin` & `<id>.meta.json` (`owner_id`) | Verified on `get`, `get_text_content`, `delete`, `chat_stream`, and `generate_image`; missing `owner_id` defaults to `'legacy'` | `403 Forbidden` for guests or other users on `GET`, `DELETE`, and `/api/chat/stream` |
| **Settings & Preferences** | SQLite `settings.user_id` (`key = owner_id`) | `GET/PATCH/POST reset/GET export /api/settings*`, `providers/status`, `images/generate`, `chat/stream` read/write strictly `owner_id`'s row | Completely independent per user; resetting User B's settings preserves User A's settings |
| **Token Usage Records** | SQLite `usage_logs.user_id` + index `(user_id, created_at)` | `record_usage`, `get_usage_stats`, `reset_usage_stats` filtered strictly by `owner_id` | User A sees only User A tokens; User B resetting usage leaves User A intact |
| **Browser Cache (`localStorage`)** | Scoped keys (`bhaiai.conversations.v1:<scope>`, `bhaiai.activeProjectId.v1:<scope>`, `bhaiai.settings.cache.v2:<scope>`) | Re-scoped automatically in `App.tsx` on `ownerScope` change after `authHydrated`; stale in-flight async responses discarded by sequence/scope checks; `/c/<id>` reset if unauthorized | Logging out clears in-memory chats/projects/memories/settings immediately and resets `/c/<id>` back to `/` |

---

## 3. Repeatable Database Migration Strategy (`ensure_schema_migrations`)

Implemented in `backend/app/db/__init__.py` (`ensure_schema_migrations(engine)`), executed automatically and idempotently on every `create_db_session_factory()` startup:

1. Inspects `PRAGMA table_info(<table>)` for all five user-owned tables:
   - `conversations`, `memories`, `projects`, `settings`, `usage_logs`.
2. If any existing table lacks a `user_id` column (pre-isolation schema):
   - Executes `ALTER TABLE <table> ADD COLUMN user_id VARCHAR(160) NOT NULL DEFAULT 'legacy'`.
3. Ensures single-column `ix_<table>_user_id` indexes and composite query indexes (`ix_conversations_user_updated`, `ix_memories_user_updated`, `ix_projects_user_updated`, `ix_usage_logs_user_created`, `ix_user_sessions_expires`) exist via `CREATE INDEX IF NOT EXISTS`.
4. **Data Preservation Guarantee:** Zero existing rows or upload files are dropped, truncated, or shared across future users.

### Legacy Unattributed Record Policy
- Pre-isolation SQLite rows (`conversations`, `memories`, `projects`, `settings` key `'default'`, `usage_logs`) and pre-isolation attachment `.meta.json` files lacking `owner_id` are quarantined under **`user_id = 'legacy'`** (`owner_id = "legacy"` in `UploadStore`).
- Neither `"guest"` nor newly signed-in SSO users can read or mutate `'legacy'` data through HTTP APIs. If the single original local owner wishes to claim pre-isolation SQLite rows after verifying identity, an explicit offline database SQL update replacing `user_id = 'legacy'` with `user_id = 'user:<verified_id>'` is required (deliberately not performed automatically to prevent cross-account leaks).
