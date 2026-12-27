import React, { useEffect, useRef, useState } from 'react';
import { ArrowDown } from 'lucide-react';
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
  const speech = useSpeechSynthesis(voiceLanguage);

  const lastMessageContent = messages[messages.length - 1]?.content ?? '';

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
    </div>
  );
};
