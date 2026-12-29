import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowUp,
  Bot,
  ChevronDown,
  FileAudio,
  FileCode2,
  FileText,
  FileUp,
  Globe,
  ImagePlus,
  Loader2,
  Mic,
  MicOff,
  Plus,
  Settings,
  Sparkles,
  Square,
  Wand2,
  X,
} from 'lucide-react';
import { VOICE_LANGUAGES, useVoiceInput } from '@/hooks/useVoiceInput';
import { api } from '@/services/api';
import type {
  ChatAttachment,
  ComposerMode,
  ImageAspectRatio,
  ImageQuality,
  ImageStylePreset,
  LiveModelItem,
  PollinationsStatusResponse,
  ProviderId,
  ToneStyle,
  VoiceLanguage,
} from '@/types/bhaiai';
import type { ComposerDraftSeed } from '@/state/useAppStore';

const IMAGE_STYLES: Array<{
  id: ImageStylePreset;
  label: string;
  hint: string;
}> = [
  { id: 'realistic', label: 'Realistic Photo', hint: 'DSLR photography, natural skin & light' },
  { id: 'cinematic', label: 'Cinematic', hint: '35mm film still, dramatic lighting' },
  { id: 'portrait', label: 'Portrait', hint: '85mm f/1.4 shallow bokeh portrait' },
  { id: 'art', label: 'Digital Art', hint: 'Concept illustration & rich detail' },
  { id: '3d', label: '3D Render', hint: 'Octane / physically-based studio render' },
  { id: 'logo', label: 'Logo / Icon', hint: 'Clean minimal vector emblem' },
];

const CLARITY_STYLES: Array<{
  id: ToneStyle;
  shortLabel: string;
  label: string;
  hint: string;
}> = [
  {
    id: 'balanced',
    shortLabel: 'Clear',
    label: 'Clear & Structured',
    hint: 'Direct summary first, bullet points & examples',
  },
  {
    id: 'concise',
    shortLabel: 'Direct',
    label: 'Direct & Crisp',
    hint: 'Short bottom-line answer with zero filler',
  },
  {
    id: 'mentor',
    shortLabel: 'Step-by-Step',
    label: 'Step-by-Step Guide',
    hint: 'Easy numbered steps & plain-language explanation',
  },
  {
    id: 'technical',
    shortLabel: 'Technical',
    label: 'Technical Deep-Dive',
    hint: 'Architecture, edge cases & production code',
  },
];

const MAX_FILES_PER_MESSAGE = 6;
const MAX_FILE_BYTES = 15 * 1024 * 1024;

interface PendingAttachment {
  localId: string;
  name: string;
  sizeBytes: number;
  kind: 'image' | 'pdf' | 'audio' | 'text';
  localPreviewUrl?: string;
  status: 'uploading' | 'ready' | 'error';
  uploaded?: ChatAttachment;
  error?: string;
}

export interface ComposerSubmitOptions {
  mode: ComposerMode;
  webSearch: boolean;
  aspectRatio: ImageAspectRatio;
  imageStyle: ImageStylePreset;
  imageQuality: ImageQuality;
  imageModel?: string;
  autoEnhance: boolean;
}

