import React, { useMemo, useState } from 'react';
import {
  Archive,
  Bot,
  Check,
  Code2,
  FolderKanban,
  Images,
  MoreHorizontal,
  PanelLeftClose,
  Pencil,
  Pin,
  PinOff,
  Search,
  Settings,
  SquarePen,
  Trash2,
  X,
} from 'lucide-react';
import { BrandLogo } from '@/components/common/BrandLogo';
import type { ActiveDrawer } from '@/state/useAppStore';
import type { Conversation, SettingsSectionId } from '@/types/bhaiai';

interface SidebarProps {
  conversations: Conversation[];
  activeConversationId: string | null;
  sidebarOpen: boolean;
  mobileSidebarOpen: boolean;
  workspaceOpen: boolean;
  activeProjectName: string | null;
  libraryCount: number;
  displayName: string;
  preferredRole: string;
  onCollapseDesktop: () => void;
  onCloseMobile: () => void;
  onNewChat: () => void;
  onSelectConversation: (id: string) => void;
  onRenameConversation: (id: string, title: string) => void;
  onTogglePin: (id: string) => void;
  onToggleArchive: (id: string) => void;
  onDeleteConversation: (id: string) => void;
  onOpenDrawer: (drawer: ActiveDrawer, section?: SettingsSectionId) => void;
  onToggleWorkspace: () => void;
}

function groupConversationsByTime(items: Conversation[]): Array<{
  label: string;
  items: Conversation[];
}> {
  const now = Date.now();
  const oneDay = 24 * 60 * 60 * 1000;
  const sevenDays = 7 * oneDay;

  const today: Conversation[] = [];
  const week: Conversation[] = [];
  const earlier: Conversation[] = [];

  for (const conv of items) {
    const age = now - Date.parse(conv.updatedAt);
    if (age <= oneDay) today.push(conv);
    else if (age <= sevenDays) week.push(conv);
    else earlier.push(conv);
  }

  return [
    { label: 'Today', items: today },
    { label: 'Previous 7 Days', items: week },
    { label: 'Earlier', items: earlier },
  ].filter((g) => g.items.length > 0);
}

