import React, { useMemo, useState } from 'react';
import { textExport } from '@/components/chat/textExport';
import {
  ArchiveRestore,
  Check,
  Copy,
  Download,
  Info,
  Mic,
  MicOff,
  Search,
  Share2,
  X,
} from 'lucide-react';
import { useVoiceInput } from '@/hooks/useVoiceInput';
import type { ActiveDrawer } from '@/state/useAppStore';
import type { Conversation, MessageNode, VoiceLanguage } from '@/types/bhaiai';

interface FeatureDrawersProps {
  drawer: Exclude<ActiveDrawer, null | 'settings'>;
  conversations: Conversation[];
  activeConversation: Conversation | null;
  activeMessages: MessageNode[];
  voiceLanguage?: VoiceLanguage;
  onClose: () => void;
  onSelectConversation: (id: string) => void;
  onUnarchiveConversation: (id: string) => void;
}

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
            <h2 className="text-base font-semibold" style={{ fontFamily: 'var(--font-display)' }}>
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
  voiceLanguage = 'en-IN',
  onClose,
  onSelectConversation,
  onUnarchiveConversation,
}) => {
  const [query, setQuery] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const [copiedShare, setCopiedShare] = useState(false);

  const searchVoice = useVoiceInput({
    language: voiceLanguage,
    onTranscriptChange: (next) => setQuery(next),
  });

  const searchResults = useMemo(() => {
    const q = query.trim().toLowerCase();
    return conversations
      .filter((c) => (showArchived ? c.archived : !c.archived))
      .filter((c) => {
        if (!q) return true;
        if (c.title.toLowerCase().includes(q)) return true;
        return Object.values(c.nodes).some(
          (n) =>
            n.content.toLowerCase().includes(q) ||
            Boolean(n.attachments?.some((att) => att.name.toLowerCase().includes(q))),
        );
      })
      .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  }, [conversations, query, showArchived]);

  if (drawer === 'search') {
    return (
      <ModalShell
        title="Search Chats"
        subtitle="Filter active or archived conversations"
        icon={<Search size={18} />}
        onClose={onClose}
      >
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search conversations or attached files…"
              autoFocus
              aria-label="Search conversations"
              className="min-w-0 flex-1 rounded-[var(--dia-radius-card)] border px-3.5 py-2.5 text-sm outline-none"
              style={{
                borderColor: 'var(--dia-border)',
                background: 'var(--dia-bg-input)',
              }}
            />
            {searchVoice.speechSupported && (
              <button
                type="button"
                onClick={() => searchVoice.toggleListening(query)}
                aria-label={searchVoice.isListening ? 'Stop voice search' : 'Voice search chats'}
                aria-pressed={searchVoice.isListening}
                title={searchVoice.isListening ? 'Stop voice search' : 'Speak to search chats'}
                className={`cursor-pointer rounded-[var(--dia-radius-card)] border p-2.5 transition ${
                  searchVoice.isListening
                    ? 'border-rose-400/50 bg-rose-500/20 text-rose-300'
                    : 'hover:bg-white/10'
                }`}
                style={
                  searchVoice.isListening
                    ? undefined
                    : {
                        borderColor: 'var(--dia-border)',
                        background: 'var(--dia-bg-surface)',
                        color: 'var(--dia-text-secondary)',
                      }
                }
              >
                {searchVoice.isListening ? <MicOff size={16} /> : <Mic size={16} />}
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowArchived((s) => !s)}
              className="cursor-pointer rounded-[var(--dia-radius-card)] border px-3 py-2.5 text-xs transition"
              style={{
                borderColor: showArchived ? 'var(--dia-accent-border)' : 'var(--dia-border)',
                background: showArchived ? 'var(--dia-accent-soft)' : 'var(--dia-bg-surface)',
                color: showArchived ? 'var(--dia-accent-text)' : 'var(--dia-text-secondary)',
              }}
            >
              {showArchived ? 'Showing Archived' : 'Active Chats'}
            </button>
          </div>

          {searchVoice.error && (
            <p className="text-xs text-rose-300">{searchVoice.error}</p>
          )}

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
                      {Object.keys(conv.nodes).length} messages · {conv.providerId}/{conv.modelId}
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

  if (drawer === 'share') {
    const markdownExport = activeConversation
      ? [
          `# ${activeConversation.title}`,
          `Provider: ${activeConversation.providerId} | Model: ${activeConversation.modelId}`,
          '',
          ...activeMessages.map((m) => {
            const sourceLines =
              m.sources && m.sources.length > 0
                ? `\n\n**Sources:**\n${m.sources.map((s) => `- [${s.title}](${s.url})`).join('\n')}`
                : '';
            return `### ${m.role === 'user' ? 'User' : 'bhaiAI'}\n\n${m.content}${sourceLines}`;
          }),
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
        title="Export Conversation"
        subtitle="Copy Markdown or download a local snapshot"
        icon={<Share2 size={18} />}
        onClose={onClose}
      >
        {!activeConversation ? (
          <p className="py-6 text-center text-sm" style={{ color: 'var(--dia-text-muted)' }}>
            Start a conversation first to export it.
          </p>
        ) : (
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
                downloadBlob(markdownExport, `${activeConversation.id}.md`, 'text/markdown')
              }
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-[var(--dia-radius-card)] border px-3.5 py-2 text-xs"
              style={{ borderColor: 'var(--dia-border)', background: 'var(--dia-bg-surface)' }}
            >
              <Download size={14} /> Download .md
            </button>

            <button
              type="button"
              onClick={() =>
                downloadBlob(
                  textExport(activeConversation.title, activeMessages),
                  `${activeConversation.id}.txt`,
                  'text/plain;charset=utf-8',
                )
              }
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-[var(--dia-radius-card)] border px-3.5 py-2 text-xs"
              style={{ borderColor: 'var(--dia-border)', background: 'var(--dia-bg-surface)' }}
            >
              <Download size={14} /> Download .txt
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
              style={{ borderColor: 'var(--dia-border)', background: 'var(--dia-bg-surface)' }}
            >
              <Download size={14} /> Download .json
            </button>
          </div>
        )}
      </ModalShell>
    );
  }

  return (
    <ModalShell
      title="Conversation Information"
      subtitle="Active chat session details"
      icon={<Info size={18} />}
      onClose={onClose}
    >
      {!activeConversation ? (
        <p className="py-6 text-center text-sm" style={{ color: 'var(--dia-text-muted)' }}>
          Send a message to inspect active session metadata.
        </p>
      ) : (
        <div className="space-y-3">
          <dl
            className="divide-y rounded-[var(--dia-radius-card)] border text-xs"
            style={{ borderColor: 'var(--dia-border)' }}
          >
            {[
              ['Chat ID', activeConversation.id],
              ['Chat Route', activeConversation.temporary ? '/' : `/c/${activeConversation.id}`],
              ['Title', activeConversation.title],
              ['Provider', activeConversation.providerId],
              ['Model', activeConversation.modelId || 'Unselected'],
              ['Visible Messages', String(activeMessages.length)],
              ['Total Tree Nodes', String(Object.keys(activeConversation.nodes).length)],
              ['Temporary Chat', activeConversation.temporary ? 'Yes' : 'No'],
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
          {!activeConversation.temporary && (
            <button
              type="button"
              onClick={() => {
                const fullUrl = `${window.location.origin}/c/${activeConversation.id}`;
                void navigator.clipboard?.writeText(fullUrl);
                setCopiedShare(true);
                window.setTimeout(() => setCopiedShare(false), 1600);
              }}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-[var(--dia-radius-card)] border px-3 py-1.5 text-xs"
              style={{ borderColor: 'var(--dia-border)', background: 'var(--dia-bg-surface)' }}
            >
              {copiedShare ? <Check size={13} /> : <Copy size={13} />}
              {copiedShare ? 'Copied Chat URL' : 'Copy Persistent Chat URL'}
            </button>
          )}
        </div>
      )}
    </ModalShell>
  );
};
