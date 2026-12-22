import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowUp,
  Bot,
  ChevronDown,
  Settings,
  Square,
} from 'lucide-react';
import type { LiveModelItem, ProviderId } from '@/types/bhaiai';

interface ChatComposerProps {
  providerId: ProviderId;
  modelId: string;
  models: LiveModelItem[];
  hasReadyProvider: boolean;
  checkingProviders: boolean;
  sendWithEnter: boolean;
  isGenerating: boolean;
  onChangeModel: (providerId: ProviderId, modelId: string) => void;
  onOpenAiSettings: () => void;
  onSubmit: (content: string) => void;
  onStop: () => void;
}

export const ChatComposer: React.FC<ChatComposerProps> = ({
  providerId,
  modelId,
  models,
  hasReadyProvider,
  checkingProviders,
  sendWithEnter,
  isGenerating,
  onChangeModel,
  onOpenAiSettings,
  onSubmit,
  onStop,
}) => {
  const [text, setText] = useState('');
  const [showModelPopover, setShowModelPopover] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 210)}px`;
  }, [text]);

  const handleSend = () => {
    if (isGenerating) return;
    const trimmed = text.trim();
    if (!trimmed) return;
    onSubmit(trimmed);
    setText('');
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
    }
  };

  const selectableModels = models.filter((m) => m.available);
  const currentModel = selectableModels.find(
    (m) => m.id === modelId && m.provider_id === providerId,
  );
  const canSend = text.trim().length > 0 && hasReadyProvider && !isGenerating;

  return (
    <div className="space-y-2">
      {!checkingProviders && !hasReadyProvider && (
        <div
          className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--dia-radius-card)] border border-amber-400/25 bg-amber-400/10 px-3.5 py-2 text-xs text-amber-200"
          role="status"
        >
          <span className="flex items-center gap-2">
            <AlertCircle size={15} className="shrink-0 text-amber-300" />
            <span>
              Google Gemini API key required to start chatting.
            </span>
          </span>
          <button
            type="button"
            onClick={onOpenAiSettings}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-[var(--dia-radius-control)] border border-amber-300/35 bg-amber-400/15 px-2.5 py-1 text-[11px] font-medium text-amber-100 hover:bg-amber-400/25"
          >
            <Settings size={12} /> Configure Gemini Key
          </button>
        </div>
      )}

      <div
        className="dia-glass-composer relative rounded-[var(--dia-radius-composer)] p-3 transition"
        style={{
          borderColor: 'var(--dia-border)',
          boxShadow: 'var(--dia-shadow-composer)',
        }}
      >
        <textarea
          ref={textareaRef}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
              e.preventDefault();
              handleSend();
              return;
            }
            if (e.key === 'Enter' && !e.shiftKey && sendWithEnter) {
              e.preventDefault();
              handleSend();
            }
          }}
          rows={1}
          aria-label="Message bhaiAI"
          placeholder={
            hasReadyProvider
              ? `Message ${currentModel?.display_name ?? 'Gemini'}…`
              : 'Add your Google Gemini API key in Settings -> AI Models to start chatting…'
          }
          className="w-full resize-none bg-transparent px-1.5 py-1 text-[15px] leading-relaxed outline-none placeholder:opacity-60"
          style={{ color: 'var(--dia-text-primary)', maxHeight: '210px' }}
        />

        <div className="mt-2 flex items-center justify-between gap-2">
          <div className="relative">
            <button
              type="button"
              onClick={() =>
                selectableModels.length > 0
                  ? setShowModelPopover((o) => !o)
                  : onOpenAiSettings()
              }
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] transition hover:bg-white/8"
              style={{
                borderColor: 'var(--dia-border-subtle)',
                color: 'var(--dia-text-muted)',
                fontFamily: 'var(--font-mono)',
              }}
              title="Switch Gemini model"
            >
              <Bot size={12} style={{ color: 'var(--dia-accent)' }} />
              <span className="max-w-[190px] truncate">
                {currentModel?.display_name ??
                  (selectableModels.length > 0 ? 'Select Gemini Model' : 'Gemini not configured')}
              </span>
              <ChevronDown size={11} />
            </button>

            {showModelPopover && selectableModels.length > 0 && (
              <div className="dia-glass-panel absolute bottom-10 left-0 z-40 w-72 rounded-[var(--dia-radius-card)] p-1.5">
                <div className="max-h-60 space-y-0.5 overflow-y-auto">
                  {selectableModels.map((m) => (
                    <button
                      key={`${m.provider_id}:${m.id}`}
                      type="button"
                      onClick={() => {
                        onChangeModel(m.provider_id, m.id);
                        setShowModelPopover(false);
                      }}
                      className="flex w-full cursor-pointer items-center justify-between rounded-[var(--dia-radius-control)] px-2.5 py-1.5 text-left text-xs transition hover:bg-white/10"
                      style={{
                        color:
                          m.id === modelId && m.provider_id === providerId
                            ? 'var(--dia-accent-text)'
                            : 'var(--dia-text-secondary)',
                      }}
                    >
                      <span className="truncate">{m.display_name}</span>
                      <span
                        className="ml-2 shrink-0 text-[10px]"
                        style={{ fontFamily: 'var(--font-mono)', color: 'var(--dia-text-dim)' }}
                      >
                        {m.is_free_tier ? 'Free' : 'Paid'}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            {isGenerating ? (
              <button
                type="button"
                onClick={onStop}
                aria-label="Stop generation"
                title="Stop generation"
                className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full bg-rose-500 text-white transition hover:brightness-110"
              >
                <Square size={14} fill="currentColor" />
              </button>
            ) : (
              <button
                type="button"
                onClick={handleSend}
                disabled={!canSend}
                aria-label="Send message"
                title={
                  hasReadyProvider
                    ? 'Send message'
                    : 'Configure Gemini API key first'
                }
                className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full text-white transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-35"
                style={{ background: 'var(--dia-gradient-cta)' }}
              >
                <ArrowUp size={17} />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
