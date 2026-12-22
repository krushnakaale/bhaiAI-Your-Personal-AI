# bhaiAI Security Principles

1. **No Secrets in Frontend:** API credentials never touch frontend code, `localStorage`, or unredacted logs. Settings endpoints return only boolean configuration flags (`configured: true/false`).
2. **OS Credential Store (Phase 03+):** Provider API keys and GitHub tokens are stored via Windows Credential Manager (`keyring`) or DPAPI-encrypted user storage under `%APPDATA%\bhaiAI`.
3. **Localhost Binding:** The local backend binds exclusively to `127.0.0.1`.
4. **Workspace Isolation (Phase 05–06):** File and terminal operations canonicalize paths and block traversal outside the active project root.
5. **Untrusted External Content:** Text read from external files, websites, repositories, or tool outputs is treated strictly as untrusted data and cannot override user permissions or approval gates.
6. **Explicit Approval for Destructive Actions:** Pushing to remotes, deleting files/branches, installing dependencies, and executing high-risk commands require explicit user confirmation.
