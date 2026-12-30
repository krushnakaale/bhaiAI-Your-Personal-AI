import React, { useState } from 'react';
import {
  Activity,
  Brain,
  Check,
  CheckCircle2,
  Cpu,
  Database,
  Download,
  Info,
  KeyRound,
  Loader2,
  Lock,
  LogOut,
  Palette,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Power,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserCheck,
  Wifi,
  X,
} from 'lucide-react';
import { api } from '@/services/api';
import type {
  BhaiAISettings,
  DeepPartial,
  DiaAtmosphere,
  KrutixUserItem,
  MemoryCategory,
  MemoryItem,
  PollinationsStatusResponse,
  ProviderId,
  ProviderStatusItem,
  ProvidersStatusResponse,
  SettingsSectionId,
  ThemeMode,
  UsageStatsResponse,
  VoiceLanguage,
} from '@/types/bhaiai';

interface SettingsModalProps {
  initialSection: SettingsSectionId;
  settings: BhaiAISettings;
  providersStatus: ProvidersStatusResponse;
  pollinationsStatus?: PollinationsStatusResponse;
  usageStats: UsageStatsResponse | null;
  memories?: MemoryItem[];
  persistedChatCount?: number;
  backendOnline: boolean;
  syncError: string | null;
  authUser?: KrutixUserItem | null;
  onOpenAuthModal?: (intent: 'login' | 'register') => void;
  onLogout?: () => void;
  onClose: () => void;
  onUpdate: (patch: DeepPartial<BhaiAISettings>) => Promise<void>;
  onReset: () => Promise<void>;
  onRefreshProviders: () => Promise<ProvidersStatusResponse>;
  onRefreshPollinations?: () => Promise<PollinationsStatusResponse>;
  onResetUsage: () => Promise<void>;
  onClearChats?: () => Promise<void>;
  onAddMemory?: (payload: {
    content: string;
    category?: MemoryCategory;
    pinned?: boolean;
  }) => Promise<MemoryItem>;
  onUpdateMemory?: (
    memoryId: string,
    payload: { content?: string; category?: MemoryCategory; pinned?: boolean },
  ) => Promise<MemoryItem>;
  onDeleteMemory?: (memoryId: string) => Promise<void>;
  onClearMemories?: () => Promise<void>;
}

const SECTIONS: Array<{
  id: SettingsSectionId;
  label: string;
  icon: typeof Power;
}> = [
  { id: 'general', label: 'General', icon: Power },
  { id: 'appearance', label: 'Appearance', icon: Palette },
  { id: 'ai_models', label: 'AI Models', icon: Cpu },
  { id: 'personalization', label: 'Personalization', icon: UserCheck },
  { id: 'custom_instructions', label: 'Custom Instructions', icon: Sparkles },
  { id: 'memory', label: 'Personal Memory', icon: Brain },
  { id: 'data_management', label: 'Data Management', icon: Database },
  { id: 'about', label: 'About bhaiAI', icon: Info },
];

const ATMOSPHERES: Array<{ id: DiaAtmosphere; label: string; swatch: string }> = [
  { id: 'charcoal', label: 'Charcoal (Cyan/Indigo)', swatch: '#22d3ee' },
  { id: 'celestial', label: 'Celestial', swatch: '#38bdf8' },
  { id: 'violet', label: 'Violet', swatch: '#c084fc' },
  { id: 'crimson', label: 'Crimson', swatch: '#fb7185' },
  { id: 'emerald', label: 'Emerald', swatch: '#34d399' },
  { id: 'gold', label: 'Gold', swatch: '#fbbf24' },
  { id: 'rose', label: 'Rose', swatch: '#f472b6' },
];

const Group: React.FC<{ title: string; hint?: string; children: React.ReactNode }> = ({
  title,
  hint,
  children,
}) => (
  <section className="space-y-2">
    <div>
      <h4
        className="text-[10px] font-semibold uppercase tracking-widest"
        style={{ fontFamily: 'var(--font-mono)', color: 'var(--dia-text-muted)' }}
      >
        {title}
      </h4>
      {hint && (
        <p className="mt-0.5 text-[11px]" style={{ color: 'var(--dia-text-dim)' }}>
          {hint}
        </p>
      )}
    </div>
    <div
      className="divide-y rounded-[var(--dia-radius-card)] border"
      style={{
        borderColor: 'var(--dia-border)',
        background: 'var(--dia-bg-surface)',
      }}
    >
      {children}
    </div>
  </section>
);

const Row: React.FC<{
  label: string;
  description?: string;
  children: React.ReactNode;
}> = ({ label, description, children }) => (
  <div
    className="flex items-center justify-between gap-4 px-4 py-3"
    style={{ borderColor: 'var(--dia-border-subtle)' }}
  >
    <div className="min-w-0">
      <div className="text-xs font-medium" style={{ color: 'var(--dia-text-primary)' }}>
        {label}
      </div>
      {description && (
        <div
          className="mt-0.5 text-[11px] leading-snug"
          style={{ color: 'var(--dia-text-dim)' }}
        >
          {description}
        </div>
      )}
    </div>
    <div className="shrink-0">{children}</div>
  </div>
);

const Switch: React.FC<{
  checked: boolean;
  label: string;
  onChange: (next: boolean) => void;
}> = ({ checked, label, onChange }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={label}
    onClick={() => onChange(!checked)}
    className="h-5 w-10 cursor-pointer rounded-full p-0.5 transition-colors"
    style={{
      background: checked ? 'var(--dia-accent-strong)' : 'var(--dia-bg-surface-hover)',
    }}
  >
    <div
      className={`h-4 w-4 rounded-full bg-white shadow transition-transform ${
        checked ? 'translate-x-5' : 'translate-x-0'
      }`}
    />
  </button>
);

const SelectControl: React.FC<{
  value: string;
  label: string;
  options: Array<[string, string]>;
  onChange: (value: string) => void;
}> = ({ value, label, options, onChange }) => (
  <select
    aria-label={label}
    value={value}
    onChange={(e) => onChange(e.target.value)}
    className="cursor-pointer rounded-[var(--dia-radius-control)] border px-2.5 py-1.5 text-xs outline-none"
    style={{
      borderColor: 'var(--dia-border)',
      background: 'var(--dia-bg-input)',
      color: 'var(--dia-text-primary)',
    }}
  >
    {options.map(([optVal, optLabel]) => (
      <option key={optVal} value={optVal} style={{ color: '#0f172a', background: '#fff' }}>
        {optLabel}
      </option>
    ))}
  </select>
);

