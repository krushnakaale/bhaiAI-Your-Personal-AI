import React, { useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Cpu,
  Database,
  Download,
  Info,
  KeyRound,
  Loader2,
  Palette,
  Power,
  RotateCcw,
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
  PollinationsStatusResponse,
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
  backendOnline: boolean;
  syncError: string | null;
  onClose: () => void;
  onUpdate: (patch: DeepPartial<BhaiAISettings>) => Promise<void>;
  onReset: () => Promise<void>;
  onRefreshProviders: () => Promise<ProvidersStatusResponse>;
  onRefreshPollinations?: () => Promise<PollinationsStatusResponse>;
  onResetUsage: () => Promise<void>;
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

export const SettingsModal: React.FC<SettingsModalProps> = ({
  initialSection,
  settings,
  providersStatus,
  pollinationsStatus,
  usageStats,
  backendOnline,
  syncError,
  onClose,
  onUpdate,
  onReset,
  onRefreshProviders,
  onRefreshPollinations,
  onResetUsage,
}) => {
  const [section, setSection] = useState<SettingsSectionId>(initialSection);

  const [geminiKeyInput, setGeminiKeyInput] = useState('');
  const [geminiBusy, setGeminiBusy] = useState(false);
  const [geminiFeedback, setGeminiFeedback] = useState<{ ok: boolean; text: string } | null>(
    null,
  );

  const [pollKeyInput, setPollKeyInput] = useState('');
  const [pollBusy, setPollBusy] = useState(false);
  const [pollFeedback, setPollFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const geminiProvider = providersStatus.providers.find((p) => p.id === 'gemini');
  const plannedProviders = providersStatus.providers.filter((p) => p.status === 'planned');

  const handleVerifyGemini = async () => {
    const key = geminiKeyInput.trim();
    if (!key || geminiBusy) return;
    setGeminiBusy(true);
    setGeminiFeedback(null);
    try {
      const res = await api.verifyGeminiKey(key, true);
      setGeminiFeedback({ ok: res.ok, text: res.message });
      if (res.ok) {
        setGeminiKeyInput('');
        await onRefreshProviders();
      }
    } catch (err) {
      setGeminiFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'Failed to verify Gemini API key.',
      });
    } finally {
      setGeminiBusy(false);
    }
  };

  const handleTestSavedGemini = async () => {
    if (geminiBusy) return;
    setGeminiBusy(true);
    setGeminiFeedback(null);
    try {
      const res = await api.testSavedGemini();
      setGeminiFeedback({ ok: res.ok, text: res.message });
      await onRefreshProviders();
    } catch (err) {
      setGeminiFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'Connectivity test failed.',
      });
    } finally {
      setGeminiBusy(false);
    }
  };

  const handleRemoveGeminiKey = async () => {
    setGeminiBusy(true);
    setGeminiFeedback(null);
    try {
      await api.deleteGeminiKey();
      await onRefreshProviders();
      setGeminiFeedback({ ok: true, text: 'Stored Gemini API key removed.' });
    } catch (err) {
      setGeminiFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'Could not remove Gemini key.',
      });
    } finally {
      setGeminiBusy(false);
    }
  };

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
                <Group
                  title="Google Gemini API (Primary Cloud Provider)"
                  hint="Encrypted locally via Windows DPAPI. Models are discovered dynamically from Google Gemini."
                >
                  <div className="space-y-3 p-4">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2">
                        <KeyRound size={15} style={{ color: 'var(--dia-accent)' }} />
                        <div>
                          <div className="text-xs font-medium">API Credential</div>
                          <div className="text-[11px]" style={{ color: 'var(--dia-text-dim)' }}>
                            {geminiProvider?.message ||
                              'Enter your Gemini API key to verify and discover models.'}
                          </div>
                        </div>
                      </div>
                      <span
                        className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[10px] uppercase ${
                          geminiProvider?.status === 'ready'
                            ? 'border-emerald-400/30 bg-emerald-400/10 text-emerald-300'
                            : 'border-amber-400/30 bg-amber-400/10 text-amber-300'
                        }`}
                        style={{ fontFamily: 'var(--font-mono)' }}
                      >
                        {geminiProvider?.status === 'ready'
                          ? `Ready (${geminiProvider.model_count})`
                          : geminiProvider?.configured
                            ? 'Error'
                            : 'Missing'}
                      </span>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <input
                        type="password"
                        value={geminiKeyInput}
                        onChange={(e) => setGeminiKeyInput(e.target.value)}
                        onKeyDown={(e) => e.key === 'Enter' && void handleVerifyGemini()}
                        placeholder={
                          geminiProvider?.configured
                            ? 'Paste a new Gemini API key to replace stored key'
                            : 'AIza...'
                        }
                        autoComplete="off"
                        spellCheck={false}
                        aria-label="Gemini API key"
                        className="min-w-0 flex-1 rounded-[var(--dia-radius-control)] border px-3 py-2 text-xs outline-none"
                        style={{
                          borderColor: 'var(--dia-border)',
                          background: 'var(--dia-bg-input)',
                          fontFamily: 'var(--font-mono)',
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => void handleVerifyGemini()}
                        disabled={geminiBusy || !geminiKeyInput.trim()}
                        className="inline-flex cursor-pointer items-center gap-1.5 rounded-[var(--dia-radius-control)] px-3.5 py-2 text-xs font-medium text-white disabled:opacity-40"
                        style={{ background: 'var(--dia-gradient-cta)' }}
                      >
                        {geminiBusy ? (
                          <Loader2 size={13} className="animate-spin" />
                        ) : (
                          <CheckCircle2 size={13} />
                        )}
                        Verify & Save
                      </button>

                      {geminiProvider?.configured && (
                        <>
                          <button
                            type="button"
                            onClick={() => void handleTestSavedGemini()}
                            disabled={geminiBusy}
                            className="inline-flex cursor-pointer items-center gap-1.5 rounded-[var(--dia-radius-control)] border px-3 py-2 text-xs"
                            style={{ borderColor: 'var(--dia-border)' }}
                          >
                            <Wifi size={13} /> Test Connection
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleRemoveGeminiKey()}
                            disabled={geminiBusy}
                            aria-label="Remove stored Gemini API key"
                            className="inline-flex cursor-pointer items-center gap-1 rounded-[var(--dia-radius-control)] border border-rose-500/30 bg-rose-500/10 px-2.5 py-2 text-xs text-rose-300"
                          >
                            <Trash2 size={13} /> Remove
                          </button>
                        </>
                      )}
                    </div>

                    {geminiFeedback && (
                      <p
                        className={`text-[11px] ${
                          geminiFeedback.ok ? 'text-emerald-300' : 'text-rose-300'
                        }`}
                      >
                        {geminiFeedback.text}
                      </p>
                    )}
                  </div>
                </Group>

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

                {plannedProviders.length > 0 && (
                  <Group
                    title="Secondary Cloud Providers"
                    hint="Activated sequentially after Google Gemini chat verification."
                  >
                    {plannedProviders.map((p) => (
                      <Row key={p.id} label={p.name} description={p.message}>
                        <span
                          className="rounded-full border px-2.5 py-0.5 text-[10px] uppercase"
                          style={{
                            fontFamily: 'var(--font-mono)',
                            borderColor: 'var(--dia-border)',
                            color: 'var(--dia-text-dim)',
                          }}
                        >
                          Next
                        </span>
                      </Row>
                    ))}
                  </Group>
                )}
              </div>
            )}

            {section === 'personalization' && (
              <Group title="User Profile & Tone" hint="Included in system instructions sent to Gemini.">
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
            )}

            {section === 'custom_instructions' && (
              <Group title="Custom Instructions" hint="Injected directly into Google Gemini systemInstruction.">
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

            {section === 'data_management' && (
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
