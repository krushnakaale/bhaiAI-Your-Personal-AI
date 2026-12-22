import React, { useEffect, useRef, useState } from 'react';
import { ArrowDown, X } from 'lucide-react';
import { MessageItem } from '@/components/chat/MessageItem';
import { getBranchSiblingInfo } from '@/state/useAppStore';
import type { AttachmentItem, Conversation, MessageNode } from '@/types/bhaiai';

interface MessageListProps {
  conversation: Conversation;
  messages: MessageNode[];
  onEditBranch: (nodeId: string, newContent: string) => void;
  onSwitchBranch: (nodeId: string, dir: -1 | 1) => void;
  onRegenerate: (nodeId: string) => void;
}

export const MessageList: React.FC<MessageListProps> = ({
  conversation,
  messages,
  onEditBranch,
  onSwitchBranch,
  onRegenerate,
}) => {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [showScrollBottom, setShowScrollBottom] = useState(false);
  const [previewAttachment, setPreviewAttachment] = useState<AttachmentItem | null>(null);

  const scrollToBottom = () => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  };

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [messages.length, conversation.id]);

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    setShowScrollBottom(distanceFromBottom > 120);
  };

  const handleCopy = (text: string) => {
    void navigator.clipboard?.writeText(text).catch(() => {});
  };

  return (
    <div className="relative flex-1 min-h-0">
      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className="h-full overflow-y-auto px-4 pt-6 pb-8 sm:px-6"
      >
        <div className="mx-auto flex w-full max-w-[48rem] flex-col gap-7">
          {messages.map((node) => (
            <MessageItem
              key={node.id}
              node={node}
              branchInfo={getBranchSiblingInfo(conversation, node.id)}
              onCopy={handleCopy}
              onEditBranch={onEditBranch}
              onSwitchBranch={onSwitchBranch}
              onRegenerate={onRegenerate}
              onPreviewAttachment={setPreviewAttachment}
            />
          ))}
        </div>
      </div>

      {showScrollBottom && (
        <button
          type="button"
          onClick={scrollToBottom}
          aria-label="Scroll to bottom"
          title="Scroll to bottom"
          className="dia-glass-panel absolute bottom-4 left-1/2 -translate-x-1/2 cursor-pointer rounded-full p-2.5 transition hover:scale-105"
          style={{ color: 'var(--dia-text-primary)' }}
        >
          <ArrowDown size={16} />
        </button>
      )}

      {previewAttachment && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={previewAttachment.name}
          onClick={() => setPreviewAttachment(null)}
          className="fixed inset-0 z-[80] flex items-center justify-center p-4 backdrop-blur-sm"
          style={{ background: 'var(--dia-backdrop-dim)' }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="dia-glass-modal max-h-[85vh] w-full max-w-2xl overflow-hidden rounded-[var(--dia-radius-modal)] p-5"
          >
            <div className="mb-3 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h3
                  className="truncate text-sm font-semibold"
                  style={{ fontFamily: 'var(--font-display)' }}
                >
                  {previewAttachment.name}
                </h3>
                <p
                  className="text-[11px]"
                  style={{ fontFamily: 'var(--font-mono)', color: 'var(--dia-text-muted)' }}
                >
                  {previewAttachment.mimeType || 'application/octet-stream'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewAttachment(null)}
                aria-label="Close preview"
                className="cursor-pointer rounded-[var(--dia-radius-control)] p-1.5"
                style={{
                  background: 'var(--dia-bg-surface)',
                  color: 'var(--dia-text-secondary)',
                }}
              >
                <X size={16} />
              </button>
            </div>
            {previewAttachment.kind === 'image' && previewAttachment.previewUrl ? (
              <img
                src={previewAttachment.previewUrl}
                alt={previewAttachment.name}
                className="max-h-[65vh] w-full rounded-[var(--dia-radius-card)] object-contain"
              />
            ) : (
              <pre
                className="max-h-[60vh] overflow-auto rounded-[var(--dia-radius-card)] border p-4 text-xs"
                style={{
                  background: 'var(--dia-bg-input)',
                  borderColor: 'var(--dia-border)',
                  fontFamily: 'var(--font-mono)',
                  color: 'var(--dia-text-secondary)',
                }}
              >
                {previewAttachment.textSnippet ??
                  'Binary file attached. Content inspection connects in Phase 03/05.'}
              </pre>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
