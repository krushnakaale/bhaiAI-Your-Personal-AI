import React, { useEffect, useRef, useState } from 'react';
import {
  Archive,
  Check,
  ChevronDown,
  Cloud,
  Code2,
  HardDrive,
  Info,
  Menu,
  MessageSquareDashed,
  MoreHorizontal,
  PanelLeftOpen,
  Pencil,
  Pin,
  PinOff,
  Share2,
  SquarePen,
  Trash2,
} from 'lucide-react';
import type { ActiveDrawer } from '@/state/useAppStore';
import type { Conversation, ModelCatalogEntry, SettingsSectionId } from '@/types/bhaiai';

interface TopNavProps {
  sidebarOpen: boolean;
  workspaceOpen: boolean;
  activeConversation: Conversation | null;
  draftModelId: string;
  draftTemporary: boolean;
  models: ModelCatalogEntry[];
  onExpandDesktopSidebar: () => void;
  onOpenMobileSidebar: () => void;
  onNewChat: () => void;
  onSelectModel: (modelId: string) => void;
  onToggleTemporary: () => void;
  onOpenDrawer: (drawer: ActiveDrawer, section?: SettingsSectionId) => void;
  onRenameConversation: (id: string, title: string) => void;
  onTogglePin: (id: string) => void;
  onToggleArchive: (id: string) => void;
  onDeleteConversation: (id: string) => void;
  onToggleWorkspace: () => void;
}