interface ChatComposerProps {
  providerId: ProviderId;
  modelId: string;
  models: LiveModelItem[];
  pollinationsStatus?: PollinationsStatusResponse;
  hasReadyProvider: boolean;
  checkingProviders: boolean;
  sendWithEnter: boolean;
  voiceLanguage: VoiceLanguage;
  responseStyle: ToneStyle;
  isGenerating: boolean;
  composerDraftSeed?: ComposerDraftSeed | null;
  activeProjectName?: string | null;
  projectContextCount?: number;
  onClearProjectContext?: () => void;
  onChangeModel: (providerId: ProviderId, modelId: string) => void;
  onChangeVoiceLanguage: (lang: VoiceLanguage) => void;
  onChangeResponseStyle: (style: ToneStyle) => void;
  onOpenAiSettings: () => void;
  onSubmit: (
    content: string,
    attachments: ChatAttachment[] | undefined,
    options: ComposerSubmitOptions,
  ) => void;
  onStop: () => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function inferPreviewKind(file: Blob, name: string): PendingAttachment['kind'] {
  const mime = file.type.toLowerCase();
  const lowerName = name.toLowerCase();
  if (mime.startsWith('image/') || /\.(png|jpe?g|webp|gif)$/i.test(lowerName)) return 'image';
  if (mime === 'application/pdf' || lowerName.endsWith('.pdf')) return 'pdf';
  if (mime.startsWith('audio/') || /\.(mp3|wav|ogg|webm|m4a|aac|flac)$/i.test(lowerName)) {
    return 'audio';
  }
  return 'text';
}

export const ChatComposer: React.FC<ChatComposerProps> = ({
  providerId,
  modelId,
  models,
  pollinationsStatus,
  hasReadyProvider,
  checkingProviders,
  sendWithEnter,
  voiceLanguage,
  responseStyle,
  isGenerating,
  composerDraftSeed,
  activeProjectName = null,
  projectContextCount = 0,
  onClearProjectContext,
  onChangeModel,
  onChangeVoiceLanguage,
  onChangeResponseStyle,
  onOpenAiSettings,
  onSubmit,
  onStop,
}) => {
  const [text, setText] = useState('');
  const [mode, setMode] = useState<ComposerMode>('chat');
  const [webSearch, setWebSearch] = useState(false);
  const [aspectRatio, setAspectRatio] = useState<ImageAspectRatio>('1:1');
  const [imageStyle, setImageStyle] = useState<ImageStylePreset>('realistic');
  const [imageQuality, setImageQuality] = useState<ImageQuality>('standard');
  const [imageModel, setImageModel] = useState<string>('');
  const [autoEnhance, setAutoEnhance] = useState(true);
  const [attachments, setAttachments] = useState<PendingAttachment[]>([]);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [showAttachMenu, setShowAttachMenu] = useState(false);
  const [showModelPopover, setShowModelPopover] = useState(false);
  const [showStylePopover, setShowStylePopover] = useState(false);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const attachMenuRef = useRef<HTMLDivElement>(null);
  const modelPopoverRef = useRef<HTMLDivElement>(null);
  const stylePopoverRef = useRef<HTMLDivElement>(null);
  const previewUrlsRef = useRef<Set<string>>(new Set());

  const processFiles = async (incomingFiles: File[]) => {
    if (incomingFiles.length === 0) return;
    setUploadError(null);
    setShowAttachMenu(false);

    const remainingSlots = Math.max(0, MAX_FILES_PER_MESSAGE - attachments.length);
    if (remainingSlots === 0) {
      setUploadError(`You can attach up to ${MAX_FILES_PER_MESSAGE} files per message.`);
      return;
    }

    const accepted = incomingFiles.slice(0, remainingSlots);
    if (incomingFiles.length > remainingSlots) {
      setUploadError(`Only the first ${remainingSlots} file(s) were added (max ${MAX_FILES_PER_MESSAGE}).`);
    }

    for (const file of accepted) {
      if (file.size > MAX_FILE_BYTES) {
        setUploadError(`"${file.name}" exceeds the 15 MB upload limit.`);
        continue;
      }
      const localId = `att_local_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const kind = inferPreviewKind(file, file.name);
      const localPreviewUrl =
        kind === 'image' ? URL.createObjectURL(file) : undefined;
      if (localPreviewUrl) {
        previewUrlsRef.current.add(localPreviewUrl);
      }

      setAttachments((prev) => [
        ...prev,
        {
          localId,
          name: file.name || 'attachment',
          sizeBytes: file.size,
          kind,
          localPreviewUrl,
          status: 'uploading',
        },
      ]);

      try {
        const uploaded = await api.uploadAttachment(file, file.name);
        setAttachments((prev) =>
          prev.map((item) =>
            item.localId === localId
              ? {
                  ...item,
                  status: 'ready',
                  kind: uploaded.kind,
                  uploaded,
                }
              : item,
          ),
        );
      } catch (err) {
        const message =
          err instanceof Error ? err.message : `Failed to upload ${file.name}`;
        setAttachments((prev) => prev.filter((item) => item.localId !== localId));
        if (localPreviewUrl) {
          URL.revokeObjectURL(localPreviewUrl);
          previewUrlsRef.current.delete(localPreviewUrl);
        }
        setUploadError(message);
      }
    }
  };

  const handleAudioClipRecorded = async (blob: Blob, mimeType: string) => {
    const ext = mimeType.includes('ogg')
      ? 'ogg'
      : mimeType.includes('mp4')
        ? 'm4a'
        : 'webm';
    const file = new File([blob], `voice-note-${Date.now()}.${ext}`, {
      type: mimeType.split(';')[0] || 'audio/webm',
    });
    await processFiles([file]);
    textareaRef.current?.focus();
  };

  const voice = useVoiceInput({
    language: voiceLanguage,
    onTranscriptChange: (next) => setText(next),
    onAudioRecorded: handleAudioClipRecorded,
  });

  useEffect(() => {
    if (!composerDraftSeed) return;
    setText(composerDraftSeed.text);
    setMode(composerDraftSeed.mode);
    if (composerDraftSeed.style) setImageStyle(composerDraftSeed.style);
    if (composerDraftSeed.aspectRatio) setAspectRatio(composerDraftSeed.aspectRatio);
    if (composerDraftSeed.quality) setImageQuality(composerDraftSeed.quality);
    textareaRef.current?.focus();
  }, [composerDraftSeed]);

  useEffect(() => {
    if (pollinationsStatus?.ok && pollinationsStatus.configured) {
      setImageQuality((prev) => (prev === 'standard' ? 'hd' : prev));
    }
  }, [pollinationsStatus?.ok, pollinationsStatus?.configured]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 210)}px`;
  }, [text]);

  useEffect(() => {
    const onMouseDown = (event: MouseEvent) => {
      if (attachMenuRef.current && !attachMenuRef.current.contains(event.target as Node)) {
        setShowAttachMenu(false);
      }
      if (
        modelPopoverRef.current &&
        !modelPopoverRef.current.contains(event.target as Node)
      ) {
        setShowModelPopover(false);
      }
      if (
        stylePopoverRef.current &&
        !stylePopoverRef.current.contains(event.target as Node)
      ) {
        setShowStylePopover(false);
      }
    };
    document.addEventListener('mousedown', onMouseDown);
    return () => document.removeEventListener('mousedown', onMouseDown);
  }, []);

  useEffect(() => {
    const urls = previewUrlsRef.current;
    return () => {
      urls.forEach((u) => URL.revokeObjectURL(u));
      urls.clear();
    };
  }, []);

  const removeAttachment = (localId: string) => {
    setAttachments((prev) => {
      const target = prev.find((item) => item.localId === localId);
      if (target?.localPreviewUrl) {
        URL.revokeObjectURL(target.localPreviewUrl);
        previewUrlsRef.current.delete(target.localPreviewUrl);
      }
      if (target?.uploaded?.id) {
        void api.deleteAttachment(target.uploaded.id).catch(() => {});
      }
      return prev.filter((item) => item.localId !== localId);
    });
  };

  const readyAttachments = attachments
    .filter((item) => item.status === 'ready' && item.uploaded)
    .map((item) => item.uploaded!);
  const isUploading = attachments.some((item) => item.status === 'uploading');

  const handleSend = () => {
    if (isGenerating || isUploading) return;
    if (voice.isListening) {
      voice.stopListening();
    }
    const trimmed = text.trim();
    if (!trimmed && readyAttachments.length === 0) return;

    onSubmit(trimmed, readyAttachments.length > 0 ? readyAttachments : undefined, {
      mode,
      webSearch: mode === 'chat' && webSearch,
      aspectRatio,
      imageStyle,
      imageQuality,
      imageModel: imageModel || undefined,
      autoEnhance,
    });
    setText('');
    setUploadError(null);
    setAttachments((prev) => {
      prev.forEach((item) => {
        if (item.localPreviewUrl) {
          URL.revokeObjectURL(item.localPreviewUrl);
          previewUrlsRef.current.delete(item.localPreviewUrl);
        }
      });
      return [];
    });
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
    }
  };

