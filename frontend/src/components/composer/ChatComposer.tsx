import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowUp,
  AtSign,
  Bot,
  ChevronDown,
  FileText,
  FolderPlus,
  Globe,
  Image as ImageIcon,
  Layers,
  MessageSquare,
  Mic,
  MicOff,
  Paperclip,
  Sparkles,
  Square,
  Terminal,
  Workflow,
  X,
} from 'lucide-react';
import type {
  AttachmentItem,
  IntelligenceMode,
  ModelCatalogEntry,
} from '@/types/bhaiai';

interface ChatComposerProps {
  mode: IntelligenceMode;
  modelId: string;
  models: ModelCatalogEntry[];
  sendWithEnter: boolean;
  isGenerating: boolean;
  onChangeMode: (mode: IntelligenceMode) => void;
  onChangeModel: (modelId: string) => void;
  onSubmit: (payload: {
    content: string;
    attachments: AttachmentItem[];
    contextPaths: string[];
  }) => void;
  onStop: () => void;
}

const MODE_CONFIG: Array<{
  id: IntelligenceMode;
  label: string;
  hint: string;
  icon: typeof MessageSquare;
}> = [
  { id: 'chat', label: 'Chat', hint: 'General conversation & ideas', icon: MessageSquare },
  { id: 'thinking', label: 'Thinking', hint: 'Deep reasoning & architecture', icon: Sparkles },
  { id: 'developer', label: 'Developer', hint: 'Coding, debugging & refactoring', icon: Terminal },
  { id: 'project', label: 'Project', hint: 'End-to-end project execution', icon: Layers },
  { id: 'research', label: 'Research', hint: 'Web search & deep research', icon: Globe },
  { id: 'automation', label: 'Automation', hint: 'Permissioned system tasks', icon: Workflow },
];

