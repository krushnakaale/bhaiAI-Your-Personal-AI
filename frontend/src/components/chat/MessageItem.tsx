import React, { useState } from 'react';
import {
  AlertTriangle,
  Brain,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  FileAudio,
  FileCode2,
  FileText,
  FolderGit2,
  Globe,
  Loader2,
  Pencil,
  RotateCcw,
  Settings,
  Volume2,
  VolumeX,
  Wand2,
  X,
} from 'lucide-react';
import { BrandLogo } from '@/components/common/BrandLogo';
import { MarkdownRenderer } from '@/components/chat/MarkdownRenderer';
import { resolveBackendUrl } from '@/services/api';
import { extractCodeFileProposals } from '@/utils/projectProposals';
import type {
  ChatAttachment,
  ImageAspectRatio,
  ImageQuality,
  ImageStylePreset,
  MessageNode,
  ProjectFileProposal,
} from '@/types/bhaiai';

function formatAttachmentBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatSourceHost(rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname.replace(/^www\./i, '');
  } catch {
    return rawUrl;
  }
}

function isSafeHttpUrl(rawUrl: string): boolean {
  return /^https?:\/\//i.test(rawUrl);
}

interface MessageItemProps {
  node: MessageNode;
  branchInfo: { index: number; total: number } | null;
  showTokenBadges: boolean;
  isGenerating: boolean;
  ttsSupported?: boolean;
  isSpeaking?: boolean;
  onCopy: (content: string) => void;
  onToggleSpeak?: (nodeId: string, content: string) => void;
  onSaveMemory?: (content: string, role: 'user' | 'assistant') => Promise<void>;
  onApplyProjectProposals?: (proposals: ProjectFileProposal[]) => Promise<void>;
  onEditAndResend: (nodeId: string, newContent: string) => void;
  onSwitchBranch: (nodeId: string, dir: -1 | 1) => void;
  onRegenerate: (nodeId: string) => void;
  onTweakImagePrompt?: (opts: {
    prompt: string;
    style?: ImageStylePreset;
    aspectRatio?: ImageAspectRatio;
    quality?: ImageQuality;
  }) => void;
  onOpenAiSettings: () => void;
}

