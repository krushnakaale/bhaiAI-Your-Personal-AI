import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ChevronDown, ChevronUp, Search, X } from 'lucide-react';
import { MessageItem } from '@/components/chat/MessageItem';
import { useSpeechSynthesis } from '@/hooks/useSpeechSynthesis';
import { getBranchSiblingInfo } from '@/state/useAppStore';
import type {
  Conversation,
  ImageAspectRatio,
  ImageQuality,
  ImageStylePreset,
  MessageNode,
  ProjectFileProposal,
  VoiceLanguage,
} from '@/types/bhaiai';

interface MessageListProps {
  conversation: Conversation;
  messages: MessageNode[];
  showTokenBadges: boolean;
  isGenerating: boolean;
  voiceLanguage?: VoiceLanguage;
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

export const MessageList: React.FC<MessageListProps> = ({
  conversation,
  messages,
  showTokenBadges,
  isGenerating,
  voiceLanguage = 'en-IN',
  onSaveMemory,
  onApplyProjectProposals,
  onEditAndResend,
  onSwitchBranch,
  onRegenerate,
  onTweakImagePrompt,
  onOpenAiSettings,
}) => {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [showScrollBottom, setShowScrollBottom] = useState(false);
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [findMatchIdx, setFindMatchIdx] = useState(0);
  const findInputRef = useRef<HTMLInputElement>(null);
  const speech = useSpeechSynthesis(voiceLanguage);

  const lastMessageContent = messages[messages.length - 1]?.content ?? '';

  const matchingMessageIds = useMemo(() => {
    const q = findQuery.trim().toLowerCase();
    if (!findOpen || !q) return [];
    return messages
      .filter(
        (m) =>
          m.content.toLowerCase().includes(q) ||
          Boolean(m.imagePrompt?.toLowerCase().includes(q)) ||
          Boolean(m.attachments?.some((att) => att.name.toLowerCase().includes(q))),
      )
      .map((m) => m.id);
  }, [findOpen, findQuery, messages]);

  const safeMatchIdx =
    matchingMessageIds.length > 0 ? findMatchIdx % matchingMessageIds.length : 0;
  const activeMatchId =
    matchingMessageIds.length > 0 ? matchingMessageIds[safeMatchIdx] : null;

  useEffect(() => {
    if (!activeMatchId || !scrollRef.current) return;
    const target = scrollRef.current.querySelector<HTMLElement>(
      `[data-message-id="${activeMatchId}"]`,
    );
    target?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
  }, [activeMatchId]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === 'f') {
        event.preventDefault();
        setFindOpen(true);
        window.setTimeout(() => findInputRef.current?.focus(), 0);
      } else if (event.key === 'Escape' && findOpen) {
        setFindOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [findOpen]);

  const scrollToBottom = () => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  };

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 180;
    if (nearBottom || isGenerating) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages.length, lastMessageContent, conversation.id, isGenerating]);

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
      {messages.length > 0 && !findOpen && (
        <button
          type="button"
          onClick={() => {
            setFindOpen(true);
            window.setTimeout(() => findInputRef.current?.focus(), 0);
          }}
          aria-label="Find in conversation"
          title="Find in this conversation (Ctrl+Shift+F)"
          className="dia-glass-panel absolute right-4 top-3 z-20 inline-flex cursor-pointer items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] opacity-80 transition hover:opacity-100"
          style={{ color: 'var(--dia-text-secondary)' }}
        >
          <Search size={12} />
          <span className="hidden sm:inline">Find</span>
        </button>
      )}

      {findOpen && (
        <div
          role="search"
          aria-label="Find in conversation"
          className="dia-glass-panel absolute right-4 top-3 z-20 flex items-center gap-1.5 rounded-[var(--dia-radius-card)] px-2.5 py-1.5 text-xs shadow-lg"
        >
          <Search size={13} style={{ color: 'var(--dia-accent)' }} />
          <input
            ref={findInputRef}
            type="text"
            value={findQuery}
            onChange={(e) => {
              setFindQuery(e.target.value);
              setFindMatchIdx(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && matchingMessageIds.length > 0) {
                e.preventDefault();
                setFindMatchIdx((i) =>
                  e.shiftKey
                    ? (i - 1 + matchingMessageIds.length) % matchingMessageIds.length
                    : (i + 1) % matchingMessageIds.length,
                );
              }
            }}
            placeholder="Find in this chat..."
            aria-label="Search current conversation"
            className="w-40 bg-transparent text-xs outline-none sm:w-52"
            style={{ color: 'var(--dia-text-primary)' }}
          />
          {findQuery.trim() && (
            <span
              className="px-1 text-[10px]"
              style={{ fontFamily: 'var(--font-mono)', color: 'var(--dia-text-dim)' }}
            >
              {matchingMessageIds.length === 0
                ? '0/0'
                : `${(findMatchIdx % matchingMessageIds.length) + 1}/${matchingMessageIds.length}`}
            </span>
          )}
          <button
            type="button"
            disabled={matchingMessageIds.length === 0}
            onClick={() =>
              setFindMatchIdx(
                (i) => (i - 1 + matchingMessageIds.length) % matchingMessageIds.length,
              )
            }
            aria-label="Previous match"
            className="cursor-pointer rounded p-1 hover:bg-white/10 disabled:opacity-35"
          >
            <ChevronUp size={13} />
          </button>
          <button
            type="button"
            disabled={matchingMessageIds.length === 0}
            onClick={() =>
              setFindMatchIdx((i) => (i + 1) % matchingMessageIds.length)
            }
            aria-label="Next match"
            className="cursor-pointer rounded p-1 hover:bg-white/10 disabled:opacity-35"
          >
            <ChevronDown size={13} />
          </button>
          <button
            type="button"
            onClick={() => {
              setFindOpen(false);
              setFindQuery('');
            }}
            aria-label="Close find bar"
            className="cursor-pointer rounded p-1 hover:bg-white/10"
          >
            <X size={13} />
          </button>
        </div>
      )}

      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className="h-full overflow-y-auto px-4 pt-6 pb-8 sm:px-6"
      >
        <div className="mx-auto flex w-full max-w-[48rem] flex-col gap-7">
          {messages.map((node) => {
            const isMatched = activeMatchId === node.id;
            return (
              <div
                key={node.id}
                data-message-id={node.id}
                className={
                  isMatched
                    ? 'rounded-[var(--dia-radius-card)] ring-1 ring-[var(--dia-accent)] ring-offset-4 ring-offset-transparent transition'
                    : undefined
                }
              >
                <MessageItem
                  node={node}
                  branchInfo={getBranchSiblingInfo(conversation, node.id)}
                  showTokenBadges={showTokenBadges}
                  isGenerating={isGenerating}
                  ttsSupported={speech.supported}
                  isSpeaking={speech.speakingNodeId === node.id}
                  onCopy={handleCopy}
                  onToggleSpeak={speech.toggleSpeak}
                  onSaveMemory={onSaveMemory}
                  onApplyProjectProposals={onApplyProjectProposals}
                  onEditAndResend={onEditAndResend}
                  onSwitchBranch={onSwitchBranch}
                  onRegenerate={onRegenerate}
                  onTweakImagePrompt={onTweakImagePrompt}
                  onOpenAiSettings={onOpenAiSettings}
                />
              </div>
            );
          })}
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
    </div>
  );
};