const ConversationRow: React.FC<{
  conv: Conversation;
  active: boolean;
  onSelect: () => void;
  onRename: (title: string) => void;
  onTogglePin: () => void;
  onToggleArchive: () => void;
  onDelete: () => void;
}> = ({
  conv,
  active,
  onSelect,
  onRename,
  onTogglePin,
  onToggleArchive,
  onDelete,
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [draftTitle, setDraftTitle] = useState(conv.title);

  const commitRename = () => {
    if (draftTitle.trim()) onRename(draftTitle);
    setRenaming(false);
    setMenuOpen(false);
  };

  return (
    <div className="relative group">
      {renaming ? (
        <div
          className="flex items-center gap-1 rounded-[var(--dia-radius-control)] border px-2 py-1"
          style={{
            borderColor: 'var(--dia-accent-border)',
            background: 'var(--dia-bg-input)',
          }}
        >
          <input
            value={draftTitle}
            onChange={(e) => setDraftTitle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commitRename();
              if (e.key === 'Escape') {
                setDraftTitle(conv.title);
                setRenaming(false);
              }
            }}
            autoFocus
            aria-label="Rename conversation"
            className="min-w-0 flex-1 bg-transparent text-xs outline-none"
            style={{ color: 'var(--dia-text-primary)' }}
          />
          <button
            type="button"
            onClick={commitRename}
            aria-label="Confirm rename"
            className="cursor-pointer p-1"
            style={{ color: 'var(--dia-accent)' }}
          >
            <Check size={13} />
          </button>
          <button
            type="button"
            onClick={() => {
              setDraftTitle(conv.title);
              setRenaming(false);
            }}
            aria-label="Cancel rename"
            className="cursor-pointer p-1"
            style={{ color: 'var(--dia-text-muted)' }}
          >
            <X size={13} />
          </button>
        </div>
      ) : (
        <div
          className="flex items-center rounded-[var(--dia-radius-control)] transition"
          style={{
            background: active ? 'var(--dia-bg-surface-hover)' : 'transparent',
          }}
        >
          <button
            type="button"
            onClick={onSelect}
            className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 px-2.5 py-2 text-left text-[13px]"
            style={{
              color: active ? 'var(--dia-text-primary)' : 'var(--dia-text-secondary)',
            }}
          >
            {conv.pinned && (
              <Pin
                size={12}
                className="shrink-0"
                style={{ color: 'var(--dia-accent)' }}
              />
            )}
            <span className="truncate">{conv.title}</span>
          </button>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setMenuOpen((prev) => !prev);
            }}
            aria-label={`Conversation options for ${conv.title}`}
            className="mr-1 cursor-pointer rounded-md p-1 opacity-70 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 transition hover:bg-white/10"
            style={{ color: 'var(--dia-text-muted)' }}
          >
            <MoreHorizontal size={14} />
          </button>
        </div>
      )}

      {menuOpen && !renaming && (
        <div
          className="dia-glass-panel absolute right-1 top-9 z-40 w-40 rounded-[var(--dia-radius-card)] p-1.5 text-xs"
          onMouseLeave={() => setMenuOpen(false)}
        >
          <button
            type="button"
            onClick={() => {
              setDraftTitle(conv.title);
              setRenaming(true);
              setMenuOpen(false);
            }}
            className="flex w-full cursor-pointer items-center gap-2 rounded-[var(--dia-radius-control)] px-2.5 py-1.5 text-left transition hover:bg-white/10"
          >
            <Pencil size={13} /> Rename
          </button>
          <button
            type="button"
            onClick={() => {
              onTogglePin();
              setMenuOpen(false);
            }}
            className="flex w-full cursor-pointer items-center gap-2 rounded-[var(--dia-radius-control)] px-2.5 py-1.5 text-left transition hover:bg-white/10"
          >
            {conv.pinned ? <PinOff size={13} /> : <Pin size={13} />}
            {conv.pinned ? 'Unpin' : 'Pin'}
          </button>
          <button
            type="button"
            onClick={() => {
              onToggleArchive();
              setMenuOpen(false);
            }}
            className="flex w-full cursor-pointer items-center gap-2 rounded-[var(--dia-radius-control)] px-2.5 py-1.5 text-left transition hover:bg-white/10"
          >
            <Archive size={13} /> Archive
          </button>
          <button
            type="button"
            onClick={() => {
              onDelete();
              setMenuOpen(false);
            }}
            className="flex w-full cursor-pointer items-center gap-2 rounded-[var(--dia-radius-control)] px-2.5 py-1.5 text-left text-rose-400 transition hover:bg-rose-500/15"
          >
            <Trash2 size={13} /> Delete
          </button>
        </div>
      )}
    </div>
  );
};