export const MessageItem: React.FC<MessageItemProps> = ({
  node,
  branchInfo,
  showTokenBadges,
  isGenerating,
  ttsSupported = false,
  isSpeaking = false,
  onCopy,
  onToggleSpeak,
  onSaveMemory,
  onApplyProjectProposals,
  onEditAndResend,
  onSwitchBranch,
  onRegenerate,
  onTweakImagePrompt,
  onOpenAiSettings,
}) => {
  const isUser = node.role === 'user';
  const [copied, setCopied] = useState(false);
  const [memorySaved, setMemorySaved] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(node.content);
  const [previewImage, setPreviewImage] = useState<ChatAttachment | null>(null);
  const [showEnhancedPrompt, setShowEnhancedPrompt] = useState(false);
  const hasAttachments = (node.attachments?.length ?? 0) > 0;

  const handleSaveToMemory = async () => {
    if (!onSaveMemory || !node.content.trim()) return;
    try {
      await onSaveMemory(node.content.trim(), node.role);
      setMemorySaved(true);
      window.setTimeout(() => setMemorySaved(false), 1800);
    } catch {
      /* errors surfaced by caller */
    }
  };

  const handleCopy = () => {
    onCopy(node.content);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };

  const handleSaveEdit = () => {
    if ((!draft.trim() && !hasAttachments) || isGenerating) return;
    onEditAndResend(node.id, draft);
    setEditing(false);
  };

  const lightboxModal = previewImage && (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={previewImage.name}
      onClick={() => setPreviewImage(null)}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 backdrop-blur-sm"
      style={{ background: 'var(--dia-backdrop-dim)' }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="dia-glass-modal max-h-[90vh] max-w-4xl overflow-hidden rounded-[var(--dia-radius-modal)] p-3"
      >
        <div className="mb-2 flex items-center justify-between gap-4 px-1">
          <span className="truncate text-xs font-medium">{previewImage.name}</span>
          <div className="flex items-center gap-2">
            <a
              href={resolveBackendUrl(previewImage.url)}
              download={previewImage.name}
              className="inline-flex items-center gap-1 rounded-[var(--dia-radius-control)] border px-2.5 py-1 text-xs"
              style={{ borderColor: 'var(--dia-border)' }}
            >
              <Download size={12} /> Download
            </a>
            <button
              type="button"
              onClick={() => setPreviewImage(null)}
              aria-label="Close image preview"
              className="cursor-pointer rounded p-1 hover:bg-white/10"
            >
              <X size={16} />
            </button>
          </div>
        </div>
        <img
          src={resolveBackendUrl(previewImage.url)}
          alt={previewImage.name}
          className="max-h-[78vh] w-auto rounded-lg object-contain"
        />
      </div>
    </div>
  );

  const branchNav = branchInfo && (
    <div
      className="mr-1 inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px]"
      style={{
        borderColor: 'var(--dia-border)',
        color: 'var(--dia-text-muted)',
        fontFamily: 'var(--font-mono)',
      }}
    >
      <button
        type="button"
        aria-label="Previous branch"
        disabled={branchInfo.index === 0 || isGenerating}
        onClick={() => onSwitchBranch(node.id, -1)}
        className="cursor-pointer disabled:opacity-35"
      >
        <ChevronLeft size={12} />
      </button>
      <span>
        {branchInfo.index + 1}/{branchInfo.total}
      </span>
      <button
        type="button"
        aria-label="Next branch"
        disabled={branchInfo.index >= branchInfo.total - 1 || isGenerating}
        onClick={() => onSwitchBranch(node.id, 1)}
        className="cursor-pointer disabled:opacity-35"
      >
        <ChevronRight size={12} />
      </button>
    </div>
  );

  if (isUser) {
    return (
      <div className="group flex flex-col items-end gap-1.5" data-message-role="user">
        {editing ? (
          <div
            className="w-full max-w-[85%] rounded-[var(--dia-radius-composer)] border p-3"
            style={{
              background: 'var(--dia-bg-composer)',
              borderColor: 'var(--dia-accent-border)',
            }}
          >
            <textarea
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              rows={3}
              aria-label="Edit message"
              className="w-full resize-y bg-transparent text-sm outline-none"
              style={{ color: 'var(--dia-text-primary)' }}
            />
            <div className="mt-2 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setDraft(node.content);
                  setEditing(false);
                }}
                className="inline-flex cursor-pointer items-center gap-1 rounded-[var(--dia-radius-control)] border px-3 py-1.5 text-xs"
                style={{
                  borderColor: 'var(--dia-border)',
                  color: 'var(--dia-text-secondary)',
                }}
              >
                <X size={12} /> Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveEdit}
                disabled={isGenerating || (!draft.trim() && !hasAttachments)}
                className="inline-flex cursor-pointer items-center gap-1 rounded-[var(--dia-radius-control)] px-3 py-1.5 text-xs font-medium text-white disabled:opacity-40"
                style={{ background: 'var(--dia-gradient-cta)' }}
              >
                Save & Resend
              </button>
            </div>
          </div>
        ) : (
          <div
            className="max-w-[82%] space-y-2 rounded-[18px] border px-4 py-2.5 text-[15px] leading-relaxed"
            style={{
              background: 'var(--dia-bg-user-bubble)',
              borderColor: 'var(--dia-border-subtle)',
              color: 'var(--dia-text-primary)',
            }}
          >
            {node.attachments && node.attachments.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {node.attachments.map((att) =>
                  att.kind === 'image' ? (
                    <button
                      key={att.id}
                      type="button"
                      onClick={() => setPreviewImage(att)}
                      className="group/img relative cursor-pointer overflow-hidden rounded-xl border transition hover:brightness-110"
                      style={{ borderColor: 'var(--dia-border)' }}
                      title={`Preview ${att.name}`}
                    >
                      <img
                        src={resolveBackendUrl(att.url)}
                        alt={att.name}
                        className="max-h-52 max-w-[240px] object-cover"
                      />
                    </button>
                  ) : att.kind === 'audio' ? (
                    <div
                      key={att.id}
                      className="flex items-center gap-2 rounded-[var(--dia-radius-control)] border px-2.5 py-1.5 text-xs"
                      style={{
                        borderColor: 'var(--dia-border)',
                        background: 'var(--dia-bg-surface)',
                      }}
                    >
                      <FileAudio size={14} style={{ color: 'var(--dia-accent)' }} />
                      <span className="max-w-[140px] truncate">{att.name}</span>
                      <audio
                        controls
                        preload="metadata"
                        src={resolveBackendUrl(att.url)}
                        className="h-7 max-w-[180px]"
                      />
                    </div>
                  ) : (
                    <a
                      key={att.id}
                      href={resolveBackendUrl(att.url)}
                      target="_blank"
                      rel="noreferrer"
                      download={att.name}
                      className="inline-flex items-center gap-2 rounded-[var(--dia-radius-control)] border px-2.5 py-1.5 text-xs transition hover:bg-white/10"
                      style={{
                        borderColor: 'var(--dia-border)',
                        background: 'var(--dia-bg-surface)',
                        color: 'var(--dia-text-primary)',
                      }}
                    >
                      {att.kind === 'pdf' ? (
                        <FileText size={14} style={{ color: 'var(--dia-accent)' }} />
                      ) : (
                        <FileCode2 size={14} style={{ color: 'var(--dia-accent)' }} />
                      )}
                      <span className="max-w-[160px] truncate">{att.name}</span>
                      <span
                        className="text-[10px]"
                        style={{ fontFamily: 'var(--font-mono)', color: 'var(--dia-text-dim)' }}
                      >
                        {formatAttachmentBytes(att.size_bytes)}
                      </span>
                    </a>
                  ),
                )}
              </div>
            )}
            {node.content && <div className="whitespace-pre-wrap">{node.content}</div>}
          </div>
        )}

        {lightboxModal}

        <div className="flex items-center gap-1.5 opacity-90 sm:opacity-0 sm:group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
          {branchNav}

          <button
            type="button"
            onClick={handleCopy}
            title="Copy message"
            aria-label="Copy message"
            className="cursor-pointer rounded-md p-1.5 transition hover:bg-white/5"
            style={{ color: copied ? 'var(--dia-accent)' : 'var(--dia-text-muted)' }}
          >
            {copied ? <Check size={14} /> : <Copy size={14} />}
          </button>

          {onSaveMemory && node.content.trim().length > 1 && (
            <button
              type="button"
              onClick={() => void handleSaveToMemory()}
              title={memorySaved ? 'Saved to Personal Memory' : 'Save to Personal Memory'}
              aria-label="Save message to memory"
              className="cursor-pointer rounded-md p-1.5 transition hover:bg-white/5"
              style={{ color: memorySaved ? 'var(--dia-accent)' : 'var(--dia-text-muted)' }}
            >
              {memorySaved ? <Check size={14} /> : <Brain size={14} />}
            </button>
          )}

          {!editing && (
            <button
              type="button"
              onClick={() => {
                setDraft(node.content);
                setEditing(true);
              }}
              disabled={isGenerating}
              title="Edit and resend"
              aria-label="Edit message"
              className="cursor-pointer rounded-md p-1.5 transition hover:bg-white/5 disabled:opacity-40"
              style={{ color: 'var(--dia-text-muted)' }}
            >
              <Pencil size={14} />
            </button>
          )}
        </div>
      </div>
    );
  }

  const isStreaming = node.status === 'streaming';
  const isError = node.status === 'error';
  const isCancelled = node.status === 'cancelled';
  const fileProposals =
    !isStreaming && node.content ? extractCodeFileProposals(node.content) : [];

  return (
    <div className="group flex items-start gap-3.5" data-message-role="assistant">
      <div className="mt-0.5 shrink-0">
        <BrandLogo size={26} />
      </div>

      <div className="min-w-0 flex-1 space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className="text-xs font-semibold tracking-wide"
            style={{ fontFamily: 'var(--font-display)', color: 'var(--dia-text-primary)' }}
          >
            bhaiAI
          </span>
          {node.modelId && (
            <span
              className="rounded-full border px-2 py-0.5 text-[10px]"
              style={{
                fontFamily: 'var(--font-mono)',
                borderColor: 'var(--dia-border-subtle)',
                color: 'var(--dia-text-muted)',
              }}
            >
              {node.modelId}
            </span>
          )}
          {node.webSearch && (
            <span
              className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px]"
              style={{
                fontFamily: 'var(--font-mono)',
                borderColor: 'var(--dia-accent-border)',
                background: 'var(--dia-accent-soft)',
                color: 'var(--dia-accent-text)',
              }}
            >
              <Globe size={10} /> Web Search
            </span>
          )}
          {showTokenBadges && node.usage && node.usage.total_tokens > 0 && (
            <span
              className="text-[10px]"
              style={{ fontFamily: 'var(--font-mono)', color: 'var(--dia-text-dim)' }}
            >
              {node.usage.total_tokens} tok
            </span>
          )}
          {isCancelled && (
            <span
              className="rounded-full border border-amber-400/25 bg-amber-400/10 px-2 py-0.5 text-[10px] text-amber-300"
              style={{ fontFamily: 'var(--font-mono)' }}
            >
              Stopped
            </span>
          )}
        </div>

        {node.noticeMessage && (
          <div
            className="rounded-[var(--dia-radius-control)] border border-amber-400/20 bg-amber-400/10 px-3 py-1.5 text-[11px] text-amber-200"
            role="status"
          >
            {node.noticeMessage}
          </div>
        )}

        {isStreaming && !node.content && !(node.attachments?.length ?? 0) ? (
          node.generationMode === 'image' ? (
            <div
              className="flex h-52 w-64 flex-col items-center justify-center gap-2 rounded-2xl border"
              style={{
                borderColor: 'var(--dia-border)',
                background: 'var(--dia-bg-surface)',
                color: 'var(--dia-text-muted)',
              }}
            >
              <Loader2 size={20} className="animate-spin" style={{ color: 'var(--dia-accent)' }} />
              <span className="text-xs">Creating image…</span>
            </div>
          ) : (
            <div
              className="flex items-center gap-2 py-1 text-xs"
              style={{ color: 'var(--dia-text-muted)' }}
            >
              <Loader2 size={14} className="animate-spin" style={{ color: 'var(--dia-accent)' }} />
              <span>Generating response…</span>
            </div>
          )
        ) : (
          <div className="space-y-2.5">
            {node.attachments && node.attachments.length > 0 && (
              <div className="flex flex-wrap gap-3">
                {node.attachments.map((att) =>
                  att.kind === 'image' ? (
                    <div
                      key={att.id}
                      className="overflow-hidden rounded-2xl border"
                      style={{
                        borderColor: 'var(--dia-border)',
                        background: 'var(--dia-bg-surface)',
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => setPreviewImage(att)}
                        className="block cursor-pointer transition hover:brightness-105"
                        title={`Preview ${att.name}`}
                      >
                        <img
                          src={resolveBackendUrl(att.url)}
                          alt={att.name}
                          className="max-h-[380px] max-w-full object-contain"
                        />
                      </button>
                      <div
                        className="flex flex-wrap items-center justify-between gap-3 border-t px-3 py-1.5 text-[11px]"
                        style={{ borderColor: 'var(--dia-border-subtle)' }}
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <span
                            className="truncate max-w-[180px]"
                            style={{ color: 'var(--dia-text-muted)' }}
                          >
                            {att.name}
                          </span>
                          {(node.imageStyle || node.imageDimensions) && (
                            <span
                              className="rounded-full border px-2 py-0.5 text-[10px] capitalize"
                              style={{
                                fontFamily: 'var(--font-mono)',
                                borderColor: 'var(--dia-border-subtle)',
                                color: 'var(--dia-text-dim)',
                              }}
                            >
                              {[node.imageStyle, node.imageDimensions].filter(Boolean).join(' · ')}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-3">
                          {node.enhancedPrompt && (
                            <button
                              type="button"
                              onClick={() => setShowEnhancedPrompt((s) => !s)}
                              className="cursor-pointer text-[11px] hover:underline"
                              style={{ color: 'var(--dia-text-muted)' }}
                            >
                              {showEnhancedPrompt ? 'Hide prompt' : 'Prompt'}
                            </button>
                          )}
                          {onTweakImagePrompt && node.imagePrompt && (
                            <button
                              type="button"
                              onClick={() =>
                                onTweakImagePrompt({
                                  prompt: node.imagePrompt || '',
                                  style: node.imageStyle,
                                  aspectRatio: node.imageAspectRatio,
                                  quality: node.imageQuality,
                                })
                              }
                              className="inline-flex cursor-pointer items-center gap-1 hover:underline"
                              style={{ color: 'var(--dia-accent-text)' }}
                            >
                              <Wand2 size={11} /> Tweak
                            </button>
                          )}
                          <a
                            href={resolveBackendUrl(att.url)}
                            download={att.name}
                            className="inline-flex items-center gap-1 hover:underline"
                            style={{ color: 'var(--dia-accent-text)' }}
                          >
                            <Download size={12} /> Download
                          </a>
                        </div>
                      </div>
                      {showEnhancedPrompt && node.enhancedPrompt && (
                        <div
                          className="border-t px-3 py-2 text-[11px] leading-relaxed"
                          style={{
                            borderColor: 'var(--dia-border-subtle)',
                            color: 'var(--dia-text-secondary)',
                          }}
                        >
                          <span className="font-semibold" style={{ color: 'var(--dia-text-muted)' }}>
                            Director prompt:{' '}
                          </span>
                          {node.enhancedPrompt}
                        </div>
                      )}
                    </div>
                  ) : null,
                )}
              </div>
            )}
            {node.content && (
              <div>
                <MarkdownRenderer content={node.content} />
                {isStreaming && (
                  <span
                    className="ml-1 inline-block h-4 w-1.5 animate-pulse align-middle"
                    style={{ background: 'var(--dia-accent)' }}
                  />
                )}
              </div>
            )}
          </div>
        )}

        {lightboxModal}

        {node.sources && node.sources.length > 0 && (
          <div
            className="rounded-[var(--dia-radius-card)] border px-3 py-2.5 space-y-2"
            style={{
              borderColor: 'var(--dia-border-subtle)',
              background: 'var(--dia-bg-surface)',
            }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span
                className="inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-widest"
                style={{ fontFamily: 'var(--font-mono)', color: 'var(--dia-accent-text)' }}
              >
                <Globe size={11} />
                Sources ({node.sources.length})
              </span>
              {node.webSearchQueries && node.webSearchQueries.length > 0 && (
                <span
                  className="truncate max-w-full text-[10px]"
                  style={{ fontFamily: 'var(--font-mono)', color: 'var(--dia-text-dim)' }}
                  title={node.webSearchQueries.join(' · ')}
                >
                  Searched: {node.webSearchQueries.join(' · ')}
                </span>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {node.sources.filter((src) => isSafeHttpUrl(src.url)).map((src, idx) => (
                <a
                  key={`${src.url}:${idx}`}
                  href={src.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  title={src.url}
                  className="inline-flex max-w-[260px] items-center gap-1.5 rounded-[var(--dia-radius-control)] border px-2.5 py-1 text-[11px] transition hover:bg-white/10"
                  style={{
                    borderColor: 'var(--dia-border)',
                    background: 'var(--dia-bg-input)',
                    color: 'var(--dia-text-primary)',
                  }}
                >
                  <span
                    className="text-[10px] font-semibold shrink-0"
                    style={{ fontFamily: 'var(--font-mono)', color: 'var(--dia-accent)' }}
                  >
                    [{idx + 1}]
                  </span>
                  <span className="truncate">{src.title || formatSourceHost(src.url)}</span>
                  <span
                    className="shrink-0 text-[10px]"
                    style={{ fontFamily: 'var(--font-mono)', color: 'var(--dia-text-dim)' }}
                  >
                    {formatSourceHost(src.url)}
                  </span>
                  <ExternalLink size={10} className="shrink-0 opacity-65" />
                </a>
              ))}
            </div>
          </div>
        )}

        {isError && (
          <div
            className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--dia-radius-card)] border border-rose-500/25 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200"
            role="alert"
          >
            <span className="flex items-center gap-2">
              <AlertTriangle size={14} className="shrink-0 text-rose-300" />
              <span>{node.errorMessage || 'Failed to get response from AI provider.'}</span>
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onOpenAiSettings}
                className="inline-flex cursor-pointer items-center gap-1 rounded border border-rose-300/30 px-2 py-1 text-[11px] hover:bg-rose-500/20"
              >
                <Settings size={11} /> Model Preferences
              </button>
              <button
                type="button"
                onClick={() => onRegenerate(node.id)}
                disabled={isGenerating}
                className="inline-flex cursor-pointer items-center gap-1 rounded border border-rose-300/30 bg-rose-500/20 px-2 py-1 text-[11px] font-medium hover:bg-rose-500/30 disabled:opacity-40"
              >
                <RotateCcw size={11} /> Retry
              </button>
            </div>
          </div>
        )}

        {!isStreaming && (
          <div className="flex items-center gap-1 pt-1 opacity-90 sm:opacity-0 sm:group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
            {branchNav}

            {node.content && (
              <button
                type="button"
                onClick={handleCopy}
                title="Copy response"
                aria-label="Copy response"
                className="inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-xs transition hover:bg-white/5"
                style={{ color: copied ? 'var(--dia-accent)' : 'var(--dia-text-muted)' }}
              >
                {copied ? <Check size={13} /> : <Copy size={13} />}
                <span className="text-[11px]">{copied ? 'Copied' : 'Copy'}</span>
              </button>
            )}

            {ttsSupported && onToggleSpeak && node.content && (
              <button
                type="button"
                onClick={() => onToggleSpeak(node.id, node.content)}
                title={isSpeaking ? 'Stop reading aloud' : 'Read response aloud'}
                aria-label={isSpeaking ? 'Stop reading aloud' : 'Read response aloud'}
                className="inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-xs transition hover:bg-white/5"
                style={{ color: isSpeaking ? 'var(--dia-accent)' : 'var(--dia-text-muted)' }}
              >
                {isSpeaking ? <VolumeX size={13} /> : <Volume2 size={13} />}
                <span className="text-[11px]">{isSpeaking ? 'Stop' : 'Listen'}</span>
              </button>
            )}

            {onSaveMemory && node.content.trim().length > 1 && (
              <button
                type="button"
                onClick={() => void handleSaveToMemory()}
                title={memorySaved ? 'Saved to Personal Memory' : 'Save to Personal Memory'}
                aria-label="Save response to memory"
                className="inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-xs transition hover:bg-white/5"
                style={{ color: memorySaved ? 'var(--dia-accent)' : 'var(--dia-text-muted)' }}
              >
                {memorySaved ? <Check size={13} /> : <Brain size={13} />}
                <span className="text-[11px]">{memorySaved ? 'Saved' : 'Remember'}</span>
              </button>
            )}

            {onApplyProjectProposals && fileProposals.length > 0 && (
              <button
                type="button"
                onClick={() => void onApplyProjectProposals(fileProposals)}
                title={`Preview diffs and apply ${fileProposals.length} proposed file(s) to Project Workspace`}
                aria-label={`Review and apply ${fileProposals.length} file changes`}
                className="inline-flex cursor-pointer items-center gap-1 rounded-md border px-2 py-1 text-xs transition hover:bg-white/10"
                style={{
                  borderColor: 'var(--dia-accent-border)',
                  background: 'var(--dia-accent-soft)',
                  color: 'var(--dia-accent-text)',
                }}
              >
                <FolderGit2 size={13} />
                <span className="text-[11px]">Apply {fileProposals.length} file(s)</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => onRegenerate(node.id)}
              disabled={isGenerating}
              title="Regenerate response"
              aria-label="Regenerate response"
              className="inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-xs transition hover:bg-white/5 disabled:opacity-40"
              style={{ color: 'var(--dia-text-muted)' }}
            >
              <RotateCcw size={13} />
              <span className="text-[11px]">Regenerate</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
