import React, { useState } from 'react';
import {
  CheckSquare,
  FileCode2,
  FolderTree,
  GitBranch,
  GitCompare,
  PanelRightClose,
  ScrollText,
  Terminal,
} from 'lucide-react';

interface WorkspaceDrawerProps {
  widthPx: number;
  activeProjectName: string | null;
  onResizeWidth: (width: number) => void;
  onClose: () => void;
}

type WorkspaceTab = 'explorer' | 'editor' | 'terminal' | 'git' | 'diff' | 'tasks' | 'logs';

const TABS: Array<{ id: WorkspaceTab; label: string; icon: typeof FolderTree; phase: string }> = [
  { id: 'explorer', label: 'Files', icon: FolderTree, phase: 'Phase 05' },
  { id: 'editor', label: 'Editor', icon: FileCode2, phase: 'Phase 05 (Monaco)' },
  { id: 'terminal', label: 'Terminal', icon: Terminal, phase: 'Phase 06 (xterm.js)' },
  { id: 'git', label: 'Git', icon: GitBranch, phase: 'Phase 08' },
  { id: 'diff', label: 'Diff', icon: GitCompare, phase: 'Phase 05' },
  { id: 'tasks', label: 'Tasks', icon: CheckSquare, phase: 'Phase 07' },
  { id: 'logs', label: 'Logs', icon: ScrollText, phase: 'Phase 06' },
];

export const WorkspaceDrawer: React.FC<WorkspaceDrawerProps> = ({
  widthPx,
  activeProjectName,
  onResizeWidth,
  onClose,
}) => {
  const [tab, setTab] = useState<WorkspaceTab>('explorer');

  const startResize = (event: React.MouseEvent) => {
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = widthPx;
    const onMove = (moveEvent: MouseEvent) => {
      onResizeWidth(startWidth + (startX - moveEvent.clientX));
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const activeTabInfo = TABS.find((t) => t.id === tab) ?? TABS[0];

  return (
    <aside
      aria-label="Developer Workspace"
      style={{
        width: `${widthPx}px`,
        background: 'var(--dia-bg-sidebar)',
        borderColor: 'var(--dia-border-subtle)',
      }}
      className="relative hidden lg:flex h-full shrink-0 flex-col border-l backdrop-blur-2xl"
    >
      {/* Left Resize Grip */}
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize workspace"
        onMouseDown={startResize}
        className="absolute inset-y-0 -left-1 w-2 cursor-col-resize hover:bg-cyan-400/30"
      />

      {/* Header */}
      <div
        className="flex h-14 items-center justify-between border-b px-4"
        style={{ borderColor: 'var(--dia-border-subtle)' }}
      >
        <div>
          <div
            className="text-sm font-semibold"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            Developer Workspace
          </div>
          <div
            className="text-[10px]"
            style={{ fontFamily: 'var(--font-mono)', color: 'var(--dia-text-muted)' }}
          >
            {activeProjectName ? `Project: ${activeProjectName}` : 'No project attached'}
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close Developer Workspace"
          title="Close workspace"
          className="cursor-pointer rounded-[var(--dia-radius-control)] p-2 transition hover:bg-white/10"
          style={{ color: 'var(--dia-text-muted)' }}
        >
          <PanelRightClose size={18} />
        </button>
      </div>

      {/* Tab Strip */}
      <div
        className="flex gap-1 overflow-x-auto border-b px-3 py-2"
        style={{ borderColor: 'var(--dia-border-subtle)' }}
      >
        {TABS.map((item) => {
          const Icon = item.icon;
          const active = item.id === tab;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-[var(--dia-radius-control)] border px-2.5 py-1.5 text-[11px] transition"
              style={{
                borderColor: active ? 'var(--dia-accent-border)' : 'transparent',
                background: active ? 'var(--dia-accent-soft)' : 'transparent',
                color: active ? 'var(--dia-accent-text)' : 'var(--dia-text-muted)',
              }}
            >
              <Icon size={13} />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {/* Honest Phase 02 Workspace Shell */}
      <div className="flex flex-1 flex-col items-center justify-center p-6 text-center">
        <div
          className="mb-3 rounded-[var(--dia-radius-card)] border p-3"
          style={{
            borderColor: 'var(--dia-border)',
            background: 'var(--dia-bg-surface)',
            color: 'var(--dia-accent)',
          }}
        >
          <activeTabInfo.icon size={22} />
        </div>
        <h3
          className="text-sm font-semibold"
          style={{ fontFamily: 'var(--font-display)' }}
        >
          {activeTabInfo.label} Panel Ready
        </h3>
        <p
          className="mt-1.5 max-w-xs text-xs leading-relaxed"
          style={{ color: 'var(--dia-text-muted)' }}
        >
          This collapsible workspace stays hidden during normal chat and binds to{' '}
          <span style={{ fontFamily: 'var(--font-mono)', color: 'var(--dia-text-secondary)' }}>
            {activeTabInfo.phase}
          </span>
          .
        </p>
      </div>
    </aside>
  );
};