export const Sidebar: React.FC<SidebarProps> = ({
  conversations,
  activeConversationId,
  sidebarOpen,
  mobileSidebarOpen,
  workspaceOpen,
  activeProjectName,
  libraryCount,
  displayName,
  preferredRole,
  onCollapseDesktop,
  onCloseMobile,
  onNewChat,
  onSelectConversation,
  onRenameConversation,
  onTogglePin,
  onToggleArchive,
  onDeleteConversation,
  onOpenDrawer,
  onToggleWorkspace,
}) => {
  const visibleConversations = useMemo(
    () =>
      conversations
        .filter((c) => !c.archived && !c.temporary)
        .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)),
    [conversations],
  );

  const pinned = useMemo(
    () => visibleConversations.filter((c) => c.pinned),
    [visibleConversations],
  );

  const recentGroups = useMemo(
    () => groupConversationsByTime(visibleConversations.filter((c) => !c.pinned)),
    [visibleConversations],
  );

  const initials = useMemo(() => {
    const parts = displayName.trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return 'KK';
    return parts
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase() ?? '')
      .join('');
  }, [displayName]);

  const navContent = (
    <div
      className="flex h-full w-[264px] flex-col border-r backdrop-blur-2xl select-none"
      style={{
        background: 'var(--dia-bg-sidebar)',
        borderColor: 'var(--dia-border-subtle)',
      }}
    >
      {/* Brand + Collapse */}
      <div className="flex items-center justify-between px-3.5 pt-3.5 pb-2">
        <button
          type="button"
          onClick={onNewChat}
          className="flex cursor-pointer items-center gap-2.5 rounded-[var(--dia-radius-control)] px-1.5 py-1 transition hover:bg-white/5"
        >
          <BrandLogo size={26} />
          <div className="text-left">
            <div
              className="text-sm font-semibold leading-none tracking-wide"
              style={{ fontFamily: 'var(--font-display)', color: 'var(--dia-text-primary)' }}
            >
              bhaiAI
            </div>
            <div
              className="mt-0.5 text-[10px] leading-none"
              style={{ fontFamily: 'var(--font-mono)', color: 'var(--dia-text-dim)' }}
            >
              v0.1.0
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={mobileSidebarOpen ? onCloseMobile : onCollapseDesktop}
          aria-label="Collapse sidebar"
          title="Collapse sidebar"
          className="cursor-pointer rounded-[var(--dia-radius-control)] p-2 transition hover:bg-white/10"
          style={{ color: 'var(--dia-text-muted)' }}
        >
          {mobileSidebarOpen ? <X size={18} /> : <PanelLeftClose size={18} />}
        </button>
      </div>

      {/* Primary ChatGPT-Style Navigation */}
      <div className="space-y-0.5 px-2.5 py-1.5">
        <button
          type="button"
          onClick={onNewChat}
          className="flex w-full cursor-pointer items-center justify-between rounded-[var(--dia-radius-control)] px-2.5 py-2 text-[13px] font-medium transition hover:bg-white/8"
          style={{ color: 'var(--dia-text-primary)' }}
        >
          <span className="flex items-center gap-2.5">
            <SquarePen size={16} style={{ color: 'var(--dia-accent)' }} />
            <span>New Chat</span>
          </span>
          <kbd
            className="hidden text-[10px] opacity-60 sm:inline"
            style={{ fontFamily: 'var(--font-mono)' }}
          >
            Ctrl+Shift+O
          </kbd>
        </button>

        <button
          type="button"
          onClick={() => onOpenDrawer('search')}
          className="flex w-full cursor-pointer items-center justify-between rounded-[var(--dia-radius-control)] px-2.5 py-2 text-[13px] transition hover:bg-white/8"
          style={{ color: 'var(--dia-text-secondary)' }}
        >
          <span className="flex items-center gap-2.5">
            <Search size={16} />
            <span>Search Chats</span>
          </span>
          <kbd
            className="hidden text-[10px] opacity-60 sm:inline"
            style={{ fontFamily: 'var(--font-mono)' }}
          >
            Ctrl+K
          </kbd>
        </button>

        <button
          type="button"
          onClick={() => onOpenDrawer('library')}
          className="flex w-full cursor-pointer items-center justify-between rounded-[var(--dia-radius-control)] px-2.5 py-2 text-[13px] transition hover:bg-white/8"
          style={{ color: 'var(--dia-text-secondary)' }}
        >
          <span className="flex items-center gap-2.5">
            <Images size={16} />
            <span>Library</span>
          </span>
          {libraryCount > 0 && (
            <span
              className="rounded-full px-1.5 py-0.5 text-[10px]"
              style={{
                background: 'var(--dia-bg-surface)',
                fontFamily: 'var(--font-mono)',
                color: 'var(--dia-text-muted)',
              }}
            >
              {libraryCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => onOpenDrawer('projects')}
          className="flex w-full cursor-pointer items-center justify-between rounded-[var(--dia-radius-control)] px-2.5 py-2 text-[13px] transition hover:bg-white/8"
          style={{ color: 'var(--dia-text-secondary)' }}
        >
          <span className="flex min-w-0 items-center gap-2.5">
            <FolderKanban size={16} />
            <span className="truncate">Projects</span>
          </span>
          {activeProjectName && (
            <span
              className="max-w-[82px] truncate rounded-full px-2 py-0.5 text-[10px]"
              style={{
                background: 'var(--dia-accent-soft)',
                color: 'var(--dia-accent-text)',
                fontFamily: 'var(--font-mono)',
              }}
            >
              {activeProjectName}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => onOpenDrawer('agents')}
          className="flex w-full cursor-pointer items-center gap-2.5 rounded-[var(--dia-radius-control)] px-2.5 py-2 text-[13px] transition hover:bg-white/8"
          style={{ color: 'var(--dia-text-secondary)' }}
        >
          <Bot size={16} />
          <span>AI Agents</span>
        </button>

        <button
          type="button"
          onClick={onToggleWorkspace}
          aria-pressed={workspaceOpen}
          className="flex w-full cursor-pointer items-center justify-between rounded-[var(--dia-radius-control)] px-2.5 py-2 text-[13px] transition hover:bg-white/8"
          style={{
            background: workspaceOpen ? 'var(--dia-accent-soft)' : 'transparent',
            color: workspaceOpen ? 'var(--dia-accent-text)' : 'var(--dia-text-secondary)',
          }}
        >
          <span className="flex items-center gap-2.5">
            <Code2 size={16} />
            <span>Developer Workspace</span>
          </span>
          <span
            className="text-[10px]"
            style={{ fontFamily: 'var(--font-mono)' }}
          >
            {workspaceOpen ? 'ON' : ''}
          </span>
        </button>
      </div>

      {/* Pinned + Recent + History */}
      <div className="mt-2 flex-1 min-h-0 overflow-y-auto px-2.5 pb-4 space-y-4">
        {pinned.length > 0 && (
          <div>
            <div
              className="px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-widest"
              style={{ fontFamily: 'var(--font-mono)', color: 'var(--dia-text-dim)' }}
            >
              Pinned
            </div>
            <div className="space-y-0.5">
              {pinned.map((conv) => (
                <ConversationRow
                  key={conv.id}
                  conv={conv}
                  active={conv.id === activeConversationId}
                  onSelect={() => onSelectConversation(conv.id)}
                  onRename={(title) => onRenameConversation(conv.id, title)}
                  onTogglePin={() => onTogglePin(conv.id)}
                  onToggleArchive={() => onToggleArchive(conv.id)}
                  onDelete={() => onDeleteConversation(conv.id)}
                />
              ))}
            </div>
          </div>
        )}

        {recentGroups.length > 0 ? (
          recentGroups.map((group) => (
            <div key={group.label}>
              <div
                className="px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-widest"
                style={{ fontFamily: 'var(--font-mono)', color: 'var(--dia-text-dim)' }}
              >
                {group.label}
              </div>
              <div className="space-y-0.5">
                {group.items.map((conv) => (
                  <ConversationRow
                    key={conv.id}
                    conv={conv}
                    active={conv.id === activeConversationId}
                    onSelect={() => onSelectConversation(conv.id)}
                    onRename={(title) => onRenameConversation(conv.id, title)}
                    onTogglePin={() => onTogglePin(conv.id)}
                    onToggleArchive={() => onToggleArchive(conv.id)}
                    onDelete={() => onDeleteConversation(conv.id)}
                  />
                ))}
              </div>
            </div>
          ))
        ) : (
          pinned.length === 0 && (
            <p
              className="px-2.5 pt-3 text-xs leading-relaxed"
              style={{ color: 'var(--dia-text-dim)' }}
            >
              Your recent conversations will appear here as you start chatting.
            </p>
          )
        )}
      </div>

      {/* Bottom Profile + Settings */}
      <div
        className="border-t p-2.5 space-y-1"
        style={{ borderColor: 'var(--dia-border-subtle)' }}
      >
        <button
          type="button"
          onClick={() => onOpenDrawer('settings', 'personalization')}
          className="flex w-full cursor-pointer items-center gap-2.5 rounded-[var(--dia-radius-control)] px-2 py-2 text-left transition hover:bg-white/8"
        >
          <div
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold text-white"
            style={{ background: 'var(--dia-gradient-cta)' }}
          >
            {initials}
          </div>
          <div className="min-w-0 flex-1">
            <div
              className="truncate text-xs font-medium"
              style={{ color: 'var(--dia-text-primary)' }}
            >
              {displayName || 'Krushna Kale'}
            </div>
            <div
              className="truncate text-[10px]"
              style={{ color: 'var(--dia-text-dim)' }}
            >
              {preferredRole || 'Personal Workspace'}
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onOpenDrawer('settings', 'general')}
          className="flex w-full cursor-pointer items-center gap-2.5 rounded-[var(--dia-radius-control)] px-2.5 py-2 text-[13px] transition hover:bg-white/8"
          style={{ color: 'var(--dia-text-secondary)' }}
        >
          <Settings size={16} />
          <span>Settings</span>
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Collapsible Rail */}
      <aside
        aria-label="Conversation sidebar"
        className={`hidden md:block shrink-0 transition-all duration-200 overflow-hidden ${
          sidebarOpen ? 'w-[264px]' : 'w-0'
        }`}
      >
        {sidebarOpen && navContent}
      </aside>

      {/* Mobile Overlay Drawer */}
      {mobileSidebarOpen && (
        <div
          className="fixed inset-0 z-50 flex md:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Navigation menu"
        >
          <div
            onClick={onCloseMobile}
            className="fixed inset-0 backdrop-blur-sm"
            style={{ background: 'var(--dia-backdrop-dim)' }}
          />
          <div className="relative z-10 h-full">{navContent}</div>
        </div>
      )}
    </>
  );
};