export const TopNav: React.FC<TopNavProps> = ({
  sidebarOpen,
  workspaceOpen,
  activeConversation,
  draftModelId,
  draftTemporary,
  models,
  onExpandDesktopSidebar,
  onOpenMobileSidebar,
  onNewChat,
  onSelectModel,
  onToggleTemporary,
  onOpenDrawer,
  onRenameConversation,
  onTogglePin,
  onToggleArchive,
  onDeleteConversation,
  onToggleWorkspace,
}) => {
  const [modelOpen, setModelOpen] = useState(false);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [titleDraft, setTitleDraft] = useState('');

  const modelPopoverRef = useRef<HTMLDivElement>(null);
  const optionsPopoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const closeOutside = (event: MouseEvent) => {
      if (
        modelPopoverRef.current &&
        !modelPopoverRef.current.contains(event.target as Node)
      ) {
        setModelOpen(false);
      }
      if (
        optionsPopoverRef.current &&
        !optionsPopoverRef.current.contains(event.target as Node)
      ) {
        setOptionsOpen(false);
      }
    };
    document.addEventListener('mousedown', closeOutside);
    return () => document.removeEventListener('mousedown', closeOutside);
  }, []);

  const currentModelId = activeConversation?.modelId ?? draftModelId;
  const currentModel =
    models.find((m) => m.id === currentModelId) ?? models[0];
  const isTemporary = activeConversation ? activeConversation.temporary : draftTemporary;

  return (
    <header
      className="relative z-30 flex h-14 shrink-0 items-center justify-between gap-2 border-b px-3 sm:px-4"
      style={{ borderColor: 'var(--dia-border-subtle)' }}
    >
      {/* Left: Sidebar Toggle + New Chat (when collapsed) + Model Selector */}
      <div className="flex min-w-0 items-center gap-1.5">
        <button
          type="button"
          onClick={onOpenMobileSidebar}
          aria-label="Open navigation menu"
          className="cursor-pointer rounded-[var(--dia-radius-control)] p-2 transition hover:bg-white/10 md:hidden"
          style={{ color: 'var(--dia-text-secondary)' }}
        >
          <Menu size={19} />
        </button>

        {!sidebarOpen && (
          <>
            <button
              type="button"
              onClick={onExpandDesktopSidebar}
              aria-label="Expand sidebar"
              title="Open sidebar"
              className="hidden md:inline-flex cursor-pointer rounded-[var(--dia-radius-control)] p-2 transition hover:bg-white/10"
              style={{ color: 'var(--dia-text-secondary)' }}
            >
              <PanelLeftOpen size={18} />
            </button>
            <button
              type="button"
              onClick={onNewChat}
              aria-label="New chat"
              title="New chat"
              className="hidden md:inline-flex cursor-pointer rounded-[var(--dia-radius-control)] p-2 transition hover:bg-white/10"
              style={{ color: 'var(--dia-text-secondary)' }}
            >
              <SquarePen size={18} />
            </button>
          </>
        )}

        {/* AI Model Selector */}
        <div ref={modelPopoverRef} className="relative">
          <button
            type="button"
            onClick={() => setModelOpen((o) => !o)}
            aria-expanded={modelOpen}
            aria-haspopup="dialog"
            className="flex cursor-pointer items-center gap-2 rounded-[var(--dia-radius-card)] px-2.5 py-1.5 text-sm font-medium transition hover:bg-white/8"
            style={{
              fontFamily: 'var(--font-display)',
              color: 'var(--dia-text-primary)',
            }}
          >
            <span className="max-w-[140px] truncate sm:max-w-[220px]">
              {currentModel?.display_name ?? currentModelId}
            </span>
            <ChevronDown
              size={15}
              style={{ color: 'var(--dia-text-muted)' }}
            />
          </button>

          {modelOpen && (
            <div
              role="dialog"
              aria-label="Select AI model"
              className="dia-glass-panel absolute left-0 top-12 z-50 w-[min(92vw,340px)] rounded-[var(--dia-radius-panel)] p-2.5"
            >
              <div className="mb-2 flex items-center justify-between px-2 pt-1">
                <span
                  className="text-[10px] font-semibold uppercase tracking-widest"
                  style={{ fontFamily: 'var(--font-mono)', color: 'var(--dia-text-dim)' }}
                >
                  AI Models
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setModelOpen(false);
                    onOpenDrawer('settings', 'ai_models');
                  }}
                  className="cursor-pointer text-[11px] underline"
                  style={{ color: 'var(--dia-accent)' }}
                >
                  Configure providers
                </button>
              </div>

              <div className="max-h-72 space-y-1 overflow-y-auto">
                {models.map((model) => {
                  const selected = model.id === currentModelId;
                  return (
                    <button
                      key={model.id}
                      type="button"
                      onClick={() => {
                        onSelectModel(model.id);
                        setModelOpen(false);
                      }}
                      className="flex w-full cursor-pointer items-start gap-2.5 rounded-[var(--dia-radius-card)] border px-3 py-2 text-left transition"
                      style={{
                        borderColor: selected
                          ? 'var(--dia-accent-border)'
                          : 'transparent',
                        background: selected
                          ? 'var(--dia-accent-soft)'
                          : 'transparent',
                      }}
                    >
                      <span
                        className="mt-0.5 w-4 shrink-0"
                        style={{ color: 'var(--dia-accent)' }}
                      >
                        {selected && <Check size={14} />}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-xs font-medium">
                            {model.display_name}
                          </span>
                          {model.locality === 'local' ? (
                            <HardDrive size={11} style={{ color: 'var(--dia-text-muted)' }} />
                          ) : (
                            <Cloud size={11} style={{ color: 'var(--dia-text-dim)' }} />
                          )}
                        </div>
                        <div
                          className="mt-0.5 text-[10px]"
                          style={{ fontFamily: 'var(--font-mono)', color: 'var(--dia-text-dim)' }}
                        >
                          {model.provider_name} · {Math.round(model.context_window / 1000)}k ctx
                        </div>
                      </div>
                      <span
                        className="shrink-0 rounded-full border px-1.5 py-0.5 text-[9px] uppercase"
                        style={{
                          fontFamily: 'var(--font-mono)',
                          borderColor: 'var(--dia-border)',
                          color: 'var(--dia-text-muted)',
                        }}
                      >
                        {model.availability === 'offline' ? 'Offline' : 'Setup Ph3'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Center / Subtle Conversation Title on Desktop */}
      {activeConversation && (
        <div className="hidden lg:flex min-w-0 max-w-xs items-center gap-2">
          <span
            className="truncate text-xs font-medium"
            style={{ color: 'var(--dia-text-muted)' }}
          >
            {activeConversation.title}
          </span>
        </div>
      )}

      {/* Right: Info, Temporary Chat, Share, Options */}
      <div className="flex shrink-0 items-center gap-1">
        <button
          type="button"
          onClick={() => onOpenDrawer('info')}
          aria-label="Conversation information"
          title="Conversation information"
          className="cursor-pointer rounded-[var(--dia-radius-control)] p-2 transition hover:bg-white/10"
          style={{ color: 'var(--dia-text-secondary)' }}
        >
          <Info size={17} />
        </button>

        <button
          type="button"
          onClick={onToggleTemporary}
          aria-pressed={isTemporary}
          aria-label="Temporary chat"
          title={isTemporary ? 'Temporary chat active' : 'Start temporary chat'}
          className="cursor-pointer rounded-[var(--dia-radius-control)] border p-2 transition hover:bg-white/10"
          style={{
            borderColor: isTemporary ? 'var(--dia-accent-border)' : 'transparent',
            background: isTemporary ? 'var(--dia-accent-soft)' : 'transparent',
            color: isTemporary ? 'var(--dia-accent)' : 'var(--dia-text-secondary)',
          }}
        >
          <MessageSquareDashed size={17} />
        </button>

        <button
          type="button"
          onClick={() => onOpenDrawer('share')}
          aria-label="Share conversation"
          title="Share or export conversation"
          className="cursor-pointer rounded-[var(--dia-radius-control)] p-2 transition hover:bg-white/10"
          style={{ color: 'var(--dia-text-secondary)' }}
        >
          <Share2 size={17} />
        </button>

        <div ref={optionsPopoverRef} className="relative">
          <button
            type="button"
            onClick={() => setOptionsOpen((o) => !o)}
            aria-expanded={optionsOpen}
            aria-label="Conversation options"
            title="Conversation options"
            className="cursor-pointer rounded-[var(--dia-radius-control)] p-2 transition hover:bg-white/10"
            style={{ color: 'var(--dia-text-secondary)' }}
          >
            <MoreHorizontal size={17} />
          </button>

          {optionsOpen && (
            <div className="dia-glass-panel absolute right-0 top-11 z-50 w-52 rounded-[var(--dia-radius-card)] p-1.5 text-xs">
              <button
                type="button"
                onClick={() => {
                  onToggleWorkspace();
                  setOptionsOpen(false);
                }}
                className="flex w-full cursor-pointer items-center justify-between rounded-[var(--dia-radius-control)] px-2.5 py-2 transition hover:bg-white/10"
              >
                <span className="flex items-center gap-2">
                  <Code2 size={14} /> Developer Workspace
                </span>
                <span style={{ fontFamily: 'var(--font-mono)', color: 'var(--dia-accent)' }}>
                  {workspaceOpen ? 'Open' : 'Off'}
                </span>
              </button>

              {activeConversation ? (
                <>
                  {renaming ? (
                    <div className="flex items-center gap-1 p-1.5">
                      <input
                        value={titleDraft}
                        onChange={(e) => setTitleDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && titleDraft.trim()) {
                            onRenameConversation(activeConversation.id, titleDraft);
                            setRenaming(false);
                            setOptionsOpen(false);
                          }
                        }}
                        autoFocus
                        aria-label="Conversation title"
                        className="min-w-0 flex-1 rounded border px-2 py-1 text-xs outline-none"
                        style={{
                          borderColor: 'var(--dia-accent-border)',
                          background: 'var(--dia-bg-input)',
                        }}
                      />
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setTitleDraft(activeConversation.title);
                        setRenaming(true);
                      }}
                      className="flex w-full cursor-pointer items-center gap-2 rounded-[var(--dia-radius-control)] px-2.5 py-2 transition hover:bg-white/10"
                    >
                      <Pencil size={14} /> Rename chat
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      onTogglePin(activeConversation.id);
                      setOptionsOpen(false);
                    }}
                    className="flex w-full cursor-pointer items-center gap-2 rounded-[var(--dia-radius-control)] px-2.5 py-2 transition hover:bg-white/10"
                  >
                    {activeConversation.pinned ? <PinOff size={14} /> : <Pin size={14} />}
                    {activeConversation.pinned ? 'Unpin chat' : 'Pin chat'}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      onToggleArchive(activeConversation.id);
                      setOptionsOpen(false);
                    }}
                    className="flex w-full cursor-pointer items-center gap-2 rounded-[var(--dia-radius-control)] px-2.5 py-2 transition hover:bg-white/10"
                  >
                    <Archive size={14} /> Archive chat
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      onDeleteConversation(activeConversation.id);
                      setOptionsOpen(false);
                    }}
                    className="flex w-full cursor-pointer items-center gap-2 rounded-[var(--dia-radius-control)] px-2.5 py-2 text-rose-400 transition hover:bg-rose-500/15"
                  >
                    <Trash2 size={14} /> Delete chat
                  </button>
                </>
              ) : (
                <div
                  className="px-2.5 py-2 text-[11px]"
                  style={{ color: 'var(--dia-text-dim)' }}
                >
                  Send a message to enable per-chat actions.
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </header>
  );
};