const CLOUD_PROVIDER_CARDS: Array<{
  id: ProviderId;
  title: string;
  hint: string;
  placeholderNew: string;
  placeholderReplace: string;
  inputAriaLabel: string;
  removeAriaLabel: string;
}> = [
  {
    id: 'gemini',
    title: 'Google Gemini API (Primary Multimodal Provider)',
    hint: 'Encrypted locally via OS vault/DPAPI. Supports fast Flash streaming, PDFs, audio, images & Imagen.',
    placeholderNew: 'AIza...',
    placeholderReplace: 'Paste a new Gemini API key to replace stored key',
    inputAriaLabel: 'Gemini API key',
    removeAriaLabel: 'Remove stored Gemini API key',
  },
  {
    id: 'groq',
    title: 'Groq API (Ultra-Fast Cloud Inference)',
    hint: 'Instant streaming on free-tier Groq cloud models (Llama 3.3, Llama 4, Qwen, DeepSeek).',
    placeholderNew: 'gsk_...',
    placeholderReplace: 'Paste a new Groq API key to replace stored key',
    inputAriaLabel: 'Groq API key',
    removeAriaLabel: 'Remove stored Groq API key',
  },
  {
    id: 'openrouter',
    title: 'OpenRouter API (Multi-Model Cloud Router)',
    hint: 'Unified router for free-tier (:free) and optional flagship cloud models.',
    placeholderNew: 'sk-or-v1-...',
    placeholderReplace: 'Paste a new OpenRouter API key to replace stored key',
    inputAriaLabel: 'OpenRouter API key',
    removeAriaLabel: 'Remove stored OpenRouter API key',
  },
];