function createAttachmentId(): string {
  return `att_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

async function fileToAttachment(file: File): Promise<AttachmentItem> {
  const isImage = file.type.startsWith('image/');
  if (isImage) {
    const previewUrl = await new Promise<string | undefined>((resolve) => {
      const reader = new FileReader();
      reader.onload = () =>
        resolve(typeof reader.result === 'string' ? reader.result : undefined);
      reader.onerror = () => resolve(undefined);
      reader.readAsDataURL(file);
    });
    return {
      id: createAttachmentId(),
      name: file.name,
      size: file.size,
      mimeType: file.type,
      kind: 'image',
      previewUrl,
    };
  }

  const isTextLike =
    file.type.startsWith('text/') ||
    /\.(md|txt|json|ts|tsx|js|jsx|py|css|html|yaml|yml|toml|csv|sql)$/i.test(
      file.name,
    );
  let textSnippet: string | undefined;
  if (isTextLike && file.size <= 250_000) {
    try {
      const content = await file.text();
      textSnippet = content.slice(0, 4000);
    } catch {
      /* ignore unreadable file */
    }
  }

  return {
    id: createAttachmentId(),
    name: file.name,
    size: file.size,
    mimeType: file.type || 'application/octet-stream',
    kind: 'file',
    textSnippet,
  };
}

export const ChatComposer: React.FC<ChatComposerProps> = ({
  mode,
  modelId,
  models,
  sendWithEnter,
  isGenerating,
  onChangeMode,
  onChangeModel,
  onSubmit,
  onStop,
}) => {
  const [text, setText] = useState('');
  const [attachments, setAttachments] = useState<AttachmentItem[]>([]);
  const [contextPaths, setContextPaths] = useState<string[]>([]);
  const [contextInput, setContextInput] = useState('');
  const [showContextPopover, setShowContextPopover] = useState(false);
  const [showModelPopover, setShowModelPopover] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [listening, setListening] = useState(false);
  const [voiceNote, setVoiceNote] = useState<string | null>(null);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const recognitionRef = useRef<{ stop: () => void } | null>(null);

  // Automatic textarea height resize
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 210)}px`;
  }, [text]);

  useEffect(() => {
    return () => {
      recognitionRef.current?.stop();
    };
  }, []);

  const handleFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const processed = await Promise.all(Array.from(fileList).map(fileToAttachment));
    setAttachments((prev) => [...prev, ...processed]);
  };

  const handleAddContextPath = () => {
    const clean = contextInput.trim();
    if (!clean) return;
    if (!contextPaths.includes(clean)) {
      setContextPaths((prev) => [...prev, clean]);
    }
    setContextInput('');
    setShowContextPopover(false);
  };

  const handleSend = () => {
    if (isGenerating) return;
    if (!text.trim() && attachments.length === 0) return;
    onSubmit({
      content: text,
      attachments,
      contextPaths,
    });
    setText('');
    setAttachments([]);
    setContextPaths([]);
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
    }
  };

  const handleToggleVoice = () => {
    setVoiceNote(null);
    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      return;
    }

    const win = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onerror: () => void;
        onend: () => void;
        start: () => void;
        stop: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        onerror: () => void;
        onend: () => void;
        start: () => void;
        stop: () => void;
      };
    };

    const SpeechCtor = win.SpeechRecognition ?? win.webkitSpeechRecognition;
    if (!SpeechCtor) {
      setVoiceNote(
        'Browser speech recognition is unavailable here. Full multilingual STT (EN/HI/MR) attaches in Phase 10.',
      );
      return;
    }

    try {
      const rec = new SpeechCtor();
      rec.lang = 'en-IN';
      rec.interimResults = false;
      rec.onresult = (event) => {
        const transcript = event.results?.[0]?.[0]?.transcript ?? '';
        if (transcript) {
          setText((prev) => (prev ? `${prev} ${transcript}` : transcript));
        }
      };
      rec.onerror = () => {
        setListening(false);
        setVoiceNote('Microphone access denied or speech capture failed.');
      };
      rec.onend = () => setListening(false);
      recognitionRef.current = rec;
      rec.start();
      setListening(true);
    } catch {
      setListening(false);
      setVoiceNote('Could not start voice capture in this environment.');
    }
  };

  const currentModel = models.find((m) => m.id === modelId);
  const canSend = text.trim().length > 0 || attachments.length > 0;

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setDragActive(true);
      }}
      onDragLeave={() => setDragActive(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragActive(false);
        void handleFiles(e.dataTransfer.files);
      }}
      className="dia-glass-composer relative rounded-[var(--dia-radius-composer)] p-3 transition"
      style={{
        borderColor: dragActive ? 'var(--dia-accent)' : 'var(--dia-border)',
        boxShadow: dragActive
          ? '0 0 0 2px var(--dia-accent-soft), var(--dia-shadow-composer)'
          : 'var(--dia-shadow-composer)',
      }}
    >
      {/* Hidden native inputs */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        className="hidden"
        aria-label="Attach files"
        onChange={(e) => {
          void handleFiles(e.target.files);
          e.target.value = '';
        }}
      />
      <input
        ref={imageInputRef}
        type="file"
        multiple
        accept="image/*"
        className="hidden"
        aria-label="Attach images"
        onChange={(e) => {
          void handleFiles(e.target.files);
          e.target.value = '';
        }}
      />

      {/* Attachment & Context Chips */}
      {(attachments.length > 0 || contextPaths.length > 0) && (
        <div className="mb-2.5 flex flex-wrap gap-2">
          {attachments.map((att) => (
            <div
              key={att.id}
              className="flex items-center gap-2 rounded-[var(--dia-radius-card)] border px-2.5 py-1.5 text-xs"
              style={{
                background: 'var(--dia-bg-surface)',
                borderColor: 'var(--dia-border)',
              }}
            >
              {att.kind === 'image' && att.previewUrl ? (
                <img
                  src={att.previewUrl}
                  alt={att.name}
                  className="h-6 w-6 rounded object-cover"
                />
              ) : (
                <FileText size={14} style={{ color: 'var(--dia-accent)' }} />
              )}
              <span className="max-w-[140px] truncate">{att.name}</span>
              <button
                type="button"
                aria-label={`Remove ${att.name}`}
                onClick={() =>
                  setAttachments((prev) => prev.filter((item) => item.id !== att.id))
                }
                className="cursor-pointer opacity-70 hover:opacity-100"
              >
                <X size={13} />
              </button>
            </div>
          ))}

          {contextPaths.map((ctx) => (
            <div
              key={ctx}
              className="flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px]"
              style={{
                borderColor: 'var(--dia-accent-border)',
                background: 'var(--dia-accent-soft)',
                color: 'var(--dia-accent-text)',
                fontFamily: 'var(--font-mono)',
              }}
            >
              <FolderPlus size={12} />
              <span className="max-w-[160px] truncate">{ctx}</span>
              <button
                type="button"
                aria-label={`Remove context ${ctx}`}
                onClick={() =>
                  setContextPaths((prev) => prev.filter((item) => item !== ctx))
                }
                className="cursor-pointer"
              >
                <X size={12} />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Main Textarea */}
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
          dragActive
            ? 'Drop files or images here to attach…'
            : `Message bhaiAI (${MODE_CONFIG.find((m) => m.id === mode)?.label ?? 'Chat'} mode)…`
        }
        className="w-full resize-none bg-transparent px-1.5 py-1 text-[15px] leading-relaxed outline-none placeholder:opacity-60"
        style={{ color: 'var(--dia-text-primary)', maxHeight: '210px' }}
      />

      {voiceNote && (
        <div
          className="mt-2 flex items-center justify-between rounded-[var(--dia-radius-control)] border px-3 py-1.5 text-[11px]"
          style={{
            borderColor: 'var(--dia-border)',
            background: 'var(--dia-bg-surface)',
            color: 'var(--dia-text-muted)',
          }}
        >
          <span>{voiceNote}</span>
          <button
            type="button"
            onClick={() => setVoiceNote(null)}
            className="cursor-pointer ml-2"
            aria-label="Dismiss voice note"
          >
            <X size={12} />
          </button>
        </div>
      )}

      {/* Bottom Controls Row */}
      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-1.5">
        {/* Left: Attachment, Image, Context, Modes */}
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            title="Attach files"
            aria-label="Attach files"
            className="cursor-pointer rounded-full p-1.5 transition hover:bg-white/10"
            style={{ color: 'var(--dia-text-secondary)' }}
          >
            <Paperclip size={15} />
          </button>

          <button
            type="button"
            onClick={() => imageInputRef.current?.click()}
            title="Attach images"
            aria-label="Attach images"
            className="cursor-pointer rounded-full p-1.5 transition hover:bg-white/10"
            style={{ color: 'var(--dia-text-secondary)' }}
          >
            <ImageIcon size={15} />
          </button>

          {/* File/Folder Context Picker */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setShowContextPopover((s) => !s)}
              title="Add file or folder context"
              aria-label="Add file or folder context"
              className="cursor-pointer rounded-full p-1.5 transition hover:bg-white/10"
              style={{
                color:
                  contextPaths.length > 0
                    ? 'var(--dia-accent)'
                    : 'var(--dia-text-secondary)',
              }}
            >
              <AtSign size={15} />
            </button>

            {showContextPopover && (
              <div className="dia-glass-panel absolute bottom-11 left-0 z-40 w-72 rounded-[var(--dia-radius-card)] p-3">
                <div
                  className="mb-2 text-[11px] font-medium"
                  style={{ fontFamily: 'var(--font-display)' }}
                >
                  Attach File or Folder Context
                </div>
                <div className="flex gap-1.5">
                  <input
                    value={contextInput}
                    onChange={(e) => setContextInput(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && handleAddContextPath()}
                    placeholder="e.g. src/api or README.md"
                    aria-label="Context file or folder path"
                    className="min-w-0 flex-1 rounded-[var(--dia-radius-control)] border px-2.5 py-1.5 text-xs outline-none"
                    style={{
                      borderColor: 'var(--dia-border)',
                      background: 'var(--dia-bg-input)',
                      fontFamily: 'var(--font-mono)',
                    }}
                  />
                  <button
                    type="button"
                    onClick={handleAddContextPath}
                    className="cursor-pointer rounded-[var(--dia-radius-control)] px-2.5 py-1.5 text-xs font-medium text-white"
                    style={{ background: 'var(--dia-gradient-cta)' }}
                  >
                    Add
                  </button>
                </div>
              </div>
            )}
          </div>

          <div
            className="mx-0.5 hidden h-4 w-px sm:block"
            style={{ background: 'var(--dia-border)' }}
          />

          {/* Intelligence / Execution Mode Pills */}
          <div className="flex flex-wrap items-center gap-1" role="group" aria-label="AI modes">
            {MODE_CONFIG.map((item) => {
              const Icon = item.icon;
              const active = mode === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onChangeMode(item.id)}
                  title={item.hint}
                  aria-pressed={active}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-full border px-2 py-1 text-[11px] font-medium transition"
                  style={{
                    borderColor: active
                      ? 'var(--dia-accent-border)'
                      : 'var(--dia-border-subtle)',
                    background: active ? 'var(--dia-accent-soft)' : 'transparent',
                    color: active ? 'var(--dia-accent-text)' : 'var(--dia-text-muted)',
                  }}
                >
                  <Icon size={12} />
                  <span className="hidden sm:inline">{item.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Right: Quick Model Chip + Voice Input + Send / Stop */}
        <div className="flex items-center gap-1">
          <div className="relative">
            <button
              type="button"
              onClick={() => setShowModelPopover((o) => !o)}
              className="hidden sm:inline-flex cursor-pointer items-center gap-1 rounded-full border px-2 py-1 text-[11px] transition hover:bg-white/8"
              style={{
                borderColor: 'var(--dia-border-subtle)',
                color: 'var(--dia-text-muted)',
                fontFamily: 'var(--font-mono)',
              }}
              title="Switch AI model"
            >
              <Bot size={11} />
              <span className="max-w-[92px] truncate">
                {currentModel?.display_name ?? modelId}
              </span>
              <ChevronDown size={11} />
            </button>

            {showModelPopover && (
              <div className="dia-glass-panel absolute bottom-10 right-0 z-40 w-60 rounded-[var(--dia-radius-card)] p-1.5">
                {models.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      onChangeModel(m.id);
                      setShowModelPopover(false);
                    }}
                    className="flex w-full cursor-pointer items-center justify-between rounded-[var(--dia-radius-control)] px-2.5 py-1.5 text-left text-xs transition hover:bg-white/10"
                    style={{
                      color:
                        m.id === modelId
                          ? 'var(--dia-accent-text)'
                          : 'var(--dia-text-secondary)',
                    }}
                  >
                    <span className="truncate">{m.display_name}</span>
                    <span
                      className="text-[10px]"
                      style={{ fontFamily: 'var(--font-mono)', color: 'var(--dia-text-dim)' }}
                    >
                      {m.provider_id}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={handleToggleVoice}
            aria-pressed={listening}
            aria-label={listening ? 'Stop voice input' : 'Voice input'}
            title={listening ? 'Stop recording' : 'Voice input'}
            className="cursor-pointer rounded-full border p-2 transition"
            style={{
              borderColor: listening ? 'var(--dia-active-coral)' : 'transparent',
              background: listening ? 'rgba(244,63,94,0.16)' : 'transparent',
              color: listening ? 'var(--dia-active-coral)' : 'var(--dia-text-secondary)',
            }}
          >
            {listening ? <MicOff size={17} /> : <Mic size={17} />}
          </button>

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
              title="Send message"
              className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full text-white transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-35"
              style={{ background: 'var(--dia-gradient-cta)' }}
            >
              <ArrowUp size={17} />
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