  const selectableModels = models.filter((m) => m.available);
  const geminiReady = selectableModels.some((m) => m.provider_id === 'gemini');
  const currentModel = selectableModels.find(
    (m) => m.id === modelId && m.provider_id === providerId,
  );
  const isRememberCommand = /^\/remember\s+\S+/i.test(text.trim());
  const canSend =
    (text.trim().length > 0 || readyAttachments.length > 0) &&
    !isUploading &&
    (hasReadyProvider || mode === 'image' || isRememberCommand) &&
    !isGenerating;

  return (
    <div className="space-y-2">
      {!checkingProviders && !hasReadyProvider && (
        <div
          className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--dia-radius-card)] border border-amber-400/25 bg-amber-400/10 px-3.5 py-2 text-xs text-amber-200"
          role="status"
        >
          <span className="flex items-center gap-2">
            <AlertCircle size={15} className="shrink-0 text-amber-300" />
            <span>Add a Gemini, Groq, or OpenRouter API key to start chatting.</span>
          </span>
          <button
            type="button"
            onClick={onOpenAiSettings}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-[var(--dia-radius-control)] border border-amber-300/35 bg-amber-400/15 px-2.5 py-1 text-[11px] font-medium text-amber-100 hover:bg-amber-400/25"
          >
            <Settings size={12} /> Configure AI Key
          </button>
        </div>
      )}

      {(uploadError || voice.error) && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--dia-radius-card)] border border-rose-400/30 bg-rose-500/10 px-3 py-1.5 text-xs text-rose-200"
        >
          <span>{uploadError || voice.error}</span>
          <div className="flex items-center gap-2">
            {voice.error && voice.audioSupported && (
              <button
                type="button"
                onClick={() => {
                  voice.clearError();
                  void voice.startAudioRecording();
                }}
                className="cursor-pointer rounded border border-rose-300/30 px-2 py-0.5 text-[11px] hover:bg-rose-500/20"
              >
                Record Voice Clip
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setUploadError(null);
                voice.clearError();
              }}
              className="cursor-pointer underline"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      <input
        ref={imageInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        multiple
        className="hidden"
        aria-label="Upload images"
        onChange={(e) => {
          const picked = Array.from(e.target.files ?? []);
          e.target.value = '';
          void processFiles(picked);
        }}
      />
      <input
        ref={fileInputRef}
        type="file"
        accept=".pdf,.txt,.md,.csv,.json,.xml,.yaml,.yml,.html,.css,.js,.jsx,.ts,.tsx,.py,.java,.c,.cpp,.h,.cs,.go,.rs,.sql,.sh,.bat,.ps1,.toml,.ini,.log,.mp3,.wav,.ogg,.webm,.m4a,image/*"
        multiple
        className="hidden"
        aria-label="Upload files"
        onChange={(e) => {
          const picked = Array.from(e.target.files ?? []);
          e.target.value = '';
          void processFiles(picked);
        }}
      />

      <div
        onDragOver={(e) => {
          e.preventDefault();
          if (!isDragging) setIsDragging(true);
        }}
        onDragLeave={(e) => {
          e.preventDefault();
          if (e.currentTarget.contains(e.relatedTarget as Node)) return;
          setIsDragging(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragging(false);
          const dropped = Array.from(e.dataTransfer.files ?? []);
          void processFiles(dropped);
        }}
        className={`dia-glass-composer relative rounded-[var(--dia-radius-composer)] p-3 transition ${
          isDragging ? 'ring-2 ring-cyan-400/70' : ''
        }`}
        style={{
          borderColor: isDragging ? 'var(--dia-accent)' : 'var(--dia-border)',
          boxShadow: 'var(--dia-shadow-composer)',
        }}
      >
        {isDragging && (
          <div
            className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center rounded-[var(--dia-radius-composer)] backdrop-blur-[2px]"
            style={{ background: 'var(--dia-accent-soft)' }}
          >
            <span
              className="text-xs font-medium"
              style={{ color: 'var(--dia-accent-text)' }}
            >
              Drop images or files to attach (max 15 MB each)
            </span>
          </div>
        )}

        {voice.isListening && (
          <div
            className="mb-2.5 flex flex-wrap items-center justify-between gap-2 rounded-[var(--dia-radius-card)] border px-3 py-2 text-xs"
            style={{
              borderColor: 'var(--dia-accent-border)',
              background: 'var(--dia-accent-soft)',
            }}
          >
            <div className="flex items-center gap-2">
              <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-rose-400" />
              <span style={{ color: 'var(--dia-accent-text)' }}>
                {voice.mode === 'audio'
                  ? 'Recording voice note for Gemini…'
                  : 'Listening… speak your search or question'}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              {voice.mode === 'speech' &&
                VOICE_LANGUAGES.slice(0, 3).map((lang) => (
                  <button
                    key={lang.code}
                    type="button"
                    onClick={() => {
                      onChangeVoiceLanguage(lang.code);
                      voice.stopListening();
                      window.setTimeout(() => voice.startListening(text), 60);
                    }}
                    className="cursor-pointer rounded border px-1.5 py-0.5 text-[10px]"
                    style={{
                      fontFamily: 'var(--font-mono)',
                      borderColor:
                        voiceLanguage === lang.code
                          ? 'var(--dia-accent)'
                          : 'var(--dia-border-subtle)',
                      color:
                        voiceLanguage === lang.code
                          ? 'var(--dia-accent-text)'
                          : 'var(--dia-text-muted)',
                    }}
                    title={`Switch voice input to ${lang.label}`}
                  >
                    {lang.shortLabel}
                  </button>
                ))}
              <button
                type="button"
                onClick={() => voice.stopListening()}
                className="cursor-pointer rounded-[var(--dia-radius-control)] border px-2 py-0.5 text-[11px] font-medium"
                style={{
                  borderColor: 'var(--dia-border)',
                  color: 'var(--dia-text-primary)',
                }}
              >
                Stop
              </button>
            </div>
          </div>
        )}

        {attachments.length > 0 && (
          <div className="mb-2.5 flex flex-wrap gap-2">
            {attachments.map((item) => (
              <div
                key={item.localId}
                className="group relative flex items-center gap-2 rounded-[var(--dia-radius-card)] border px-2.5 py-1.5 text-xs"
                style={{
                  borderColor: 'var(--dia-border)',
                  background: 'var(--dia-bg-surface)',
                }}
              >
                {item.kind === 'image' && item.localPreviewUrl ? (
                  <img
                    src={item.localPreviewUrl}
                    alt={item.name}
                    className="h-10 w-10 rounded-md object-cover"
                  />
                ) : (
                  <div
                    className="flex h-9 w-9 items-center justify-center rounded-md border"
                    style={{
                      borderColor: 'var(--dia-border-subtle)',
                      color: 'var(--dia-accent)',
                    }}
                  >
                    {item.kind === 'audio' ? (
                      <FileAudio size={16} />
                    ) : item.kind === 'pdf' ? (
                      <FileText size={16} />
                    ) : (
                      <FileCode2 size={16} />
                    )}
                  </div>
                )}

                <div className="min-w-0 max-w-[165px]">
                  <div
                    className="truncate text-[11px] font-medium"
                    style={{ color: 'var(--dia-text-primary)' }}
                  >
                    {item.name}
                  </div>
                  <div
                    className="flex items-center gap-1 text-[10px]"
                    style={{
                      fontFamily: 'var(--font-mono)',
                      color: 'var(--dia-text-dim)',
                    }}
                  >
                    {item.status === 'uploading' && (
                      <Loader2 size={10} className="animate-spin" />
                    )}
                    <span>
                      {item.status === 'uploading'
                        ? 'Uploading…'
                        : `${item.kind.toUpperCase()} · ${formatBytes(item.sizeBytes)}`}
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => removeAttachment(item.localId)}
                  aria-label={`Remove ${item.name}`}
                  className="cursor-pointer rounded-full p-1 transition hover:bg-white/10"
                  style={{ color: 'var(--dia-text-muted)' }}
                >
                  <X size={12} />
                </button>
              </div>
            ))}
          </div>
        )}

        {activeProjectName && (
          <div
            className="mb-2 flex items-center justify-between gap-2 rounded-[var(--dia-radius-control)] border px-2.5 py-1 text-[11px]"
            style={{
              borderColor: 'var(--dia-accent-border)',
              background: 'var(--dia-accent-soft)',
              color: 'var(--dia-accent-text)',
            }}
          >
            <span className="truncate" style={{ fontFamily: 'var(--font-mono)' }}>
              Project: {activeProjectName}
              {projectContextCount > 0 ? ` · ${projectContextCount} file(s) attached` : ' · workspace tree linked'}
            </span>
            {onClearProjectContext && (
              <button
                type="button"
                onClick={onClearProjectContext}
                aria-label="Detach active project from chat"
                className="cursor-pointer hover:opacity-75"
              >
                <X size={12} />
              </button>
            )}
          </div>
        )}

        <textarea
          ref={textareaRef}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onPaste={(e) => {
            const pastedFiles: File[] = [];
            for (const item of Array.from(e.clipboardData?.items ?? [])) {
              if (item.kind === 'file') {
                const f = item.getAsFile();
                if (f) pastedFiles.push(f);
              }
            }
            if (pastedFiles.length > 0) {
              e.preventDefault();
              void processFiles(pastedFiles);
            }
          }}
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
            mode === 'image'
              ? 'Describe the image you want to create (e.g. futuristic neon skyline at night)…'
              : webSearch
                ? 'Ask anything to search the live web & cite sources…'
                : hasReadyProvider
                  ? `Message ${currentModel?.display_name ?? 'bhaiAI'}, drop files, or speak…`
                  : 'Add your Gemini, Groq, or OpenRouter API key in Settings -> AI Models…'
          }
          className="w-full resize-none bg-transparent px-1.5 py-1 text-[15px] leading-relaxed outline-none placeholder:opacity-60"
          style={{ color: 'var(--dia-text-primary)', maxHeight: '210px' }}
        />

        <div className="mt-2 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <div ref={attachMenuRef} className="relative">
              <button
                type="button"
                onClick={() => setShowAttachMenu((o) => !o)}
                aria-expanded={showAttachMenu}
                aria-haspopup="menu"
                aria-label="Add photos and files"
                title="Add photos & files (drag & drop or paste image supported)"
                className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border transition hover:bg-white/10"
                style={{
                  borderColor: 'var(--dia-border-subtle)',
                  color: 'var(--dia-text-secondary)',
                }}
              >
                <Plus size={15} />
              </button>

              {showAttachMenu && (
                <div
                  role="menu"
                  className="dia-glass-panel absolute bottom-10 left-0 z-40 w-64 rounded-[var(--dia-radius-card)] p-1.5"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setShowAttachMenu(false);
                      setMode('image');
                      setWebSearch(false);
                      textareaRef.current?.focus();
                    }}
                    className="flex w-full cursor-pointer items-center gap-2.5 rounded-[var(--dia-radius-control)] px-2.5 py-2 text-left text-xs transition hover:bg-white/10"
                    style={{ color: 'var(--dia-text-primary)' }}
                  >
                    <Wand2 size={15} style={{ color: 'var(--dia-accent)' }} />
                    <div>
                      <div className="font-medium">Create image</div>
                      <div className="text-[10px]" style={{ color: 'var(--dia-text-dim)' }}>
                        Generate AI artwork & visuals
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setShowAttachMenu(false);
                      imageInputRef.current?.click();
                    }}
                    className="flex w-full cursor-pointer items-center gap-2.5 rounded-[var(--dia-radius-control)] px-2.5 py-2 text-left text-xs transition hover:bg-white/10"
                    style={{ color: 'var(--dia-text-primary)' }}
                  >
                    <ImagePlus size={15} style={{ color: 'var(--dia-accent)' }} />
                    <div>
                      <div className="font-medium">Add photos & images</div>
                      <div className="text-[10px]" style={{ color: 'var(--dia-text-dim)' }}>
                        PNG, JPG, WebP, GIF or Ctrl+V paste
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setShowAttachMenu(false);
                      fileInputRef.current?.click();
                    }}
                    className="flex w-full cursor-pointer items-center gap-2.5 rounded-[var(--dia-radius-control)] px-2.5 py-2 text-left text-xs transition hover:bg-white/10"
                    style={{ color: 'var(--dia-text-primary)' }}
                  >
                    <FileUp size={15} style={{ color: 'var(--dia-accent)' }} />
                    <div>
                      <div className="font-medium">Upload files & documents</div>
                      <div className="text-[10px]" style={{ color: 'var(--dia-text-dim)' }}>
                        PDF, code, CSV, JSON, TXT, audio
                      </div>
                    </div>
                  </button>

                  {voice.audioSupported && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setShowAttachMenu(false);
                        void voice.startAudioRecording();
                      }}
                      className="flex w-full cursor-pointer items-center gap-2.5 rounded-[var(--dia-radius-control)] px-2.5 py-2 text-left text-xs transition hover:bg-white/10"
                      style={{ color: 'var(--dia-text-primary)' }}
                    >
                      <Mic size={15} style={{ color: 'var(--dia-accent)' }} />
                      <div>
                        <div className="font-medium">Record voice clip</div>
                        <div className="text-[10px]" style={{ color: 'var(--dia-text-dim)' }}>
                          Attach spoken audio directly to Gemini
                        </div>
                      </div>
                    </button>
                  )}
                </div>
              )}
            </div>

            {mode === 'image' ? (
              <div
                className="inline-flex flex-wrap items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px]"
                style={{
                  borderColor: 'var(--dia-accent-border)',
                  background: 'var(--dia-accent-soft)',
                  color: 'var(--dia-accent-text)',
                }}
              >
                <Wand2 size={12} />
                <select
                  aria-label="Image style preset"
                  value={imageStyle}
                  onChange={(e) => setImageStyle(e.target.value as ImageStylePreset)}
                  className="cursor-pointer bg-transparent font-medium outline-none"
                  title="Choose visual style preset"
                >
                  {IMAGE_STYLES.map((st) => (
                    <option key={st.id} value={st.id} style={{ color: '#0f172a' }}>
                      {st.label}
                    </option>
                  ))}
                </select>
                <span className="opacity-40">·</span>
                <select
                  aria-label="Image aspect ratio"
                  value={aspectRatio}
                  onChange={(e) => setAspectRatio(e.target.value as ImageAspectRatio)}
                  className="cursor-pointer bg-transparent text-[10px] outline-none"
                  style={{ fontFamily: 'var(--font-mono)' }}
                  title="Aspect ratio"
                >
                  <option value="1:1" style={{ color: '#0f172a' }}>1:1</option>
                  <option value="16:9" style={{ color: '#0f172a' }}>16:9</option>
                  <option value="9:16" style={{ color: '#0f172a' }}>9:16</option>
                  <option value="4:3" style={{ color: '#0f172a' }}>4:3</option>
                  <option value="3:2" style={{ color: '#0f172a' }}>3:2</option>
                </select>
                <span className="opacity-40">·</span>
                <select
                  aria-label="Image resolution quality"
                  value={imageQuality}
                  onChange={(e) => setImageQuality(e.target.value as ImageQuality)}
                  className="cursor-pointer bg-transparent text-[10px] outline-none"
                  style={{ fontFamily: 'var(--font-mono)' }}
                  title="Resolution (Standard 512-768px fast, HD 1024px+)"
                >
                  <option value="standard" style={{ color: '#0f172a' }}>Fast</option>
                  <option value="hd" style={{ color: '#0f172a' }}>HD 1024</option>
                </select>
                {pollinationsStatus?.ok && pollinationsStatus.models.length > 0 && (
                  <>
                    <span className="opacity-40">·</span>
                    <select
                      aria-label="Studio image model"
                      value={imageModel}
                      onChange={(e) => setImageModel(e.target.value)}
                      className="cursor-pointer bg-transparent text-[10px] outline-none"
                      style={{ fontFamily: 'var(--font-mono)' }}
                      title="Select Pollinations Studio model"
                    >
                      <option value="" style={{ color: '#0f172a' }}>FLUX.2 Klein</option>
                      {pollinationsStatus.models.map((m) => (
                        <option key={m.id} value={m.id} style={{ color: '#0f172a' }}>
                          {m.name}
                        </option>
                      ))}
                    </select>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => setAutoEnhance((v) => !v)}
                  aria-pressed={autoEnhance}
                  title="Auto-enhance English/Marathi/Hindi prompt with photography & lighting details"
                  className={`cursor-pointer rounded px-1.5 py-0.5 text-[10px] transition ${
                    autoEnhance ? 'bg-white/15 font-semibold' : 'opacity-55'
                  }`}
                >
                  ✨ Enhance
                </button>
                <button
                  type="button"
                  onClick={() => setMode('chat')}
                  aria-label="Exit Create image mode"
                  title="Exit Create image mode"
                  className="cursor-pointer rounded-full p-0.5 hover:bg-white/15"
                >
                  <X size={11} />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setMode('image');
                  setWebSearch(false);
                  textareaRef.current?.focus();
                }}
                aria-label="Toggle Create image mode"
                title="Switch to Create image studio"
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] transition hover:bg-white/8"
                style={{
                  borderColor: 'var(--dia-border-subtle)',
                  color: 'var(--dia-text-secondary)',
                }}
              >
                <Wand2 size={12} style={{ color: 'var(--dia-accent)' }} />
                <span>Create image</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                if (!geminiReady && hasReadyProvider) {
                  setUploadError(
                    'Live Web Search requires a Google Gemini API key. Configure Gemini in Settings -> AI Models.',
                  );
                  return;
                }
                setMode('chat');
                setWebSearch((prev) => !prev);
                textareaRef.current?.focus();
              }}
              aria-pressed={mode === 'chat' && webSearch}
              aria-label="Toggle live Web Search"
              title={
                geminiReady || !hasReadyProvider
                  ? 'Ground answers with live Google Search & clickable source links'
                  : 'Add a Google Gemini key in Settings -> AI Models to enable Web Search'
              }
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] transition hover:bg-white/8"
              style={
                mode === 'chat' && webSearch
                  ? {
                      borderColor: 'var(--dia-accent-border)',
                      background: 'var(--dia-accent-soft)',
                      color: 'var(--dia-accent-text)',
                    }
                  : {
                      borderColor: 'var(--dia-border-subtle)',
                      color: 'var(--dia-text-secondary)',
                    }
              }
            >
              <Globe size={12} style={{ color: 'var(--dia-accent)' }} />
              <span>Search</span>
            </button>

            <div ref={stylePopoverRef} className="relative">
              <button
                type="button"
                onClick={() => setShowStylePopover((o) => !o)}
                aria-expanded={showStylePopover}
                aria-haspopup="menu"
                aria-label="Answer clarity style"
                title="Choose how clearly and concisely bhaiAI structures answers"
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] transition hover:bg-white/8"
                style={{
                  borderColor: 'var(--dia-border-subtle)',
                  color: 'var(--dia-text-secondary)',
                }}
              >
                <Sparkles size={12} style={{ color: 'var(--dia-accent)' }} />
                <span>
                  {CLARITY_STYLES.find((s) => s.id === responseStyle)?.shortLabel ?? 'Clear'}
                </span>
                <ChevronDown size={11} />
              </button>

              {showStylePopover && (
                <div
                  role="menu"
                  className="dia-glass-panel absolute bottom-10 left-0 z-40 w-64 rounded-[var(--dia-radius-card)] p-1.5"
                >
                  {CLARITY_STYLES.map((styleItem) => (
                    <button
                      key={styleItem.id}
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        onChangeResponseStyle(styleItem.id);
                        setShowStylePopover(false);
                      }}
                      className="flex w-full cursor-pointer flex-col rounded-[var(--dia-radius-control)] px-2.5 py-1.5 text-left transition hover:bg-white/10"
                      style={{
                        color:
                          styleItem.id === responseStyle
                            ? 'var(--dia-accent-text)'
                            : 'var(--dia-text-primary)',
                      }}
                    >
                      <span className="text-xs font-medium">{styleItem.label}</span>
                      <span className="text-[10px]" style={{ color: 'var(--dia-text-dim)' }}>
                        {styleItem.hint}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div ref={modelPopoverRef} className="relative">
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
                title="Switch Cloud AI model"
              >
                <Bot size={12} style={{ color: 'var(--dia-accent)' }} />
                <span className="max-w-[165px] truncate">
                  {currentModel?.display_name ??
                    (selectableModels.length > 0
                      ? 'Select AI Model'
                      : 'AI key required')}
                </span>
                <ChevronDown size={11} />
              </button>

              {showModelPopover && selectableModels.length > 0 && (
                <div className="dia-glass-panel absolute bottom-10 left-0 z-40 w-80 rounded-[var(--dia-radius-card)] p-1.5">
                  <div className="max-h-60 space-y-0.5 overflow-y-auto">
                    {selectableModels.map((m) => (
                      <button
                        key={`${m.provider_id}:${m.id}`}
                        type="button"
                        onClick={() => {
                          onChangeModel(m.provider_id, m.id);
                          setShowModelPopover(false);
                        }}
                        className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-[var(--dia-radius-control)] px-2.5 py-1.5 text-left text-xs transition hover:bg-white/10"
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
                          style={{
                            fontFamily: 'var(--font-mono)',
                            color: 'var(--dia-text-dim)',
                          }}
                        >
                          {m.provider_name.replace(' API', '').replace('Google ', '')} ·{' '}
                          {m.is_free_tier ? 'Free' : 'Paid'}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            {voice.voiceSupported && !isGenerating && (
              <button
                type="button"
                onClick={() => voice.toggleListening(text)}
                aria-label={voice.isListening ? 'Stop voice input' : 'Voice input & search'}
                aria-pressed={voice.isListening}
                title={
                  voice.isListening
                    ? 'Stop voice input'
                    : `Voice input (${VOICE_LANGUAGES.find((l) => l.code === voiceLanguage)?.label ?? voiceLanguage})`
                }
                className={`flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border transition ${
                  voice.isListening
                    ? 'border-rose-400/50 bg-rose-500/20 text-rose-300'
                    : 'hover:bg-white/10'
                }`}
                style={
                  voice.isListening
                    ? undefined
                    : {
                        borderColor: 'var(--dia-border-subtle)',
                        color: 'var(--dia-text-secondary)',
                      }
                }
              >
                {voice.isListening ? <MicOff size={15} /> : <Mic size={16} />}
              </button>
            )}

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
                  isUploading
                    ? 'Waiting for file upload to finish…'
                    : hasReadyProvider
                      ? 'Send message'
                      : 'Configure Cloud AI key first'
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