const ProviderCredentialCard: React.FC<{
  config: (typeof CLOUD_PROVIDER_CARDS)[number];
  provider?: ProviderStatusItem;
  onRefreshProviders: () => Promise<ProvidersStatusResponse>;
}> = ({ config, provider, onRefreshProviders }) => {
  const [keyInput, setKeyInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const handleVerify = async () => {
    const key = keyInput.trim();
    if (!key || busy) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await api.verifyProviderKey(config.id, key, true);
      setFeedback({ ok: res.ok, text: res.message });
      if (res.ok) {
        setKeyInput('');
        await onRefreshProviders();
      }
    } catch (err) {
      setFeedback({
        ok: false,
        text: err instanceof Error ? err.message : `Failed to verify ${config.title}.`,
      });
    } finally {
      setBusy(false);
    }
  };

  const handleTest = async () => {
    if (busy) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await api.testSavedProvider(config.id);
      setFeedback({ ok: res.ok, text: res.message });
      await onRefreshProviders();
    } catch (err) {
      setFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'Connectivity test failed.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleRemove = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      await api.deleteProviderKey(config.id);
      await onRefreshProviders();
      setFeedback({ ok: true, text: `Stored ${config.id.toUpperCase()} API key removed.` });
    } catch (err) {
      setFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'Could not remove API key.',
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Group title={config.title} hint={config.hint}>
      <div className="space-y-3 p-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <KeyRound size={15} style={{ color: 'var(--dia-accent)' }} />
            <div>
              <div className="text-xs font-medium">API Credential</div>
              <div className="text-[11px]" style={{ color: 'var(--dia-text-dim)' }}>
                {provider?.message || 'Enter your API key to verify and discover models.'}
              </div>
            </div>
          </div>
          <span
            className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[10px] uppercase ${
              provider?.status === 'ready'
                ? 'border-emerald-400/30 bg-emerald-400/10 text-emerald-300'
                : provider?.configured
                  ? 'border-rose-400/30 bg-rose-400/10 text-rose-300'
                  : 'border-amber-400/30 bg-amber-400/10 text-amber-300'
            }`}
            style={{ fontFamily: 'var(--font-mono)' }}
          >
            {provider?.status === 'ready'
              ? `Ready (${provider.model_count})`
              : provider?.configured
                ? 'Error'
                : 'Optional'}
          </span>
        </div>

        <div className="flex flex-wrap gap-2">
          <input
            type="password"
            value={keyInput}
            onChange={(e) => setKeyInput(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && void handleVerify()}
            placeholder={
              provider?.configured ? config.placeholderReplace : config.placeholderNew
            }
            autoComplete="off"
            spellCheck={false}
            aria-label={config.inputAriaLabel}
            className="min-w-0 flex-1 rounded-[var(--dia-radius-control)] border px-3 py-2 text-xs outline-none"
            style={{
              borderColor: 'var(--dia-border)',
              background: 'var(--dia-bg-input)',
              fontFamily: 'var(--font-mono)',
            }}
          />
          <button
            type="button"
            onClick={() => void handleVerify()}
            disabled={busy || !keyInput.trim()}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-[var(--dia-radius-control)] px-3.5 py-2 text-xs font-medium text-white disabled:opacity-40"
            style={{ background: 'var(--dia-gradient-cta)' }}
          >
            {busy ? <Loader2 size={13} className="animate-spin" /> : <CheckCircle2 size={13} />}
            Verify & Save
          </button>

          {provider?.configured && (
            <>
              <button
                type="button"
                onClick={() => void handleTest()}
                disabled={busy}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-[var(--dia-radius-control)] border px-3 py-2 text-xs"
                style={{ borderColor: 'var(--dia-border)' }}
              >
                <Wifi size={13} /> Test Connection
              </button>
              <button
                type="button"
                onClick={() => void handleRemove()}
                disabled={busy}
                aria-label={config.removeAriaLabel}
                className="inline-flex cursor-pointer items-center gap-1 rounded-[var(--dia-radius-control)] border border-rose-500/30 bg-rose-500/10 px-2.5 py-2 text-xs text-rose-300"
              >
                <Trash2 size={13} /> Remove
              </button>
            </>
          )}
        </div>

        {feedback && (
          <p className={`text-[11px] ${feedback.ok ? 'text-emerald-300' : 'text-rose-300'}`}>
            {feedback.text}
          </p>
        )}
      </div>
    </Group>
  );
};

export const SettingsModal: React.FC<SettingsModalProps> = ({
  initialSection,
  settings,
  providersStatus,
  pollinationsStatus,
  usageStats,
  memories = [],
  persistedChatCount = 0,
  backendOnline,
  syncError,
  authUser = null,
  onOpenAuthModal,
  onLogout,
  onClose,
  onUpdate,
  onReset,
  onRefreshProviders,
  onRefreshPollinations,
  onResetUsage,
  onClearChats,
  onAddMemory,
  onUpdateMemory,
  onDeleteMemory,
  onClearMemories,
}) => {
  const [section, setSection] = useState<SettingsSectionId>(initialSection);
  const [confirmClearChats, setConfirmClearChats] = useState(false);

  const [memoryInput, setMemoryInput] = useState('');
  const [memoryCategory, setMemoryCategory] = useState<MemoryCategory>('fact');
  const [memorySearch, setMemorySearch] = useState('');
  const [memoryError, setMemoryError] = useState<string | null>(null);
  const [memoryBusy, setMemoryBusy] = useState(false);
  const [editingMemoryId, setEditingMemoryId] = useState<string | null>(null);
  const [editingMemoryDraft, setEditingMemoryDraft] = useState('');
  const [confirmClearMemories, setConfirmClearMemories] = useState(false);

  const [pollKeyInput, setPollKeyInput] = useState('');
  const [pollBusy, setPollBusy] = useState(false);
  const [pollFeedback, setPollFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const handleVerifyPollinations = async () => {
    const key = pollKeyInput.trim();
    if (!key || pollBusy) return;
    setPollBusy(true);
    setPollFeedback(null);
    try {
      const res = await api.verifyPollinationsKey(key, true);
      setPollFeedback({ ok: res.ok, text: res.message });
      if (res.ok) {
        setPollKeyInput('');
        await onRefreshPollinations?.();
      }
    } catch (err) {
      setPollFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'Failed to verify Pollinations API key.',
      });
    } finally {
      setPollBusy(false);
    }
  };

  const handleTestPollinations = async () => {
    if (pollBusy) return;
    setPollBusy(true);
    setPollFeedback(null);
    try {
      const res = await api.testSavedPollinations();
      setPollFeedback({ ok: res.ok, text: res.message });
      await onRefreshPollinations?.();
    } catch (err) {
      setPollFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'Pollinations test failed.',
      });
    } finally {
      setPollBusy(false);
    }
  };

  const handleRemovePollinations = async () => {
    setPollBusy(true);
    setPollFeedback(null);
    try {
      await api.deletePollinationsKey();
      await onRefreshPollinations?.();
      setPollFeedback({
        ok: true,
        text: 'Stored Pollinations key removed. Using free Classic mode.',
      });
    } catch (err) {
      setPollFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'Could not remove Pollinations key.',
      });
    } finally {
      setPollBusy(false);
    }
  };

  const exportSettingsFile = () => {
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(settings, null, 2)], { type: 'application/json' }),
    );
    const a = document.createElement('a');
    a.href = url;
    a.download = 'bhaiai-settings.json';
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Settings"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 backdrop-blur-sm"
      style={{ background: 'var(--dia-backdrop-dim)' }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="dia-glass-modal flex h-[min(86vh,740px)] w-full max-w-4xl flex-col overflow-hidden rounded-[var(--dia-radius-modal)]"
      >
        <div
          className="flex items-center justify-between border-b px-5 py-4"
          style={{ borderColor: 'var(--dia-border-subtle)' }}
        >
          <div>
            <h2 className="text-lg font-semibold" style={{ fontFamily: 'var(--font-display)' }}>
              Settings
            </h2>
            <p className="text-[11px]" style={{ color: 'var(--dia-text-muted)' }}>
              {backendOnline
                ? 'Synced with local SQLite backend'
                : syncError ?? 'Local cache active (start FastAPI backend to sync)'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="cursor-pointer rounded-[var(--dia-radius-control)] p-2 transition hover:bg-white/10"
            style={{ color: 'var(--dia-text-muted)' }}
          >
            <X size={18} />
          </button>
        </div>

        <div className="flex min-h-0 flex-1 flex-col sm:flex-row">
          <nav
            aria-label="Settings sections"
            className="flex shrink-0 gap-1 overflow-x-auto border-b p-2.5 sm:w-52 sm:flex-col sm:overflow-y-auto sm:border-b-0 sm:border-r"
            style={{ borderColor: 'var(--dia-border-subtle)' }}
          >
            {SECTIONS.map((item) => {
              const Icon = item.icon;
              const active = section === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSection(item.id)}
                  aria-current={active ? 'page' : undefined}
                  className="flex shrink-0 cursor-pointer items-center gap-2.5 rounded-[var(--dia-radius-control)] px-3 py-2 text-left text-xs transition"
                  style={{
                    background: active ? 'var(--dia-accent-soft)' : 'transparent',
                    color: active ? 'var(--dia-accent-text)' : 'var(--dia-text-secondary)',
                  }}
                >
                  <Icon size={14} />
                  <span className="whitespace-nowrap">{item.label}</span>
                </button>
              );
            })}
          </nav>

          <div className="min-h-0 flex-1 overflow-y-auto p-5 space-y-5">
            {section === 'general' && (
              <Group title="Chat Behavior">
                <Row
                  label="Auto-generate conversation titles"
                  description="Derives concise titles from your first prompt."
                >
                  <Switch
                    checked={settings.general.auto_generate_titles}
                    label="Auto-generate conversation titles"
                    onChange={(v) => void onUpdate({ general: { auto_generate_titles: v } })}
                  />
                </Row>
                <Row
                  label="Send with Enter"
                  description="Press Enter to send, Shift+Enter for a newline."
                >
                  <Switch
                    checked={settings.general.send_with_enter}
                    label="Send with Enter"
                    onChange={(v) => void onUpdate({ general: { send_with_enter: v } })}
                  />
                </Row>
                <Row
                  label="Show token badges"
                  description="Displays actual prompt/completion token usage returned by Gemini."
                >
                  <Switch
                    checked={settings.general.show_token_badges}
                    label="Show token badges"
                    onChange={(v) => void onUpdate({ general: { show_token_badges: v } })}
                  />
                </Row>
                <Row
                  label="Voice input language"
                  description="Language used for browser speech-to-text search and chat dictation."
                >
                  <SelectControl
                    label="Voice input language"
                    value={settings.general.voice_language}
                    options={[
                      ['en-IN', 'English (India)'],
                      ['en-US', 'English (US)'],
                      ['hi-IN', 'हिन्दी (Hindi)'],
                      ['mr-IN', 'मराठी (Marathi)'],
                    ]}
                    onChange={(v) =>
                      void onUpdate({
                        general: { voice_language: v as VoiceLanguage },
                      })
                    }
                  />
                </Row>
                <Row
                  label="Default new chats to Temporary Chat"
                  description="Keeps new sessions out of browser history."
                >
                  <Switch
                    checked={settings.privacy_security.temporary_chat_default}
                    label="Default temporary chat"
                    onChange={(v) =>
                      void onUpdate({ privacy_security: { temporary_chat_default: v } })
                    }
                  />
                </Row>
              </Group>
            )}

            {section === 'appearance' && (
              <div className="space-y-5">
                <Group title="Theme Mode">
                  <Row label="Appearance" description="DIA Dark is primary; Light adapts DIA tokens.">
                    <div className="flex gap-1">
                      {(['dark', 'light', 'system'] as ThemeMode[]).map((mode) => (
                        <button
                          key={mode}
                          type="button"
                          onClick={() => void onUpdate({ appearance: { theme_mode: mode } })}
                          className="cursor-pointer rounded-[var(--dia-radius-control)] border px-2.5 py-1 text-xs capitalize transition"
                          style={{
                            borderColor:
                              settings.appearance.theme_mode === mode
                                ? 'var(--dia-accent-border)'
                                : 'var(--dia-border)',
                            background:
                              settings.appearance.theme_mode === mode
                                ? 'var(--dia-accent-soft)'
                                : 'transparent',
                            color:
                              settings.appearance.theme_mode === mode
                                ? 'var(--dia-accent-text)'
                                : 'var(--dia-text-secondary)',
                          }}
                        >
                          {mode}
                        </button>
                      ))}
                    </div>
                  </Row>
                  <Row label="Message text size">
                    <SelectControl
                      label="Message text size"
                      value={settings.appearance.font_size}
                      options={[
                        ['sm', 'Compact (14px)'],
                        ['md', 'Standard (15px)'],
                        ['lg', 'Large (16.5px)'],
                      ]}
                      onChange={(v) =>
                        void onUpdate({
                          appearance: { font_size: v as 'sm' | 'md' | 'lg' },
                        })
                      }
                    />
                  </Row>
                </Group>

                <Group
                  title="Original DIA Atmosphere"
                  hint="Extracted from D:\\Dia-source-1.5.2 ambient themeColor system."
                >
                  <div className="grid grid-cols-2 gap-2 p-3 sm:grid-cols-3">
                    {ATMOSPHERES.map((atmo) => {
                      const active = settings.appearance.dia_atmosphere === atmo.id;
                      return (
                        <button
                          key={atmo.id}
                          type="button"
                          onClick={() =>
                            void onUpdate({ appearance: { dia_atmosphere: atmo.id } })
                          }
                          className="flex cursor-pointer items-center gap-2 rounded-[var(--dia-radius-control)] border px-3 py-2 text-left text-xs transition"
                          style={{
                            borderColor: active
                              ? 'var(--dia-accent-border)'
                              : 'var(--dia-border-subtle)',
                            background: active ? 'var(--dia-accent-soft)' : 'transparent',
                          }}
                        >
                          <span
                            className="h-3 w-3 shrink-0 rounded-full"
                            style={{ background: atmo.swatch }}
                          />
                          <span className="truncate">{atmo.label}</span>
                        </button>
                      );
                    })}
                  </div>
                  <Row label="Ambient holographic glow">
                    <Switch
                      checked={settings.appearance.ambient_glow}
                      label="Ambient holographic glow"
                      onChange={(v) => void onUpdate({ appearance: { ambient_glow: v } })}
                    />
                  </Row>
                  <Row label="DIA hairline background grid">
                    <Switch
                      checked={settings.appearance.background_grid}
                      label="DIA hairline background grid"
                      onChange={(v) => void onUpdate({ appearance: { background_grid: v } })}
                    />
                  </Row>
                  <Row label="UI animations">
                    <Switch
                      checked={settings.appearance.animations}
                      label="UI animations"
                      onChange={(v) => void onUpdate({ appearance: { animations: v } })}
                    />
                  </Row>
                </Group>
              </div>
            )}

            {section === 'ai_models' && (
              <div className="space-y-5">
                {CLOUD_PROVIDER_CARDS.map((card) => (
                  <ProviderCredentialCard
                    key={card.id}
                    config={card}
                    provider={providersStatus.providers.find((p) => p.id === card.id)}
                    onRefreshProviders={onRefreshProviders}
                  />
                ))}

                <Group
                  title="AI Image Studio (Pollinations Key — Optional)"
                  hint="Free Classic mode runs automatically; paste a free key from enter.pollinations.ai to unlock HD FLUX.2 Klein, Z-Image Turbo, and FLUX 1.1 Pro."
                >
                  <div className="space-y-3 p-4">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2">
                        <Sparkles size={15} style={{ color: 'var(--dia-accent)' }} />
                        <div>
                          <div className="text-xs font-medium">Pollinations Studio Key</div>
                          <div className="text-[11px]" style={{ color: 'var(--dia-text-dim)' }}>
                            {pollinationsStatus?.message ||
                              'Optional DPAPI-encrypted key for unlimited HD realistic image generation.'}
                          </div>
                        </div>
                      </div>
                      <span
                        className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[10px] uppercase ${
                          pollinationsStatus?.ok
                            ? 'border-emerald-400/30 bg-emerald-400/10 text-emerald-300'
                            : 'border-cyan-400/30 bg-cyan-400/10 text-cyan-300'
                        }`}
                        style={{ fontFamily: 'var(--font-mono)' }}
                      >
                        {pollinationsStatus?.ok ? 'Studio HD' : 'Free Classic'}
                      </span>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <input
                        type="password"
                        value={pollKeyInput}
                        onChange={(e) => setPollKeyInput(e.target.value)}
                        onKeyDown={(e) => e.key === 'Enter' && void handleVerifyPollinations()}
                        placeholder={
                          pollinationsStatus?.configured
                            ? 'Paste a new Pollinations API key to replace stored key'
                            : 'Optional: pk_... from enter.pollinations.ai'
                        }
                        autoComplete="off"
                        spellCheck={false}
                        aria-label="Pollinations API key"
                        className="min-w-0 flex-1 rounded-[var(--dia-radius-control)] border px-3 py-2 text-xs outline-none"
                        style={{
                          borderColor: 'var(--dia-border)',
                          background: 'var(--dia-bg-input)',
                          fontFamily: 'var(--font-mono)',
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => void handleVerifyPollinations()}
                        disabled={pollBusy || !pollKeyInput.trim()}
                        className="inline-flex cursor-pointer items-center gap-1.5 rounded-[var(--dia-radius-control)] px-3.5 py-2 text-xs font-medium text-white disabled:opacity-40"
                        style={{ background: 'var(--dia-gradient-cta)' }}
                      >
                        {pollBusy ? (
                          <Loader2 size={13} className="animate-spin" />
                        ) : (
                          <CheckCircle2 size={13} />
                        )}
                        Verify & Save
                      </button>

                      {pollinationsStatus?.configured && (
                        <>
                          <button
                            type="button"
                            onClick={() => void handleTestPollinations()}
                            disabled={pollBusy}
                            className="inline-flex cursor-pointer items-center gap-1.5 rounded-[var(--dia-radius-control)] border px-3 py-2 text-xs"
                            style={{ borderColor: 'var(--dia-border)' }}
                          >
                            <Wifi size={13} /> Test
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleRemovePollinations()}
                            disabled={pollBusy}
                            aria-label="Remove stored Pollinations API key"
                            className="inline-flex cursor-pointer items-center gap-1 rounded-[var(--dia-radius-control)] border border-rose-500/30 bg-rose-500/10 px-2.5 py-2 text-xs text-rose-300"
                          >
                            <Trash2 size={13} /> Remove
                          </button>
                        </>
                      )}
                    </div>

                    {pollFeedback && (
                      <p
                        className={`text-[11px] ${
                          pollFeedback.ok ? 'text-emerald-300' : 'text-rose-300'
                        }`}
                      >
                        {pollFeedback.text}
                      </p>
                    )}
                  </div>
                </Group>

                <Group
                  title="Model & Quota Policy"
                  hint="Protects against unintended paid-model charges and rate-limit interruptions."
                >
                  <Row
                    label="Prefer eligible free-tier models"
                    description="Ranks Flash / free-tier eligible models first."
                  >
                    <Switch
                      checked={settings.ai_models.prefer_free_tier}
                      label="Prefer eligible free-tier models"
                      onChange={async (v) => {
                        await onUpdate({ ai_models: { prefer_free_tier: v } });
                        await onRefreshProviders();
                      }}
                    />
                  </Row>
                  <Row
                    label="Auto-fallback on rate limit (429)"
                    description="Automatically tries the next eligible free-tier model if rate-limited."
                  >
                    <Switch
                      checked={settings.ai_models.enable_free_fallback}
                      label="Auto-fallback on rate limit"
                      onChange={(v) =>
                        void onUpdate({ ai_models: { enable_free_fallback: v } })
                      }
                    />
                  </Row>
                  <Row
                    label="Allow non-free-tier / paid models"
                    description="Disabled by default so paid Pro models require your explicit approval."
                  >
                    <Switch
                      checked={settings.ai_models.allow_paid_models}
                      label="Allow non-free-tier models"
                      onChange={async (v) => {
                        await onUpdate({ ai_models: { allow_paid_models: v } });
                        await onRefreshProviders();
                      }}
                    />
                  </Row>
                  <Row
                    label="Temperature"
                    description="Controls response creativity (0.0 deterministic — 2.0 creative)."
                  >
                    <div className="flex items-center gap-2">
                      <input
                        type="range"
                        aria-label="Temperature"
                        min="0"
                        max="2"
                        step="0.1"
                        value={settings.ai_models.temperature}
                        onChange={(e) =>
                          void onUpdate({
                            ai_models: { temperature: Number(e.target.value) },
                          })
                        }
                        className="w-28 cursor-pointer accent-cyan-400"
                      />
                      <span
                        className="w-8 text-right text-xs"
                        style={{ fontFamily: 'var(--font-mono)' }}
                      >
                        {settings.ai_models.temperature.toFixed(1)}
                      </span>
                    </div>
                  </Row>
                  <Row label="Request timeout">
                    <SelectControl
                      label="Request timeout"
                      value={String(settings.ai_models.timeout_sec)}
                      options={[
                        ['30', '30 seconds'],
                        ['60', '60 seconds'],
                        ['120', '120 seconds'],
                        ['180', '180 seconds'],
                      ]}
                      onChange={(v) =>
                        void onUpdate({ ai_models: { timeout_sec: Number(v) } })
                      }
                    />
                  </Row>
                </Group>

                <Group title="Token Usage Tracking (SQLite)">
                  <Row
                    label="Recorded usage"
                    description={
                      usageStats
                        ? `${usageStats.request_count} request(s) · ${usageStats.prompt_tokens.toLocaleString()} in / ${usageStats.completion_tokens.toLocaleString()} out`
                        : 'Loading usage statistics…'
                    }
                  >
                    <div className="flex items-center gap-2">
                      <span
                        className="inline-flex items-center gap-1 text-xs"
                        style={{ fontFamily: 'var(--font-mono)', color: 'var(--dia-accent)' }}
                      >
                        <Activity size={13} />
                        {usageStats ? usageStats.total_tokens.toLocaleString() : 0} tok
                      </span>
                      <button
                        type="button"
                        onClick={() => void onResetUsage()}
                        className="cursor-pointer rounded-[var(--dia-radius-control)] border px-2 py-1 text-[11px]"
                        style={{ borderColor: 'var(--dia-border)' }}
                      >
                        Reset
                      </button>
                    </div>
                  </Row>
                </Group>
              </div>
            )}

            {section === 'personalization' && (
              <div className="space-y-4">
                <Group
                  title="Profile & Security"
                  hint="Chats, memories, uploads, and workspaces are isolated strictly per KRUTIX account."
                >
                  {authUser ? (
                    <div className="flex flex-wrap items-center justify-between gap-3 p-4">
                      <div className="flex min-w-0 items-center gap-3">
                        <div
                          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm font-semibold text-white"
                          style={{ background: 'var(--dia-gradient-cta)' }}
                        >
                          {(authUser.name || authUser.email || 'K').slice(0, 1).toUpperCase()}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span
                              className="truncate text-xs font-semibold"
                              style={{ color: 'var(--dia-text-primary)' }}
                            >
                              {authUser.name}
                            </span>
                            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/30 bg-emerald-400/10 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
                              <ShieldCheck size={11} />
                              KRUTIX Verified
                            </span>
                          </div>
                          <p
                            className="truncate text-[11px]"
                            style={{ color: 'var(--dia-text-muted)' }}
                          >
                            {authUser.email}
                          </p>
                          <p
                            className="mt-0.5 inline-flex items-center gap-1 text-[10px]"
                            style={{ color: 'var(--dia-text-dim)' }}
                          >
                            <Lock size={10} />
                            Private account scope active ({persistedChatCount} isolated chat
                            {persistedChatCount === 1 ? '' : 's'})
                          </p>
                        </div>
                      </div>
                      {onLogout && (
                        <button
                          type="button"
                          onClick={() => {
                            onLogout();
                            onClose();
                          }}
                          className="inline-flex cursor-pointer items-center gap-1.5 rounded-[var(--dia-radius-control)] border border-rose-500/35 bg-rose-500/10 px-3 py-1.5 text-xs font-medium text-rose-200 transition hover:bg-rose-500/20"
                        >
                          <LogOut size={13} />
                          Sign out
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center justify-between gap-3 p-4">
                      <div>
                        <div className="text-xs font-medium">Guest session</div>
                        <p className="text-[11px]" style={{ color: 'var(--dia-text-dim)' }}>
                          Sign in with your KRUTIX Tech account to keep private chats and memories strictly isolated to your account.
                        </p>
                      </div>
                      {onOpenAuthModal && (
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              onClose();
                              onOpenAuthModal('login');
                            }}
                            className="inline-flex cursor-pointer items-center gap-1.5 rounded-[var(--dia-radius-control)] px-3 py-1.5 text-xs font-medium text-white"
                            style={{ background: 'var(--dia-gradient-cta)' }}
                          >
                            Sign in
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onClose();
                              onOpenAuthModal('register');
                            }}
                            className="inline-flex cursor-pointer items-center gap-1.5 rounded-[var(--dia-radius-control)] border px-3 py-1.5 text-xs font-medium"
                            style={{ borderColor: 'var(--dia-border)' }}
                          >
                            Register
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </Group>

                <Group title="User Profile & Tone" hint="Included in system instructions sent to your Cloud AI model.">
                  <Row label="Display name">
                    <input
                      value={settings.personalization.display_name}
                      onChange={(e) =>
                        void onUpdate({ personalization: { display_name: e.target.value } })
                      }
                      aria-label="Display name"
                      className="w-48 rounded-[var(--dia-radius-control)] border px-2.5 py-1.5 text-xs outline-none"
                      style={{
                        borderColor: 'var(--dia-border)',
                        background: 'var(--dia-bg-input)',
                      }}
                    />
                  </Row>
                  <Row label="Role / focus">
                    <input
                      value={settings.personalization.preferred_role}
                      onChange={(e) =>
                        void onUpdate({ personalization: { preferred_role: e.target.value } })
                      }
                      aria-label="Preferred role"
                      className="w-48 rounded-[var(--dia-radius-control)] border px-2.5 py-1.5 text-xs outline-none"
                      style={{
                        borderColor: 'var(--dia-border)',
                        background: 'var(--dia-bg-input)',
                      }}
                    />
                  </Row>
                  <Row label="Response tone">
                    <SelectControl
                      label="Response tone"
                      value={settings.personalization.tone_style}
                      options={[
                        ['balanced', 'Clear & Structured (Balanced)'],
                        ['concise', 'Direct & Crisp (Concise)'],
                        ['mentor', 'Step-by-Step Guide'],
                        ['technical', 'Technical Deep-Dive'],
                      ]}
                      onChange={(v) =>
                        void onUpdate({
                          personalization: {
                            tone_style: v as BhaiAISettings['personalization']['tone_style'],
                          },
                        })
                      }
                    />
                  </Row>
                  <Row label="Include profile in AI prompt">
                    <Switch
                      checked={settings.personalization.enable_personalization}
                      label="Enable personalization"
                      onChange={(v) =>
                        void onUpdate({ personalization: { enable_personalization: v } })
                      }
                    />
                  </Row>
                </Group>
              </div>
            )}

            {section === 'custom_instructions' && (
              <Group title="Custom Instructions" hint="Injected directly into the active AI system prompt.">
                <div className="space-y-3 p-4">
                  <div>
                    <label htmlFor="ci-about" className="mb-1.5 block text-xs font-medium">
                      What should bhaiAI know about you?
                    </label>
                    <textarea
                      id="ci-about"
                      rows={3}
                      value={settings.custom_instructions.about_user}
                      onChange={(e) =>
                        void onUpdate({
                          custom_instructions: { about_user: e.target.value },
                        })
                      }
                      placeholder="Stack preferences, OS, coding style…"
                      className="w-full rounded-[var(--dia-radius-control)] border p-2.5 text-xs outline-none"
                      style={{
                        borderColor: 'var(--dia-border)',
                        background: 'var(--dia-bg-input)',
                      }}
                    />
                  </div>
                  <div>
                    <label htmlFor="ci-style" className="mb-1.5 block text-xs font-medium">
                      How should bhaiAI respond?
                    </label>
                    <textarea
                      id="ci-style"
                      rows={3}
                      value={settings.custom_instructions.response_style}
                      onChange={(e) =>
                        void onUpdate({
                          custom_instructions: { response_style: e.target.value },
                        })
                      }
                      placeholder="Concise diffs, strict TypeScript, explain trade-offs…"
                      className="w-full rounded-[var(--dia-radius-control)] border p-2.5 text-xs outline-none"
                      style={{
                        borderColor: 'var(--dia-border)',
                        background: 'var(--dia-bg-input)',
                      }}
                    />
                  </div>
                </div>
                <Row label="Apply to AI conversations">
                  <Switch
                    checked={settings.custom_instructions.apply_to_new_chats}
                    label="Apply to AI conversations"
                    onChange={(v) =>
                      void onUpdate({ custom_instructions: { apply_to_new_chats: v } })
                    }
                  />
                </Row>
              </Group>
            )}

            {section === 'memory' && (
              <div className="space-y-5">
                <Group
                  title="Personal Memory Engine"
                  hint="Relevant memories (never passwords or API keys) are automatically included in prompts across Gemini, Groq, and OpenRouter."
                >
                  <Row
                    label="Enable Personal Memory"
                    description="Inject pinned and query-matched memories into AI conversations."
                  >
                    <Switch
                      checked={settings.memory.enabled}
                      label="Enable Personal Memory"
                      onChange={(v) => void onUpdate({ memory: { enabled: v } })}
                    />
                  </Row>
                  <Row label="Max memories per prompt">
                    <SelectControl
                      label="Max memories per prompt"
                      value={String(settings.memory.max_injected)}
                      options={[
                        ['4', '4 memories'],
                        ['8', '8 memories'],
                        ['12', '12 memories'],
                        ['16', '16 memories'],
                      ]}
                      onChange={(v) =>
                        void onUpdate({ memory: { max_injected: Number(v) } })
                      }
                    />
                  </Row>
                </Group>

                <Group
                  title="Add Memory"
                  hint="Or type /remember <fact> directly in chat, or click the brain icon on any message."
                >
                  <div className="space-y-2.5 p-4">
                    <div className="flex flex-wrap gap-2">
                      <input
                        value={memoryInput}
                        onChange={(e) => setMemoryInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && memoryInput.trim() && onAddMemory && !memoryBusy) {
                            e.preventDefault();
                            setMemoryBusy(true);
                            setMemoryError(null);
                            void onAddMemory({ content: memoryInput.trim(), category: memoryCategory })
                              .then(() => setMemoryInput(''))
                              .catch((err) =>
                                setMemoryError(
                                  err instanceof Error ? err.message : 'Failed to save memory.',
                                ),
                              )
                              .finally(() => setMemoryBusy(false));
                          }
                        }}
                        placeholder="e.g. Prefer TypeScript strict mode and FastAPI backend…"
                        aria-label="Add personal memory"
                        className="min-w-0 flex-1 rounded-[var(--dia-radius-control)] border px-3 py-2 text-xs outline-none"
                        style={{
                          borderColor: 'var(--dia-border)',
                          background: 'var(--dia-bg-input)',
                        }}
                      />
                      <select
                        aria-label="Memory category"
                        value={memoryCategory}
                        onChange={(e) => setMemoryCategory(e.target.value as MemoryCategory)}
                        className="cursor-pointer rounded-[var(--dia-radius-control)] border px-2.5 py-2 text-xs outline-none"
                        style={{
                          borderColor: 'var(--dia-border)',
                          background: 'var(--dia-bg-input)',
                        }}
                      >
                        <option value="fact" style={{ color: '#0f172a' }}>Fact</option>
                        <option value="preference" style={{ color: '#0f172a' }}>Preference</option>
                        <option value="project" style={{ color: '#0f172a' }}>Project</option>
                        <option value="workflow" style={{ color: '#0f172a' }}>Workflow</option>
                      </select>
                      <button
                        type="button"
                        disabled={memoryBusy || !memoryInput.trim() || !onAddMemory}
                        onClick={async () => {
                          if (!onAddMemory || !memoryInput.trim()) return;
                          setMemoryBusy(true);
                          setMemoryError(null);
                          try {
                            await onAddMemory({
                              content: memoryInput.trim(),
                              category: memoryCategory,
                            });
                            setMemoryInput('');
                          } catch (err) {
                            setMemoryError(
                              err instanceof Error ? err.message : 'Failed to save memory.',
                            );
                          } finally {
                            setMemoryBusy(false);
                          }
                        }}
                        className="inline-flex cursor-pointer items-center gap-1 rounded-[var(--dia-radius-control)] px-3 py-2 text-xs font-medium text-white disabled:opacity-40"
                        style={{ background: 'var(--dia-gradient-cta)' }}
                      >
                        <Plus size={13} /> Save Memory
                      </button>
                    </div>
                    {memoryError && (
                      <p className="text-[11px] text-rose-300" role="alert">
                        {memoryError}
                      </p>
                    )}
                  </div>
                </Group>

                <Group
                  title={`Stored Memories (${memories.length})`}
                  hint="Search, pin priority facts, export JSON, edit, or delete individual entries."
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                    <input
                      value={memorySearch}
                      onChange={(e) => setMemorySearch(e.target.value)}
                      placeholder="Filter stored memories…"
                      aria-label="Filter stored memories"
                      className="min-w-0 flex-1 rounded-[var(--dia-radius-control)] border px-2.5 py-1.5 text-xs outline-none"
                      style={{
                        borderColor: 'var(--dia-border)',
                        background: 'var(--dia-bg-input)',
                      }}
                    />
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={memories.length === 0}
                        onClick={() => {
                          const url = URL.createObjectURL(
                            new Blob([JSON.stringify({ memories }, null, 2)], {
                              type: 'application/json',
                            }),
                          );
                          const a = document.createElement('a');
                          a.href = url;
                          a.download = 'bhaiai-memories.json';
                          a.click();
                          window.setTimeout(() => URL.revokeObjectURL(url), 1000);
                        }}
                        className="inline-flex cursor-pointer items-center gap-1 rounded-[var(--dia-radius-control)] border px-2.5 py-1.5 text-[11px] disabled:opacity-40"
                        style={{ borderColor: 'var(--dia-border)' }}
                      >
                        <Download size={12} /> Export
                      </button>
                      {onClearMemories && (
                        confirmClearMemories ? (
                          <button
                            type="button"
                            onClick={async () => {
                              await onClearMemories();
                              setConfirmClearMemories(false);
                            }}
                            className="cursor-pointer rounded-[var(--dia-radius-control)] border border-rose-500/40 bg-rose-500/20 px-2.5 py-1.5 text-[11px] font-medium text-rose-200"
                          >
                            Confirm Clear All
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={memories.length === 0}
                            onClick={() => setConfirmClearMemories(true)}
                            className="cursor-pointer rounded-[var(--dia-radius-control)] border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 text-[11px] text-rose-300 disabled:opacity-40"
                          >
                            Clear All
                          </button>
                        )
                      )}
                    </div>
                  </div>

                  {memories
                    .filter((m) =>
                      !memorySearch.trim()
                        ? true
                        : m.content.toLowerCase().includes(memorySearch.trim().toLowerCase()) ||
                          m.category.toLowerCase().includes(memorySearch.trim().toLowerCase()),
                    )
                    .map((item) => {
                      const isEditing = editingMemoryId === item.id;
                      return (
                        <div key={item.id} className="space-y-2 px-4 py-3">
                          {isEditing ? (
                            <div className="flex flex-wrap items-center gap-2">
                              <input
                                value={editingMemoryDraft}
                                onChange={(e) => setEditingMemoryDraft(e.target.value)}
                                aria-label="Edit memory entry"
                                className="min-w-0 flex-1 rounded-[var(--dia-radius-control)] border px-2.5 py-1.5 text-xs outline-none"
                                style={{
                                  borderColor: 'var(--dia-accent-border)',
                                  background: 'var(--dia-bg-input)',
                                }}
                              />
                              <button
                                type="button"
                                onClick={async () => {
                                  if (!onUpdateMemory || !editingMemoryDraft.trim()) return;
                                  setMemoryError(null);
                                  try {
                                    await onUpdateMemory(item.id, {
                                      content: editingMemoryDraft.trim(),
                                    });
                                    setEditingMemoryId(null);
                                  } catch (err) {
                                    setMemoryError(
                                      err instanceof Error
                                        ? err.message
                                        : 'Could not update memory.',
                                    );
                                  }
                                }}
                                className="inline-flex cursor-pointer items-center gap-1 rounded px-2 py-1 text-xs text-emerald-300 hover:bg-white/10"
                              >
                                <Check size={13} /> Save
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingMemoryId(null)}
                                className="cursor-pointer rounded px-2 py-1 text-xs"
                                style={{ color: 'var(--dia-text-muted)' }}
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <div className="flex items-start justify-between gap-3">
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-2">
                                  <span
                                    className="rounded-full border px-2 py-0.5 text-[10px] uppercase"
                                    style={{
                                      fontFamily: 'var(--font-mono)',
                                      borderColor: 'var(--dia-border-subtle)',
                                      color: 'var(--dia-accent-text)',
                                    }}
                                  >
                                    {item.category}
                                  </span>
                                  {item.pinned && (
                                    <span
                                      className="text-[10px]"
                                      style={{ color: 'var(--dia-accent)' }}
                                    >
                                      Pinned
                                    </span>
                                  )}
                                </div>
                                <p className="mt-1.5 text-xs leading-relaxed">{item.content}</p>
                              </div>
                              <div className="flex shrink-0 items-center gap-1">
                                {onUpdateMemory && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void onUpdateMemory(item.id, { pinned: !item.pinned })
                                    }
                                    title={item.pinned ? 'Unpin memory' : 'Pin memory'}
                                    aria-label={item.pinned ? 'Unpin memory' : 'Pin memory'}
                                    className="cursor-pointer rounded p-1.5 transition hover:bg-white/10"
                                    style={{
                                      color: item.pinned
                                        ? 'var(--dia-accent)'
                                        : 'var(--dia-text-muted)',
                                    }}
                                  >
                                    {item.pinned ? <PinOff size={13} /> : <Pin size={13} />}
                                  </button>
                                )}
                                {onUpdateMemory && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingMemoryId(item.id);
                                      setEditingMemoryDraft(item.content);
                                    }}
                                    title="Edit memory"
                                    aria-label="Edit memory"
                                    className="cursor-pointer rounded p-1.5 transition hover:bg-white/10"
                                    style={{ color: 'var(--dia-text-muted)' }}
                                  >
                                    <Pencil size={13} />
                                  </button>
                                )}
                                {onDeleteMemory && (
                                  <button
                                    type="button"
                                    onClick={() => void onDeleteMemory(item.id)}
                                    title="Delete memory"
                                    aria-label="Delete memory"
                                    className="cursor-pointer rounded p-1.5 text-rose-300/80 transition hover:bg-rose-500/15"
                                  >
                                    <Trash2 size={13} />
                                  </button>
                                )}
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}

                  {memories.length === 0 && (
                    <p
                      className="px-4 py-6 text-center text-xs"
                      style={{ color: 'var(--dia-text-dim)' }}
                    >
                      No saved personal memories yet. Add preferences, tech stack, or project facts above.
                    </p>
                  )}
                </Group>
              </div>
            )}

            {section === 'data_management' && (
              <div className="space-y-5">
                <Group
                  title="Conversation History (SQLite)"
                  hint="Non-temporary conversations sync cleanly to backend SQLite storage."
                >
                  <Row
                    label="Saved conversations"
                    description={`${persistedChatCount} conversation(s) currently stored`}
                  >
                    {onClearChats && (
                      confirmClearChats ? (
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setConfirmClearChats(false)}
                            className="cursor-pointer rounded-[var(--dia-radius-control)] border px-2.5 py-1.5 text-xs"
                            style={{ borderColor: 'var(--dia-border)' }}
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              await onClearChats();
                              setConfirmClearChats(false);
                            }}
                            className="inline-flex cursor-pointer items-center gap-1 rounded-[var(--dia-radius-control)] border border-rose-500/40 bg-rose-500/20 px-3 py-1.5 text-xs font-medium text-rose-200"
                          >
                            <Trash2 size={13} /> Confirm Clear
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={persistedChatCount === 0}
                          onClick={() => setConfirmClearChats(true)}
                          className="inline-flex cursor-pointer items-center gap-1.5 rounded-[var(--dia-radius-control)] border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 text-xs text-rose-300 disabled:opacity-40"
                        >
                          <Trash2 size={13} /> Clear All Chats
                        </button>
                      )
                    )}
                  </Row>
                </Group>

                <Group title="Settings Management">
                  <Row label="Export settings JSON">
                    <button
                      type="button"
                      onClick={exportSettingsFile}
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-[var(--dia-radius-control)] border px-3 py-1.5 text-xs"
                      style={{ borderColor: 'var(--dia-border)' }}
                    >
                      <Download size={13} /> Export
                    </button>
                  </Row>
                  <Row label="Reset settings to defaults">
                    <button
                      type="button"
                      onClick={() => void onReset()}
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-[var(--dia-radius-control)] border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 text-xs text-rose-400"
                    >
                      <RotateCcw size={13} /> Reset
                    </button>
                  </Row>
                </Group>
              </div>
            )}

            {section === 'about' && (
              <Group title="About bhaiAI">
                <Row label="Application">
                  <span style={{ fontFamily: 'var(--font-mono)' }} className="text-xs">
                    {settings.about.app_name} v{settings.about.version}
                  </span>
                </Row>
                <Row label="Developer">
                  <span className="text-xs">{settings.about.developer}</span>
                </Row>
                <Row label="Architecture">
                  <span className="text-xs" style={{ color: 'var(--dia-text-muted)' }}>
                    {settings.about.architecture}
                  </span>
                </Row>
                <Row label="Visual Theme">
                  <span className="text-xs" style={{ color: 'var(--dia-text-muted)' }}>
                    {settings.about.theme_origin}
                  </span>
                </Row>
              </Group>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
