import React, { useMemo, useState } from 'react';
import {
  ArchiveRestore,
  Bot,
  Check,
  Copy,
  Download,
  FileText,
  FolderKanban,
  Images,
  Info,
  Plus,
  Search,
  Share2,
  Trash2,
  X,
} from 'lucide-react';
import type { ActiveDrawer } from '@/state/useAppStore';
import type {
  AttachmentItem,
  Conversation,
  MessageNode,
  ProjectWorkspace,
} from '@/types/bhaiai';

interface FeatureDrawersProps {
  drawer: Exclude<ActiveDrawer, null | 'settings'>;
  conversations: Conversation[];
  activeConversation: Conversation | null;
  activeMessages: MessageNode[];
  projects: ProjectWorkspace[];
  activeProjectId: string | null;
  onClose: () => void;
  onSelectConversation: (id: string) => void;
  onUnarchiveConversation: (id: string) => void;
  onCreateProject: (name: string, path: string, description: string) => void;
  onSelectProject: (id: string | null) => void;
  onDeleteProject: (id: string) => void;
}

const PLANNED_AGENTS = [
  { name: 'Planning Agent', role: 'Breaks goals into verified implementation plans' },
  { name: 'Coding Agent', role: 'Generates and refactors workspace source files' },
  { name: 'Debugging Agent', role: 'Diagnoses runtime, build, and stack trace issues' },
  { name: 'Testing Agent', role: 'Runs Pytest, Vitest, and Playwright suites' },
  { name: 'Research Agent', role: 'Performs cited web & documentation synthesis' },
  { name: 'Documentation Agent', role: 'Maintains READMEs, architecture docs & reports' },
  { name: 'GitHub Agent', role: 'Prepares commits, diffs, PRs & issue workflows' },
  { name: 'UI/UX Agent', role: 'Audits layout, DIA theme tokens & responsiveness' },
  { name: 'Security Review Agent', role: 'Scans inputs, boundaries, and secret leaks' },
  { name: 'Automation Agent', role: 'Runs permissioned local development workflows' },
  { name: 'Project Management Agent', role: 'Tracks tasks, milestones, and approval gates' },
];

