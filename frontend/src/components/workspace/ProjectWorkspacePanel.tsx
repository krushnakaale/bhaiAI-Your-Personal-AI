import React, { useState } from 'react';
import {
  Check,
  Download,
  FileCode2,
  Folder,
  FolderOpen,
  FolderPlus,
  Loader2,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '@/services/api';
import { useProjectStore } from '@/state/useProjectStore';
import type { ProjectTemplate } from '@/types/bhaiai';

export const ProjectWorkspacePanel: React.FC = () => {
  const {
    projects,
    activeProjectId,
    workspaceOpen,
    tree,
    treeTruncated,
    selectedContextPaths,
    viewedFilePath,
    viewedFileContent,
    loadingTree,
    projectError,
    previewDiffs,
    diffModalOpen,
    applyingChanges,
    lastApplyResult,
    setWorkspaceOpen,
    clearProjectError,
    selectProject,
    createOrOpenProject,
    unregisterProject,
    refreshTree,
    createFolder,
    toggleContextFile,
    openFile,
    openDiffPreview,
    closeDiffModal,
    approveAndApply,
  } = useProjectStore();

  const [showNewForm, setShowNewForm] = useState(false);
  const [nameInput, setNameInput] = useState('');
  const [pathInput, setPathInput] = useState('');
  const [descInput, setDescInput] = useState('');
  const [template, setTemplate] = useState<ProjectTemplate>('empty');
  const [creating, setCreating] = useState(false);

  const [showWriteForm, setShowWriteForm] = useState(false);
  const [writePath, setWritePath] = useState('');
  const [writeContent, setWriteContent] = useState('');
  const [showFolderForm, setShowFolderForm] = useState(false);
  const [folderPath, setFolderPath] = useState('');

  const activeProject = projects.find((p) => p.id === activeProjectId) ?? null;

  const handleCreateOrOpen = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = nameInput.trim();
    if (!cleanName || creating) return;
    setCreating(true);
    try {
      await createOrOpenProject({
        name: cleanName,
        root_path: pathInput.trim() || undefined,
        description: descInput.trim(),
        starter_template: template,
      });
      setNameInput('');
      setPathInput('');
      setDescInput('');
      setShowNewForm(false);
    } catch {
      /* projectError populated or surfaced */
    } finally {
      setCreating(false);
    }
  };

  return (
    <>
      {workspaceOpen && (
        <aside
          aria-label="Developer Project Workspace"
          className="fixed inset-y-0 right-0 z-40 flex w-full max-w-[400px] flex-col border-l backdrop-blur-2xl lg:static lg:z-20 lg:w-[375px] lg:shrink-0"
          style={{
            background: 'var(--dia-bg-sidebar)',
            borderColor: 'var(--dia-border-subtle)',
            color: 'var(--dia-text-primary)',
          }}
        >
          <div
            className="flex h-14 shrink-0 items-center justify-between border-b px-4"
            style={{ borderColor: 'var(--dia-border-subtle)' }}
          >
            <div className="flex items-center gap-2">
              <FolderOpen size={17} style={{ color: 'var(--dia-accent)' }} />
              <span
                className="text-sm font-semibold"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                Project Workspace
              </span>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setShowNewForm((s) => !s)}
                aria-label="New or open project folder"
                title="Create new project or authorize local folder"
                className="cursor-pointer rounded-[var(--dia-radius-control)] p-1.5 transition hover:bg-white/10"
                style={{ color: 'var(--dia-accent)' }}
              >
                <FolderPlus size={16} />
              </button>
              <button
                type="button"
                onClick={() => setWorkspaceOpen(false)}
                aria-label="Close workspace"
                className="cursor-pointer rounded-[var(--dia-radius-control)] p-1.5 transition hover:bg-white/10"
                style={{ color: 'var(--dia-text-muted)' }}
              >
                <X size={16} />
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-3.5 space-y-3.5">
            {projectError && (
              <div
                role="alert"
                className="flex items-center justify-between gap-2 rounded-[var(--dia-radius-card)] border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200"
              >
                <span>{projectError}</span>
                <button type="button" onClick={clearProjectError} className="underline">
                  Dismiss
                </button>
              </div>
            )}

            {lastApplyResult && lastApplyResult.applied_count > 0 && (
              <div
                role="status"
                className="rounded-[var(--dia-radius-card)] border border-emerald-400/30 bg-emerald-400/10 px-3 py-2 text-xs text-emerald-200"
              >
                Applied {lastApplyResult.applied_count} file change(s)
                {lastApplyResult.backup_dir ? ` · Backup: ${lastApplyResult.backup_dir}` : ''}.
              </div>
            )}

            {(showNewForm || projects.length === 0) && (
              <form
                onSubmit={(e) => void handleCreateOrOpen(e)}
                className="space-y-2.5 rounded-[var(--dia-radius-card)] border p-3"
                style={{
                  borderColor: 'var(--dia-border)',
                  background: 'var(--dia-bg-surface)',
                }}
              >
                <div className="text-xs font-medium">Create Project or Open Local Folder</div>
                <input
                  value={nameInput}
                  onChange={(e) => setNameInput(e.target.value)}
                  placeholder="Project name (e.g. my-api)"
                  aria-label="Project name"
                  required
                  className="w-full rounded-[var(--dia-radius-control)] border px-2.5 py-1.5 text-xs outline-none"
                  style={{
                    borderColor: 'var(--dia-border)',
                    background: 'var(--dia-bg-input)',
                  }}
                />
                <input
                  value={pathInput}
                  onChange={(e) => setPathInput(e.target.value)}
                  placeholder="Optional local folder path (leave blank for managed workspace)"
                  aria-label="Project local path"
                  className="w-full rounded-[var(--dia-radius-control)] border px-2.5 py-1.5 text-xs outline-none"
                  style={{
                    borderColor: 'var(--dia-border)',
                    background: 'var(--dia-bg-input)',
                    fontFamily: 'var(--font-mono)',
                  }}
                />
                <div className="flex items-center gap-2">
                  <select
                    aria-label="Project starter template"
                    value={template}
                    onChange={(e) => setTemplate(e.target.value as ProjectTemplate)}
                    className="flex-1 cursor-pointer rounded-[var(--dia-radius-control)] border px-2 py-1.5 text-xs outline-none"
                    style={{
                      borderColor: 'var(--dia-border)',
                      background: 'var(--dia-bg-input)',
                    }}
                  >
                    <option value="empty" style={{ color: '#0f172a' }}>Empty Folder</option>
                    <option value="python-fastapi" style={{ color: '#0f172a' }}>Python FastAPI Starter</option>
                    <option value="web-app" style={{ color: '#0f172a' }}>Web App (HTML/CSS/JS)</option>
                  </select>
                  <button
                    type="submit"
                    disabled={creating || !nameInput.trim()}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-[var(--dia-radius-control)] px-3 py-1.5 text-xs font-medium text-white disabled:opacity-40"
                    style={{ background: 'var(--dia-gradient-cta)' }}
                  >
                    {creating ? <Loader2 size={12} className="animate-spin" /> : <Plus size={12} />}
                    Create / Open
                  </button>
                </div>
              </form>
            )}

            {projects.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center gap-1.5">
                  <select
                    aria-label="Select active project"
                    value={activeProjectId ?? ''}
                    onChange={(e) => void selectProject(e.target.value || null)}
                    className="min-w-0 flex-1 cursor-pointer rounded-[var(--dia-radius-control)] border px-2.5 py-1.5 text-xs outline-none"
                    style={{
                      borderColor: 'var(--dia-border)',
                      background: 'var(--dia-bg-input)',
                    }}
                  >
                    <option value="" style={{ color: '#0f172a' }}>
                      No project attached to chat
                    </option>
                    {projects.map((p) => (
                      <option key={p.id} value={p.id} style={{ color: '#0f172a' }}>
                        {p.name}
                      </option>
                    ))}
                  </select>

                  {activeProject && (
                    <>
                      <button
                        type="button"
                        onClick={() => void refreshTree()}
                        aria-label="Refresh project files"
                        title="Refresh files"
                        className="cursor-pointer rounded-[var(--dia-radius-control)] border p-1.5 hover:bg-white/10"
                        style={{ borderColor: 'var(--dia-border)' }}
                      >
                        <RefreshCw size={13} className={loadingTree ? 'animate-spin' : ''} />
                      </button>
                      <a
                        href={api.getProjectArchiveUrl(activeProject.id)}
                        download={`${activeProject.name}.zip`}
                        aria-label="Download project ZIP"
                        title="Download source ZIP"
                        className="inline-flex items-center rounded-[var(--dia-radius-control)] border p-1.5 hover:bg-white/10"
                        style={{ borderColor: 'var(--dia-border)' }}
                      >
                        <Download size={13} />
                      </a>
                      <button
                        type="button"
                        onClick={() => void unregisterProject(activeProject.id)}
                        aria-label="Remove project from workspace list"
                        title="Unregister project (keeps files on disk)"
                        className="cursor-pointer rounded-[var(--dia-radius-control)] border border-rose-500/30 bg-rose-500/10 p-1.5 text-rose-300"
                      >
                        <Trash2 size={13} />
                      </button>
                    </>
                  )}
                </div>

                {activeProject && (
                  <p
                    className="truncate text-[10px]"
                    style={{ fontFamily: 'var(--font-mono)', color: 'var(--dia-text-dim)' }}
                    title={activeProject.rootPath}
                  >
                    {activeProject.rootPath}
                  </p>
                )}
              </div>
            )}

            {activeProject && (
              <>
                <div
                  className="rounded-[var(--dia-radius-card)] border"
                  style={{
                    borderColor: 'var(--dia-border)',
                    background: 'var(--dia-bg-surface)',
                  }}
                >
                  <div
                    className="flex items-center justify-between border-b px-3 py-2 text-[11px]"
                    style={{ borderColor: 'var(--dia-border-subtle)' }}
                  >
                    <span className="font-medium">
                      Files ({tree.filter((t) => t.kind === 'file').length}
                      {treeTruncated ? '+' : ''})
                    </span>
                    <div className="flex items-center gap-2.5">
                      <button
                        type="button"
                        onClick={() => {
                          setShowFolderForm((s) => !s);
                          setShowWriteForm(false);
                        }}
                        className="inline-flex cursor-pointer items-center gap-1 text-[11px] hover:underline"
                        style={{ color: 'var(--dia-accent-text)' }}
                      >
                        <FolderPlus size={11} /> New Folder
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setShowWriteForm((s) => !s);
                          setShowFolderForm(false);
                        }}
                        className="inline-flex cursor-pointer items-center gap-1 text-[11px] hover:underline"
                        style={{ color: 'var(--dia-accent-text)' }}
                      >
                        <Plus size={11} /> New File
                      </button>
                    </div>
                  </div>

                  {showFolderForm && (
                    <div
                      className="flex items-center gap-1.5 border-b p-2.5"
                      style={{ borderColor: 'var(--dia-border-subtle)' }}
                    >
                      <input
                        value={folderPath}
                        onChange={(e) => setFolderPath(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && folderPath.trim()) {
                            e.preventDefault();
                            void createFolder(folderPath).then((ok) => {
                              if (ok) {
                                setFolderPath('');
                                setShowFolderForm(false);
                              }
                            });
                          }
                        }}
                        placeholder="Folder path (e.g. src/components)"
                        aria-label="New folder path"
                        className="min-w-0 flex-1 rounded border px-2 py-1 text-xs outline-none"
                        style={{
                          borderColor: 'var(--dia-border)',
                          background: 'var(--dia-bg-input)',
                          fontFamily: 'var(--font-mono)',
                        }}
                      />
                      <button
                        type="button"
                        disabled={!folderPath.trim()}
                        onClick={async () => {
                          const ok = await createFolder(folderPath);
                          if (ok) {
                            setFolderPath('');
                            setShowFolderForm(false);
                          }
                        }}
                        className="cursor-pointer rounded px-2.5 py-1 text-[11px] font-medium text-white disabled:opacity-40"
                        style={{ background: 'var(--dia-gradient-cta)' }}
                      >
                        Create
                      </button>
                    </div>
                  )}

                  {showWriteForm && (
                    <div
                      className="space-y-2 border-b p-2.5"
                      style={{ borderColor: 'var(--dia-border-subtle)' }}
                    >
                      <input
                        value={writePath}
                        onChange={(e) => setWritePath(e.target.value)}
                        placeholder="Relative file path (e.g. src/utils.ts)"
                        aria-label="Workspace file path"
                        className="w-full rounded border px-2 py-1 text-xs outline-none"
                        style={{
                          borderColor: 'var(--dia-border)',
                          background: 'var(--dia-bg-input)',
                          fontFamily: 'var(--font-mono)',
                        }}
                      />
                      <textarea
                        rows={4}
                        value={writeContent}
                        onChange={(e) => setWriteContent(e.target.value)}
                        placeholder="File content…"
                        aria-label="Workspace file content"
                        className="w-full rounded border p-2 text-xs outline-none"
                        style={{
                          borderColor: 'var(--dia-border)',
                          background: 'var(--dia-bg-input)',
                          fontFamily: 'var(--font-mono)',
                        }}
                      />
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setShowWriteForm(false)}
                          className="cursor-pointer rounded border px-2.5 py-1 text-[11px]"
                          style={{ borderColor: 'var(--dia-border)' }}
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={!writePath.trim()}
                          onClick={async () => {
                            await openDiffPreview([
                              { path: writePath.trim(), content: writeContent },
                            ]);
                            setShowWriteForm(false);
                          }}
                          className="cursor-pointer rounded px-2.5 py-1 text-[11px] font-medium text-white disabled:opacity-40"
                          style={{ background: 'var(--dia-gradient-cta)' }}
                        >
                          Preview Diff
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="max-h-56 divide-y overflow-y-auto" style={{ borderColor: 'var(--dia-border-subtle)' }}>
                    {tree.length === 0 ? (
                      <p className="px-3 py-4 text-center text-xs" style={{ color: 'var(--dia-text-dim)' }}>
                        Empty directory. Ask AI to create files or click + New Folder / + New File.
                      </p>
                    ) : (
                      tree.map((entry) => {
                        const inContext = selectedContextPaths.includes(entry.path);
                        const activeFile = viewedFilePath === entry.path;
                        return (
                          <div
                            key={`${entry.kind}:${entry.path}`}
                            className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-xs"
                            style={{
                              background: activeFile ? 'var(--dia-accent-soft)' : 'transparent',
                            }}
                          >
                            {entry.kind === 'dir' ? (
                              <div className="flex min-w-0 items-center gap-2 opacity-75">
                                <Folder size={13} style={{ color: 'var(--dia-accent)' }} />
                                <span
                                  className="truncate text-[11px]"
                                  style={{ fontFamily: 'var(--font-mono)' }}
                                >
                                  {entry.path}/
                                </span>
                              </div>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  onClick={() => void openFile(entry.path)}
                                  className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left hover:underline"
                                >
                                  <FileCode2 size={13} style={{ color: 'var(--dia-text-muted)' }} />
                                  <span
                                    className="truncate text-[11px]"
                                    style={{ fontFamily: 'var(--font-mono)' }}
                                  >
                                    {entry.path}
                                  </span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => toggleContextFile(entry.path)}
                                  title={
                                    inContext
                                      ? 'Remove file from AI prompt context'
                                      : 'Include file in AI prompt context'
                                  }
                                  aria-label={`Include ${entry.path} in AI context`}
                                  className="shrink-0 cursor-pointer rounded border px-1.5 py-0.5 text-[10px]"
                                  style={{
                                    borderColor: inContext
                                      ? 'var(--dia-accent-border)'
                                      : 'var(--dia-border-subtle)',
                                    background: inContext ? 'var(--dia-accent-soft)' : 'transparent',
                                    color: inContext
                                      ? 'var(--dia-accent-text)'
                                      : 'var(--dia-text-dim)',
                                  }}
                                >
                                  {inContext ? 'In Chat' : '+ Chat'}
                                </button>
                              </>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>

                {viewedFilePath && (
                  <div
                    className="rounded-[var(--dia-radius-card)] border"
                    style={{
                      borderColor: 'var(--dia-border)',
                      background: 'var(--dia-bg-input)',
                    }}
                  >
                    <div
                      className="flex items-center justify-between border-b px-3 py-1.5 text-[11px]"
                      style={{ borderColor: 'var(--dia-border-subtle)' }}
                    >
                      <span className="truncate font-medium" style={{ fontFamily: 'var(--font-mono)' }}>
                        {viewedFilePath}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setWritePath(viewedFilePath);
                          setWriteContent(viewedFileContent);
                          setShowWriteForm(true);
                        }}
                        className="cursor-pointer text-[11px] underline"
                        style={{ color: 'var(--dia-accent)' }}
                      >
                        Edit
                      </button>
                    </div>
                    <pre
                      className="max-h-56 overflow-auto p-3 text-[11px] leading-relaxed"
                      style={{ fontFamily: 'var(--font-mono)', color: 'var(--dia-text-secondary)' }}
                    >
                      {viewedFileContent}
                    </pre>
                  </div>
                )}
              </>
            )}
          </div>
        </aside>
      )}

      {diffModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Review and Apply Project Changes"
          onClick={closeDiffModal}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 backdrop-blur-sm"
          style={{ background: 'var(--dia-backdrop-dim)' }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="dia-glass-modal flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-[var(--dia-radius-modal)]"
          >
            <div
              className="flex items-center justify-between border-b px-5 py-4"
              style={{ borderColor: 'var(--dia-border-subtle)' }}
            >
              <div className="flex items-center gap-2.5">
                <ShieldCheck size={18} style={{ color: 'var(--dia-accent)' }} />
                <div>
                  <h2
                    className="text-base font-semibold"
                    style={{ fontFamily: 'var(--font-display)' }}
                  >
                    Review Proposed File Changes
                  </h2>
                  <p className="text-xs" style={{ color: 'var(--dia-text-muted)' }}>
                    {activeProject?.name ?? 'Project'} — Existing files are backed up automatically before writing.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={closeDiffModal}
                aria-label="Close diff preview"
                className="cursor-pointer rounded p-1.5 hover:bg-white/10"
              >
                <X size={17} />
              </button>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto p-5">
              {previewDiffs.map((item) => (
                <div
                  key={item.path}
                  className="overflow-hidden rounded-[var(--dia-radius-card)] border"
                  style={{
                    borderColor: 'var(--dia-border)',
                    background: 'var(--dia-bg-input)',
                  }}
                >
                  <div
                    className="flex items-center justify-between border-b px-3.5 py-2 text-xs"
                    style={{
                      borderColor: 'var(--dia-border-subtle)',
                      background: 'var(--dia-bg-surface)',
                    }}
                  >
                    <span style={{ fontFamily: 'var(--font-mono)' }}>{item.path}</span>
                    <span
                      className={`rounded-full border px-2 py-0.5 text-[10px] uppercase ${
                        item.action === 'create'
                          ? 'border-emerald-400/30 bg-emerald-400/10 text-emerald-300'
                          : item.action === 'update'
                            ? 'border-amber-400/30 bg-amber-400/10 text-amber-300'
                            : 'border-white/15 text-slate-400'
                      }`}
                      style={{ fontFamily: 'var(--font-mono)' }}
                    >
                      {item.action}
                    </span>
                  </div>
                  <pre
                    className="max-h-60 overflow-auto p-3 text-[11px] leading-relaxed"
                    style={{ fontFamily: 'var(--font-mono)' }}
                  >
                    {item.diff
                      ? item.diff.split('\n').map((line, i) => (
                          <div
                            key={i}
                            className={
                              line.startsWith('+') && !line.startsWith('+++')
                                ? 'text-emerald-300'
                                : line.startsWith('-') && !line.startsWith('---')
                                  ? 'text-rose-300'
                                  : 'opacity-75'
                            }
                          >
                            {line}
                          </div>
                        ))
                      : '(No content differences)'}
                  </pre>
                </div>
              ))}
            </div>

            <div
              className="flex items-center justify-end gap-2.5 border-t px-5 py-3.5"
              style={{ borderColor: 'var(--dia-border-subtle)' }}
            >
              <button
                type="button"
                onClick={closeDiffModal}
                className="cursor-pointer rounded-[var(--dia-radius-control)] border px-3.5 py-2 text-xs"
                style={{ borderColor: 'var(--dia-border)' }}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={
                  applyingChanges ||
                  previewDiffs.every((d) => d.action === 'unchanged')
                }
                onClick={() => void approveAndApply()}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-[var(--dia-radius-control)] px-4 py-2 text-xs font-medium text-white disabled:opacity-40"
                style={{ background: 'var(--dia-gradient-cta)' }}
              >
                {applyingChanges ? (
                  <Loader2 size={13} className="animate-spin" />
                ) : (
                  <Check size={13} />
                )}
                Approve & Apply Changes
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
