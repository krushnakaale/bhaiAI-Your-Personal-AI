import React, { useMemo, useState } from 'react';
import { textExport } from '@/components/chat/textExport';
import {
  ArchiveRestore,
  Check,
  Copy,
  Download,
  ExternalLink,
  FileAudio,
  FileText,
  Images,
  Info,
  Mic,
  MicOff,
  Search,
  Share2,
  Sparkles,
  X,
} from 'lucide-react';
import { useVoiceInput } from '@/hooks/useVoiceInput';
import { resolveBackendUrl } from '@/services/api';
import type { ActiveDrawer } from '@/state/useAppStore';
import type {
  ChatAttachment,
  Conversation,
  MessageNode,
  VoiceLanguage,
} from '@/types/bhaiai';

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
  const [searchFilter, setSearchFilter] = useState<'active' | 'archived' | 'all'>('active');
  const [copiedShare, setCopiedShare] = useState(false);
  const [libraryFilter, setLibraryFilter] = useState<'all' | 'ai-images' | 'files'>('all');
  const [libraryQuery, setLibraryQuery] = useState('');
  const [previewItemId, setPreviewItemId] = useState<string | null>(null);

  const searchVoice = useVoiceInput({
    language: voiceLanguage,
    onTranscriptChange: (next) => setQuery(next),
  });

  const libraryItems = useMemo(() => {
    const byId = new Map<
      string,
      {
        attachment: ChatAttachment;
        conversationId: string;
        conversationTitle: string;
        createdAt: string;
        isGeneratedImage: boolean;
        prompt?: string;
        style?: string;
        dimensions?: string;
      }
    >();

    for (const conv of conversations) {
      if (conv.archived) continue;
      for (const node of Object.values(conv.nodes)) {
        if (!node.attachments || node.attachments.length === 0) continue;
        const isGenerated =
          node.generationMode === 'image' ||
          (node.role === 'assistant' && node.attachments.some((a) => a.kind === 'image'));
        for (const att of node.attachments) {
          const existing = byId.get(att.id);
          const candidateTime = Date.parse(node.createdAt) || 0;
          const existingTime = existing ? Date.parse(existing.createdAt) || 0 : -1;
          if (!existing || candidateTime >= existingTime) {
            byId.set(att.id, {
              attachment: att,
              conversationId: conv.id,
              conversationTitle: conv.title,
              createdAt: node.createdAt,
              isGeneratedImage: att.kind === 'image' && (isGenerated || node.role === 'assistant'),
              prompt: node.imagePrompt,
              style: node.imageStyle,
              dimensions: node.imageDimensions,
            });
          }
        }
      }
    }

    return Array.from(byId.values()).sort(
      (a, b) => (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0),
    );
  }, [conversations]);

  const filteredLibraryItems = useMemo(() => {
    const q = libraryQuery.trim().toLowerCase();
    return libraryItems.filter((item) => {
      if (libraryFilter === 'ai-images' && !item.isGeneratedImage) return false;
      if (libraryFilter === 'files' && item.isGeneratedImage) return false;
      if (!q) return true;
      return (
        item.attachment.name.toLowerCase().includes(q) ||
        item.conversationTitle.toLowerCase().includes(q) ||
        item.attachment.kind.toLowerCase().includes(q) ||
        Boolean(item.prompt?.toLowerCase().includes(q))
      );
    });
  }, [libraryFilter, libraryItems, libraryQuery]);

  const activeChatCount = useMemo(
    () => conversations.filter((c) => !c.archived).length,
    [conversations],
  );
  const archivedChatCount = useMemo(
    () => conversations.filter((c) => c.archived).length,
    [conversations],
  );

  const searchResults = useMemo(() => {
    const q = query.trim().toLowerCase();
    return conversations
      .filter((c) => {
        if (searchFilter === 'active') return !c.archived;
        if (searchFilter === 'archived') return c.archived;
        return true;
      })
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
  }, [conversations, query, searchFilter]);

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
            <div className="flex items-center gap-1.5">
              {(
                [
                  ['active', `Active (${activeChatCount})`],
                  ['archived', `Archived (${archivedChatCount})`],
                  ['all', `All (${conversations.length})`],
                ] as const
              ).map(([tabId, label]) => {
                const selected = searchFilter === tabId;
                return (
                  <button
                    key={tabId}
                    type="button"
                    onClick={() => setSearchFilter(tabId)}
                    className="cursor-pointer rounded-[var(--dia-radius-pill)] border px-2.5 py-2 text-xs transition"
                    style={{
                      borderColor: selected ? 'var(--dia-accent)' : 'var(--dia-border)',
                      background: selected ? 'var(--dia-accent-soft)' : 'var(--dia-bg-surface)',
                      color: selected ? 'var(--dia-accent-text)' : 'var(--dia-text-secondary)',
                    }}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>

          {searchVoice.error && (
            <p className="text-xs text-rose-300">{searchVoice.error}</p>
          )}

          {searchResults.length === 0 ? (
            <p className="py-8 text-center text-sm" style={{ color: 'var(--dia-text-muted)' }}>
              No matching {searchFilter === 'archived' ? 'archived ' : ''}conversations found.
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

  if (drawer === 'library') {
    const aiImageCount = libraryItems.filter((item) => item.isGeneratedImage).length;
    const fileCount = libraryItems.length - aiImageCount;
    const previewItem = previewItemId
      ? (libraryItems.find((item) => item.attachment.id === previewItemId) ?? null)
      : null;

    const formatBytes = (bytes: number) => {
      if (bytes < 1024) return `${bytes} B`;
      if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
      return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    };

    return (
      <ModalShell
        title="Media & File Library"
        subtitle="AI-generated images and uploaded files scoped strictly to your private chats"
        icon={<Images size={18} style={{ color: 'var(--dia-accent)' }} />}
        onClose={onClose}
      >
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                ['all', `All (${libraryItems.length})`],
                ['ai-images', `AI Images (${aiImageCount})`],
                ['files', `Files & Uploads (${fileCount})`],
              ] as const
            ).map(([tabId, label]) => {
              const active = libraryFilter === tabId;
              return (
                <button
                  key={tabId}
                  type="button"
                  onClick={() => setLibraryFilter(tabId)}
                  className="cursor-pointer rounded-[var(--dia-radius-pill)] border px-3 py-1 text-xs font-medium transition"
                  style={{
                    borderColor: active ? 'var(--dia-accent)' : 'var(--dia-border)',
                    background: active ? 'var(--dia-accent-soft)' : 'var(--dia-bg-surface)',
                    color: active ? 'var(--dia-accent-text)' : 'var(--dia-text-secondary)',
                  }}
                >
                  {label}
                </button>
              );
            })}
            <input
              type="text"
              value={libraryQuery}
              onChange={(e) => setLibraryQuery(e.target.value)}
              placeholder="Filter by filename, prompt, or chat..."
              className="ml-auto min-w-[200px] flex-1 rounded-[var(--dia-radius-control)] border px-3 py-1.5 text-xs outline-none"
              style={{
                borderColor: 'var(--dia-border)',
                background: 'var(--dia-bg-surface)',
                color: 'var(--dia-text-primary)',
              }}
            />
          </div>

          {previewItem && previewItem.attachment.kind === 'image' && (
            <div
              className="rounded-[var(--dia-radius-card)] border p-3"
              style={{
                borderColor: 'var(--dia-accent)',
                background: 'var(--dia-bg-surface)',
              }}
            >
              <div className="mb-2 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="truncate text-xs font-semibold">
                    {previewItem.prompt || previewItem.attachment.name}
                  </div>
                  <div
                    className="text-[11px]"
                    style={{ fontFamily: 'var(--font-mono)', color: 'var(--dia-text-dim)' }}
                  >
                    {previewItem.conversationTitle}
                    {previewItem.style ? ` · ${previewItem.style}` : ''}
                    {previewItem.dimensions ? ` · ${previewItem.dimensions}` : ''}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setPreviewItemId(null)}
                  className="cursor-pointer rounded-md p-1 hover:bg-white/10"
                  aria-label="Close image preview"
                >
                  <X size={15} />
                </button>
              </div>
              <img
                src={resolveBackendUrl(previewItem.attachment.url)}
                alt={previewItem.prompt || previewItem.attachment.name}
                className="max-h-[260px] w-full rounded-[var(--dia-radius-control)] object-contain"
                style={{ background: 'var(--dia-bg-elevated)' }}
              />
            </div>
          )}

          {filteredLibraryItems.length === 0 ? (
            <div
              className="rounded-[var(--dia-radius-card)] border px-4 py-8 text-center text-sm"
              style={{
                borderColor: 'var(--dia-border-subtle)',
                color: 'var(--dia-text-muted)',
              }}
            >
              {libraryItems.length === 0
                ? 'No generated images or uploaded files yet in your active chats.'
                : 'No media items matched your current filter.'}
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              {filteredLibraryItems.map((item) => {
                const mediaUrl = resolveBackendUrl(item.attachment.url);
                const isImage = item.attachment.kind === 'image';
                return (
                  <div
                    key={item.attachment.id}
                    className="flex flex-col justify-between rounded-[var(--dia-radius-card)] border p-3 transition hover:border-white/25"
                    style={{
                      borderColor: 'var(--dia-border-subtle)',
                      background: 'var(--dia-bg-surface)',
                    }}
                  >
                    <div>
                      {isImage ? (
                        <button
                          type="button"
                          onClick={() => setPreviewItemId(item.attachment.id)}
                          className="group relative mb-2.5 block w-full cursor-pointer overflow-hidden rounded-[var(--dia-radius-control)]"
                          style={{ background: 'var(--dia-bg-elevated)' }}
                        >
                          <img
                            src={mediaUrl}
                            alt={item.prompt || item.attachment.name}
                            loading="lazy"
                            className="h-36 w-full object-cover transition group-hover:scale-[1.02]"
                          />
                          {item.isGeneratedImage && (
                            <span
                              className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium"
                              style={{
                                background: 'rgba(10, 15, 28, 0.78)',
                                color: 'var(--dia-accent-text)',
                              }}
                            >
                              <Sparkles size={10} /> AI Image
                            </span>
                          )}
                        </button>
                      ) : (
                        <div
                          className="mb-2.5 flex items-center gap-2.5 rounded-[var(--dia-radius-control)] border px-3 py-2.5"
                          style={{
                            borderColor: 'var(--dia-border-subtle)',
                            background: 'var(--dia-bg-elevated)',
                          }}
                        >
                          {item.attachment.kind === 'audio' ? (
                            <FileAudio size={18} style={{ color: 'var(--dia-accent)' }} />
                          ) : (
                            <FileText size={18} style={{ color: 'var(--dia-accent)' }} />
                          )}
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-xs font-medium">
                              {item.attachment.name}
                            </div>
                            <div
                              className="text-[10px] uppercase"
                              style={{
                                fontFamily: 'var(--font-mono)',
                                color: 'var(--dia-text-dim)',
                              }}
                            >
                              {item.attachment.kind} · {formatBytes(item.attachment.size_bytes)}
                            </div>
                          </div>
                        </div>
                      )}

                      {(isImage || item.prompt) && (
                        <div className="truncate text-xs font-medium">
                          {item.prompt || item.attachment.name}
                        </div>
                      )}
                      <div
                        className="mt-0.5 truncate text-[11px]"
                        style={{
                          fontFamily: 'var(--font-mono)',
                          color: 'var(--dia-text-dim)',
                        }}
                      >
                        {item.conversationTitle}
                      </div>
                    </div>

                    <div className="mt-3 flex items-center justify-between gap-2 pt-2 border-t" style={{ borderColor: 'var(--dia-border-subtle)' }}>
                      <button
                        type="button"
                        onClick={() => {
                          onSelectConversation(item.conversationId);
                          onClose();
                        }}
                        className="inline-flex cursor-pointer items-center gap-1 rounded-[var(--dia-radius-control)] px-2 py-1 text-[11px] font-medium transition hover:bg-white/10"
                        style={{ color: 'var(--dia-accent-text)' }}
                      >
                        <ExternalLink size={12} /> Open chat
                      </button>
                      <a
                        href={mediaUrl}
                        download={item.attachment.name}
                        className="inline-flex items-center gap-1 rounded-[var(--dia-radius-control)] border px-2 py-1 text-[11px] transition hover:bg-white/10"
                        style={{
                          borderColor: 'var(--dia-border)',
                          color: 'var(--dia-text-secondary)',
                        }}
                      >
                        <Download size={12} /> Save
                      </a>
                    </div>
                  </div>
                );
              })}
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

    const escapeHtml = (value: string) =>
      value
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');

    const htmlReportExport = activeConversation
      ? `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(activeConversation.title)} — bhaiAI Export</title>
<style>
  body { font-family: system-ui, -apple-system, sans-serif; max-width: 820px; margin: 32px auto; padding: 0 20px; color: #0f172a; line-height: 1.6; }
  header { border-bottom: 2px solid #e2e8f0; padding-bottom: 14px; margin-bottom: 24px; }
  h1 { margin: 0 0 6px; font-size: 22px; }
  .meta { color: #475569; font-size: 12px; font-family: monospace; }
  .msg { margin-bottom: 20px; padding: 14px 16px; border-radius: 10px; border: 1px solid #e2e8f0; background: #f8fafc; }
  .msg.assistant { background: #ffffff; }
  .role { font-weight: 700; font-size: 12px; text-transform: uppercase; letter-spacing: .06em; margin-bottom: 6px; color: #0369a1; }
  .body { white-space: pre-wrap; margin: 0; font-size: 14px; }
  .sources { margin-top: 10px; padding-top: 8px; border-top: 1px dashed #cbd5e1; font-size: 12px; }
  @media print { body { margin: 12mm; } }
</style>
</head>
<body>
<header>
  <h1>${escapeHtml(activeConversation.title)}</h1>
  <div class="meta">Model: ${escapeHtml(activeConversation.providerId)}/${escapeHtml(activeConversation.modelId)} · Exported ${escapeHtml(new Date().toISOString())}</div>
</header>
${activeMessages
  .map((m) => {
    const safeSources = (m.sources ?? []).filter((s) => /^https?:\/\//i.test(s.url));
    const sourcesHtml =
      safeSources.length > 0
        ? `<div class="sources"><strong>Sources:</strong><ul>${safeSources
            .map((s) => `<li><a href="${escapeHtml(s.url)}">${escapeHtml(s.title || s.url)}</a></li>`)
            .join('')}</ul></div>`
        : '';
    return `<article class="msg ${m.role === 'assistant' ? 'assistant' : 'user'}"><div class="role">${
      m.role === 'user' ? 'User' : 'bhaiAI'
    }</div><pre class="body">${escapeHtml(m.content)}</pre>${sourcesHtml}</article>`;
  })
  .join('\n')}
</body>
</html>`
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
                  htmlReportExport,
                  `${activeConversation.id}.html`,
                  'text/html;charset=utf-8',
                )
              }
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-[var(--dia-radius-card)] border px-3.5 py-2 text-xs"
              style={{ borderColor: 'var(--dia-border)', background: 'var(--dia-bg-surface)' }}
            >
              <Download size={14} /> Download .html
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

  const totalWords = activeMessages.reduce((acc, m) => {
    const trimmed = m.content.trim();
    return acc + (trimmed ? trimmed.split(/\s+/).length : 0);
  }, 0);
  const totalAttachments = activeMessages.reduce(
    (acc, m) => acc + (m.attachments?.length ?? 0),
    0,
  );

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
              ['Words (Active Path)', String(totalWords)],
              ['Attachments', String(totalAttachments)],
              ['Created', new Date(activeConversation.createdAt).toLocaleString()],
              ['Last Updated', new Date(activeConversation.updatedAt).toLocaleString()],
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
