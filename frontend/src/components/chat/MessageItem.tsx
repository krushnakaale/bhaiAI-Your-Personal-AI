import React, { useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  FileText,
  Pencil,
  RotateCcw,
  X,
} from 'lucide-react';
import { BrandLogo } from '@/components/common/BrandLogo';
import { MarkdownRenderer } from '@/components/chat/MarkdownRenderer';
import type { AttachmentItem, MessageNode } from '@/types/bhaiai';

interface MessageItemProps {
  node: MessageNode;
  branchInfo: { index: number; total: number } | null;
  onCopy: (content: string) => void;
  onEditBranch: (nodeId: string, newContent: string) => void;
  onSwitchBranch: (nodeId: string, dir: -1 | 1) => void;
  onRegenerate: (nodeId: string) => void;
  onPreviewAttachment: (attachment: AttachmentItem) => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const MessageItem: React.FC<MessageItemProps> = ({
  node,
  branchInfo,
  onCopy,
  onEditBranch,
  onSwitchBranch,
  onRegenerate,
  onPreviewAttachment,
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
    if (!draft.trim()) return;
    onEditBranch(node.id, draft);
    setEditing(false);
  };

  if (isUser) {
    return (
      <div className="group flex flex-col items-end gap-1.5" data-message-role="user">
        {node.attachments && node.attachments.length > 0 && (
          <div className="flex max-w-[85%] flex-wrap justify-end gap-2">
            {node.attachments.map((att) =>
              att.kind === 'image' && att.previewUrl ? (
                <button
                  key={att.id}
                  type="button"
                  onClick={() => onPreviewAttachment(att)}
                  className="overflow-hidden rounded-[var(--dia-radius-card)] border transition hover:opacity-90 cursor-pointer"
                  style={{ borderColor: 'var(--dia-border)' }}
                  title={`Preview ${att.name}`}
                >
                  <img
                    src={att.previewUrl}
                    alt={att.name}
                    className="h-28 w-36 object-cover"
                  />
                </button>
              ) : (
                <button
                  key={att.id}
                  type="button"
                  onClick={() => onPreviewAttachment(att)}
                  className="flex items-center gap-2 rounded-[var(--dia-radius-card)] border px-3 py-2 text-left text-xs transition hover:opacity-90 cursor-pointer"
                  style={{
                    background: 'var(--dia-bg-surface)',
                    borderColor: 'var(--dia-border)',
                  }}
                >
                  <FileText size={14} style={{ color: 'var(--dia-accent)' }} />
                  <span className="max-w-[180px] truncate font-medium">{att.name}</span>
                  <span
                    className="text-[10px]"
                    style={{ fontFamily: 'var(--font-mono)', color: 'var(--dia-text-dim)' }}
                  >
                    {formatBytes(att.size)}
                  </span>
                </button>
              ),
            )}
          </div>
        )}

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
                className="inline-flex cursor-pointer items-center gap-1 rounded-[var(--dia-radius-control)] px-3 py-1.5 text-xs font-medium text-white"
                style={{ background: 'var(--dia-gradient-cta)' }}
              >
                Save & Branch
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
          {branchInfo && (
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
                disabled={branchInfo.index === 0}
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
                disabled={branchInfo.index >= branchInfo.total - 1}
                onClick={() => onSwitchBranch(node.id, 1)}
                className="cursor-pointer disabled:opacity-35"
              >
                <ChevronRight size={12} />
              </button>
            </div>
          )}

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
              title="Edit and branch"
              aria-label="Edit message"
              className="cursor-pointer rounded-md p-1.5 transition hover:bg-white/5"
              style={{ color: 'var(--dia-text-muted)' }}
            >
              <Pencil size={14} />
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="group flex items-start gap-3.5" data-message-role="assistant">
      <div className="mt-0.5 shrink-0">
        <BrandLogo size={26} />
      </div>

      <div className="min-w-0 flex-1 space-y-2">
        <div className="flex items-center gap-2">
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
        </div>

        <MarkdownRenderer content={node.content} />

        <div className="flex items-center gap-1 pt-1 opacity-90 sm:opacity-0 sm:group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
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

          <button
            type="button"
            onClick={() => onRegenerate(node.id)}
            title="Regenerate response"
            aria-label="Regenerate response"
            className="inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-xs transition hover:bg-white/5"
            style={{ color: 'var(--dia-text-muted)' }}
          >
            <RotateCcw size={13} />
            <span className="text-[11px]">Regenerate</span>
          </button>
        </div>
      </div>
    </div>
  );
};
