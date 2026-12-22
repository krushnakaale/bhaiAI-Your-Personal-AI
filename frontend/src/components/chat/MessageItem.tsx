import React, { useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Loader2,
  Pencil,
  RotateCcw,
  Settings,
  X,
} from 'lucide-react';
import { BrandLogo } from '@/components/common/BrandLogo';
import { MarkdownRenderer } from '@/components/chat/MarkdownRenderer';
import type { MessageNode } from '@/types/bhaiai';

interface MessageItemProps {
  node: MessageNode;
  branchInfo: { index: number; total: number } | null;
  showTokenBadges: boolean;
  isGenerating: boolean;
  onCopy: (content: string) => void;
  onEditAndResend: (nodeId: string, newContent: string) => void;
  onSwitchBranch: (nodeId: string, dir: -1 | 1) => void;
  onRegenerate: (nodeId: string) => void;
  onOpenAiSettings: () => void;
}

export const MessageItem: React.FC<MessageItemProps> = ({
  node,
  branchInfo,
  showTokenBadges,
  isGenerating,
  onCopy,
  onEditAndResend,
  onSwitchBranch,
  onRegenerate,
  onOpenAiSettings,
}) => {
  const isUser = node.role === 'user';
  const [copied, setCopied] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(node.content);

  const handleCopy = () => {
    onCopy(node.content);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };

  const handleSaveEdit = () => {
    if (!draft.trim() || isGenerating) return;
    onEditAndResend(node.id, draft);
    setEditing(false);
  };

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
                disabled={isGenerating || !draft.trim()}
                className="inline-flex cursor-pointer items-center gap-1 rounded-[var(--dia-radius-control)] px-3 py-1.5 text-xs font-medium text-white disabled:opacity-40"
                style={{ background: 'var(--dia-gradient-cta)' }}
              >
                Save & Resend
              </button>
            </div>
          </div>
        ) : (
          <div
            className="max-w-[82%] rounded-[18px] border px-4 py-2.5 text-[15px] leading-relaxed whitespace-pre-wrap"
            style={{
              background: 'var(--dia-bg-user-bubble)',
              borderColor: 'var(--dia-border-subtle)',
              color: 'var(--dia-text-primary)',
            }}
          >
            {node.content}
          </div>
        )}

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

        {isStreaming && !node.content ? (
          <div
            className="flex items-center gap-2 py-1 text-xs"
            style={{ color: 'var(--dia-text-muted)' }}
          >
            <Loader2 size={14} className="animate-spin" style={{ color: 'var(--dia-accent)' }} />
            <span>Generating response…</span>
          </div>
        ) : (
          node.content && (
            <div>
              <MarkdownRenderer content={node.content} />
              {isStreaming && (
                <span
                  className="ml-1 inline-block h-4 w-1.5 animate-pulse align-middle"
                  style={{ background: 'var(--dia-accent)' }}
                />
              )}
            </div>
          )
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
                <Settings size={11} /> AI Settings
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