const ModalShell: React.FC<{
  title: string;
  subtitle?: string;
  icon: React.ReactNode;
  onClose: () => void;
  children: React.ReactNode;
}> = ({ title, subtitle, icon, onClose, children }) => (
  <div
    role="dialog"
    aria-modal="true"
    aria-label={title}
    onClick={onClose}
    className="fixed inset-0 z-50 flex items-center justify-center p-4 backdrop-blur-sm"
    style={{ background: 'var(--dia-backdrop-dim)' }}
  >
    <div
      onClick={(e) => e.stopPropagation()}
      className="dia-glass-modal flex max-h-[84vh] w-full max-w-2xl flex-col overflow-hidden rounded-[var(--dia-radius-modal)]"
    >
      <div
        className="flex items-center justify-between border-b px-5 py-4"
        style={{ borderColor: 'var(--dia-border-subtle)' }}
      >
        <div className="flex items-center gap-3">
          <div
            className="rounded-[var(--dia-radius-card)] border p-2"
            style={{
              borderColor: 'var(--dia-accent-border)',
              background: 'var(--dia-accent-soft)',
              color: 'var(--dia-accent)',
            }}
          >
            {icon}
          </div>
          <div>
            <h2
              className="text-base font-semibold"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              {title}
            </h2>
            {subtitle && (
              <p className="text-xs" style={{ color: 'var(--dia-text-muted)' }}>
                {subtitle}
              </p>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={`Close ${title}`}
          className="cursor-pointer rounded-[var(--dia-radius-control)] p-2 transition hover:bg-white/10"
          style={{ color: 'var(--dia-text-muted)' }}
        >
          <X size={18} />
        </button>
      </div>
      <div className="flex-1 overflow-y-auto p-5">{children}</div>
    </div>
  </div>
);

export const FeatureDrawers: React.FC<FeatureDrawersProps> = ({
  drawer,
  conversations,
  activeConversation,
  activeMessages,
  projects,
  activeProjectId,
  onClose,
  onSelectConversation,
  onUnarchiveConversation,
  onCreateProject,
  onSelectProject,
  onDeleteProject,
}) => {
  const [query, setQuery] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const [projName, setProjName] = useState('');
  const [projPath, setProjPath] = useState('');
  const [projDesc, setProjDesc] = useState('');
  const [copiedShare, setCopiedShare] = useState(false);

  const searchResults = useMemo(() => {
    const q = query.trim().toLowerCase();
    return conversations
      .filter((c) => (showArchived ? c.archived : !c.archived))
      .filter((c) => {
        if (!q) return true;
        if (c.title.toLowerCase().includes(q)) return true;
        return Object.values(c.nodes).some((n) => n.content.toLowerCase().includes(q));
      })
      .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  }, [conversations, query, showArchived]);

  const libraryItems = useMemo(() => {
    const items: Array<{ convTitle: string; attachment: AttachmentItem }> = [];
    for (const conv of conversations) {
      for (const node of Object.values(conv.nodes)) {
        for (const att of node.attachments ?? []) {
          items.push({ convTitle: conv.title, attachment: att });
        }
      }
    }
    return items;
  }, [conversations]);

  if (drawer === 'search') {
    return (
      <ModalShell
        title="Search Chats"
        subtitle="Filter conversation titles, messages, or archived threads"
        icon={<Search size={18} />}
        onClose={onClose}
      >
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search conversations…"
              autoFocus
              aria-label="Search conversations"
              className="min-w-0 flex-1 rounded-[var(--dia-radius-card)] border px-3.5 py-2.5 text-sm outline-none"
              style={{
                borderColor: 'var(--dia-border)',
                background: 'var(--dia-bg-input)',
              }}
            />
            <button
              type="button"
              onClick={() => setShowArchived((s) => !s)}
              className="cursor-pointer rounded-[var(--dia-radius-card)] border px-3 py-2.5 text-xs transition"
              style={{
                borderColor: showArchived
                  ? 'var(--dia-accent-border)'
                  : 'var(--dia-border)',
                background: showArchived ? 'var(--dia-accent-soft)' : 'var(--dia-bg-surface)',
                color: showArchived ? 'var(--dia-accent-text)' : 'var(--dia-text-secondary)',
              }}
            >
              {showArchived ? 'Showing Archived' : 'Active Chats'}
            </button>
          </div>

          {searchResults.length === 0 ? (
            <p className="py-8 text-center text-sm" style={{ color: 'var(--dia-text-muted)' }}>
              No matching {showArchived ? 'archived ' : ''}conversations found.
            </p>
          ) : (
            <div className="space-y-2">
              {searchResults.map((conv) => (
                <div
                  key={conv.id}
                  className="flex items-center justify-between gap-3 rounded-[var(--dia-radius-card)] border p-3 transition hover:bg-white/5"
                  style={{ borderColor: 'var(--dia-border-subtle)' }}
                >
                  <button
                    type="button"
                    onClick={() => {
                      if (conv.archived) onUnarchiveConversation(conv.id);
                      onSelectConversation(conv.id);
                      onClose();
                    }}
                    className="min-w-0 flex-1 cursor-pointer text-left"
                  >
                    <div className="truncate text-sm font-medium">{conv.title}</div>
                    <div
                      className="mt-0.5 text-[11px]"
                      style={{ fontFamily: 'var(--font-mono)', color: 'var(--dia-text-dim)' }}
                    >
                      {Object.keys(conv.nodes).length} messages · {conv.modelId}
                    </div>
                  </button>
                  {conv.archived && (
                    <button
                      type="button"
                      onClick={() => onUnarchiveConversation(conv.id)}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-[var(--dia-radius-control)] border px-2.5 py-1 text-xs"
                      style={{
                        borderColor: 'var(--dia-border)',
                        color: 'var(--dia-accent-text)',
                      }}
                    >
                      <ArchiveRestore size={13} /> Restore
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </ModalShell>
    );
  }

  if (drawer === 'library') {
    return (
      <ModalShell
        title="Library"
        subtitle="Images and files attached across your conversations"
        icon={<Images size={18} />}
        onClose={onClose}
      >
        {libraryItems.length === 0 ? (
          <div className="py-10 text-center space-y-2">
            <p className="text-sm font-medium">No files or images in your library yet</p>
            <p className="text-xs" style={{ color: 'var(--dia-text-muted)' }}>
              Attach images or files in the chat composer to inspect them here.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {libraryItems.map(({ convTitle, attachment }) => (
              <div
                key={attachment.id}
                className="flex items-center gap-3 rounded-[var(--dia-radius-card)] border p-3"
                style={{
                  borderColor: 'var(--dia-border)',
                  background: 'var(--dia-bg-surface)',
                }}
              >
                {attachment.kind === 'image' && attachment.previewUrl ? (
                  <img
                    src={attachment.previewUrl}
                    alt={attachment.name}
                    className="h-14 w-14 rounded-lg object-cover shrink-0"
                  />
                ) : (
                  <div
                    className="flex h-14 w-14 shrink-0 items-center justify-center rounded-lg border"
                    style={{ borderColor: 'var(--dia-border-subtle)' }}
                  >
                    <FileText size={20} style={{ color: 'var(--dia-accent)' }} />
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <div className="truncate text-xs font-medium">{attachment.name}</div>
                  <div
                    className="mt-0.5 truncate text-[11px]"
                    style={{ color: 'var(--dia-text-muted)' }}
                  >
                    From: {convTitle}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </ModalShell>
    );
  }

  if (drawer === 'projects') {
    return (
      <ModalShell
        title="Projects"
        subtitle="Create or bind isolated project workspaces (full file/terminal control arrives in Phase 05–06)"
        icon={<FolderKanban size={18} />}
        onClose={onClose}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!projName.trim()) return;
            onCreateProject(projName, projPath, projDesc);
            setProjName('');
            setProjPath('');
            setProjDesc('');
          }}
          className="mb-5 space-y-2.5 rounded-[var(--dia-radius-card)] border p-3.5"
          style={{
            borderColor: 'var(--dia-border)',
            background: 'var(--dia-bg-surface)',
          }}
        >
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <input
              value={projName}
              onChange={(e) => setProjName(e.target.value)}
              placeholder="Project name (e.g. Portfolio API)"
              aria-label="Project name"
              className="rounded-[var(--dia-radius-control)] border px-3 py-2 text-xs outline-none"
              style={{ borderColor: 'var(--dia-border)', background: 'var(--dia-bg-input)' }}
            />
            <input
              value={projPath}
              onChange={(e) => setProjPath(e.target.value)}
              placeholder="Local path (optional)"
              aria-label="Project path"
              className="rounded-[var(--dia-radius-control)] border px-3 py-2 text-xs outline-none"
              style={{
                borderColor: 'var(--dia-border)',
                background: 'var(--dia-bg-input)',
                fontFamily: 'var(--font-mono)',
              }}
            />
          </div>
          <div className="flex gap-2">
            <input
              value={projDesc}
              onChange={(e) => setProjDesc(e.target.value)}
              placeholder="Short description or tech stack…"
              aria-label="Project description"
              className="min-w-0 flex-1 rounded-[var(--dia-radius-control)] border px-3 py-2 text-xs outline-none"
              style={{ borderColor: 'var(--dia-border)', background: 'var(--dia-bg-input)' }}
            />
            <button
              type="submit"
              disabled={!projName.trim()}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-[var(--dia-radius-control)] px-3.5 py-2 text-xs font-medium text-white disabled:opacity-40"
              style={{ background: 'var(--dia-gradient-cta)' }}
            >
              <Plus size={14} /> Add Project
            </button>
          </div>
        </form>

        {projects.length === 0 ? (
          <p className="py-4 text-center text-xs" style={{ color: 'var(--dia-text-muted)' }}>
            No projects added yet. Create one above to scope conversations to a project.
          </p>
        ) : (
          <div className="space-y-2">
            {projects.map((proj) => {
              const selected = proj.id === activeProjectId;
              return (
                <div
                  key={proj.id}
                  className="flex items-center justify-between gap-3 rounded-[var(--dia-radius-card)] border p-3"
                  style={{
                    borderColor: selected ? 'var(--dia-accent-border)' : 'var(--dia-border-subtle)',
                    background: selected ? 'var(--dia-accent-soft)' : 'var(--dia-bg-surface)',
                  }}
                >
                  <button
                    type="button"
                    onClick={() => onSelectProject(selected ? null : proj.id)}
                    className="min-w-0 flex-1 cursor-pointer text-left"
                  >
                    <div className="text-sm font-medium">{proj.name}</div>
                    <div
                      className="truncate text-[11px]"
                      style={{ fontFamily: 'var(--font-mono)', color: 'var(--dia-text-muted)' }}
                    >
                      {proj.path}
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteProject(proj.id)}
                    aria-label={`Delete project ${proj.name}`}
                    className="cursor-pointer rounded-md p-1.5 text-rose-400 hover:bg-rose-500/15"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </ModalShell>
    );
  }

  if (drawer === 'agents') {
    return (
      <ModalShell
        title="AI Agents Roster"
        subtitle="Multi-agent LangGraph orchestrator activates in Phase 07 (all agents currently standby)"
        icon={<Bot size={18} />}
        onClose={onClose}
      >
        <div className="space-y-2">
          {PLANNED_AGENTS.map((agent) => (
            <div
              key={agent.name}
              className="flex items-center justify-between gap-3 rounded-[var(--dia-radius-card)] border p-3"
              style={{
                borderColor: 'var(--dia-border-subtle)',
                background: 'var(--dia-bg-surface)',
              }}
            >
              <div>
                <div className="text-xs font-semibold">{agent.name}</div>
                <div className="text-[11px]" style={{ color: 'var(--dia-text-muted)' }}>
                  {agent.role}
                </div>
              </div>
              <span
                className="shrink-0 rounded-full border px-2.5 py-0.5 text-[10px] uppercase"
                style={{
                  fontFamily: 'var(--font-mono)',
                  borderColor: 'var(--dia-border)',
                  color: 'var(--dia-text-dim)',
                }}
              >
                Standby · Ph 07
              </span>
            </div>
          ))}
        </div>
      </ModalShell>
    );
  }

  if (drawer === 'share') {
    const markdownExport = activeConversation
      ? [
          `# ${activeConversation.title}`,
          `Model: ${activeConversation.modelId} | Mode: ${activeConversation.mode}`,
          '',
          ...activeMessages.map(
            (m) => `### ${m.role === 'user' ? 'User' : 'bhaiAI'}\n\n${m.content}`,
          ),
        ].join('\n\n')
      : '';

    const downloadBlob = (content: string, filename: string, mime: string) => {
      const url = URL.createObjectURL(new Blob([content], { type: mime }));
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    };

    return (
      <ModalShell
        title="Share & Export Conversation"
        subtitle="Export local conversation snapshots as Markdown or JSON"
        icon={<Share2 size={18} />}
        onClose={onClose}
      >
        {!activeConversation ? (
          <p className="py-6 text-center text-sm" style={{ color: 'var(--dia-text-muted)' }}>
            Start a conversation first to copy or export it.
          </p>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(markdownExport);
                  setCopiedShare(true);
                  window.setTimeout(() => setCopiedShare(false), 1600);
                }}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-[var(--dia-radius-card)] px-3.5 py-2 text-xs font-medium text-white"
                style={{ background: 'var(--dia-gradient-cta)' }}
              >
                {copiedShare ? <Check size={14} /> : <Copy size={14} />}
                {copiedShare ? 'Copied Markdown' : 'Copy Markdown'}
              </button>

              <button
                type="button"
                onClick={() =>
                  downloadBlob(
                    markdownExport,
                    `${activeConversation.id}.md`,
                    'text/markdown',
                  )
                }
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-[var(--dia-radius-card)] border px-3.5 py-2 text-xs"
                style={{
                  borderColor: 'var(--dia-border)',
                  background: 'var(--dia-bg-surface)',
                }}
              >
                <Download size={14} /> Download .md
              </button>

              <button
                type="button"
                onClick={() =>
                  downloadBlob(
                    JSON.stringify(activeConversation, null, 2),
                    `${activeConversation.id}.json`,
                    'application/json',
                  )
                }
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-[var(--dia-radius-card)] border px-3.5 py-2 text-xs"
                style={{
                  borderColor: 'var(--dia-border)',
                  background: 'var(--dia-bg-surface)',
                }}
              >
                <Download size={14} /> Download .json
              </button>
            </div>
          </div>
        )}
      </ModalShell>
    );
  }

  return (
    <ModalShell
      title="Conversation Information"
      subtitle="Active session metadata"
      icon={<Info size={18} />}
      onClose={onClose}
    >
      {!activeConversation ? (
        <p className="py-6 text-center text-sm" style={{ color: 'var(--dia-text-muted)' }}>
          Ready for a new conversation. Select a model or mode and send a message.
        </p>
      ) : (
        <dl className="divide-y rounded-[var(--dia-radius-card)] border text-xs" style={{ borderColor: 'var(--dia-border)' }}>
          {[
            ['Title', activeConversation.title],
            ['Model', activeConversation.modelId],
            ['Intelligence Mode', activeConversation.mode],
            ['Visible Messages', String(activeMessages.length)],
            ['Total Tree Nodes', String(Object.keys(activeConversation.nodes).length)],
            ['Temporary Chat', activeConversation.temporary ? 'Yes (not persisted)' : 'No'],
            ['Pinned', activeConversation.pinned ? 'Yes' : 'No'],
          ].map(([label, value]) => (
            <div
              key={label}
              className="flex items-center justify-between gap-4 px-4 py-3"
              style={{ borderColor: 'var(--dia-border-subtle)' }}
            >
              <dt style={{ color: 'var(--dia-text-muted)' }}>{label}</dt>
              <dd style={{ fontFamily: 'var(--font-mono)' }}>{value}</dd>
            </div>
          ))}
        </dl>
      )}
    </ModalShell>
  );
};
