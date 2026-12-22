import React, { useState } from 'react';
import {
  Activity,
  Brain,
  Code2,
  Cpu,
  Database,
  Download,
  GitBranch,
  Globe,
  Info,
  Lock,
  Mic,
  Palette,
  Power,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  UserCheck,
  Workflow,
  X,
} from 'lucide-react';
import type {
  BhaiAISettings,
  DeepPartial,
  DiaAtmosphere,
  IntelligenceMode,
  PermissionDecision,
  SettingsSectionId,
  ThemeMode,
} from '@/types/bhaiai';

interface SettingsModalProps {
  initialSection: SettingsSectionId;
  settings: BhaiAISettings;
  backendOnline: boolean;
  syncError: string | null;
  onClose: () => void;
  onUpdate: (patch: DeepPartial<BhaiAISettings>) => Promise<void>;
  onReset: () => Promise<void>;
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
  { id: 'memory', label: 'Memory', icon: Brain },
  { id: 'voice', label: 'Voice', icon: Mic },
  { id: 'language', label: 'Language', icon: Globe },
  { id: 'developer_tools', label: 'Developer Tools', icon: Code2 },
  { id: 'github', label: 'GitHub', icon: GitBranch },
  { id: 'automation', label: 'Automation', icon: Workflow },
  { id: 'permissions', label: 'Permissions', icon: ShieldCheck },
  { id: 'privacy_security', label: 'Privacy & Security', icon: Lock },
  { id: 'data_management', label: 'Data Management', icon: Database },
  { id: 'usage_statistics', label: 'Usage Statistics', icon: Activity },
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
  backendOnline,
  syncError,
  onClose,
  onUpdate,
  onReset,
}) => {
  const [section, setSection] = useState<SettingsSectionId>(initialSection);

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
        className="dia-glass-modal flex h-[min(86vh,720px)] w-full max-w-4xl flex-col overflow-hidden rounded-[var(--dia-radius-modal)]"
      >
        {/* Header */}
        <div
          className="flex items-center justify-between border-b px-5 py-4"
          style={{ borderColor: 'var(--dia-border-subtle)' }}
        >
          <div>
            <h2
              className="text-lg font-semibold"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Settings
            </h2>
            <p className="text-[11px]" style={{ color: 'var(--dia-text-muted)' }}>
              {backendOnline
                ? 'Synced with local SQLite backend'
                : syncError ?? 'Local cache active (start FastAPI backend to sync SQLite)'}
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

        {/* Body: Left 16-Section Nav + Right Content */}
        <div className="flex min-h-0 flex-1 flex-col sm:flex-row">
          <nav
            aria-label="Settings sections"
            className="flex shrink-0 gap-1 overflow-x-auto border-b p-2.5 sm:w-56 sm:flex-col sm:overflow-y-auto sm:border-b-0 sm:border-r"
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
              <Group title="General Preferences">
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
                  label="Show token & model badges"
                  description="Displays active model metadata on assistant messages."
                >
                  <Switch
                    checked={settings.general.show_token_badges}
                    label="Show token & model badges"
                    onChange={(v) => void onUpdate({ general: { show_token_badges: v } })}
                  />
                </Row>
                <Row label="Launch at startup" description="Desktop autostart preference (Phase 13).">
                  <Switch
                    checked={settings.general.launch_at_startup}
                    label="Launch at startup"
                    onChange={(v) => void onUpdate({ general: { launch_at_startup: v } })}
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
                  title="Default Routing"
                  hint="Provider adapters & OS credential key storage attach in Phase 03."
                >
                  <Row label="Default provider">
                    <SelectControl
                      label="Default provider"
                      value={settings.ai_models.default_provider}
                      options={[
                        ['gemini', 'Google Gemini'],
                        ['openai', 'OpenAI'],
                        ['anthropic', 'Anthropic Claude'],
                        ['deepseek', 'DeepSeek'],
                        ['ollama', 'Ollama (Local)'],
                        ['custom', 'Custom OpenAI-Compatible'],
                      ]}
                      onChange={(v) =>
                        void onUpdate({
                          ai_models: {
                            default_provider: v as BhaiAISettings['ai_models']['default_provider'],
                          },
                        })
                      }
                    />
                  </Row>
                  <Row label="Default intelligence mode">
                    <SelectControl
                      label="Default intelligence mode"
                      value={settings.ai_models.default_mode}
                      options={[
                        ['chat', 'Chat'],
                        ['thinking', 'Thinking'],
                        ['developer', 'Developer'],
                        ['project', 'Project'],
                        ['research', 'Research'],
                        ['automation', 'Automation'],
                      ]}
                      onChange={(v) =>
                        void onUpdate({ ai_models: { default_mode: v as IntelligenceMode } })
                      }
                    />
                  </Row>
                  <Row label="Stream responses in real time">
                    <Switch
                      checked={settings.ai_models.stream_responses}
                      label="Stream responses"
                      onChange={(v) => void onUpdate({ ai_models: { stream_responses: v } })}
                    />
                  </Row>
                  <Row label="Ollama endpoint URL">
                    <input
                      value={settings.ai_models.ollama_base_url}
                      onChange={(e) =>
                        void onUpdate({ ai_models: { ollama_base_url: e.target.value } })
                      }
                      aria-label="Ollama endpoint URL"
                      className="w-52 rounded-[var(--dia-radius-control)] border px-2.5 py-1.5 text-xs outline-none"
                      style={{
                        borderColor: 'var(--dia-border)',
                        background: 'var(--dia-bg-input)',
                        fontFamily: 'var(--font-mono)',
                      }}
                    />
                  </Row>
                </Group>
              </div>
            )}

            {section === 'personalization' && (
              <Group title="User Profile & Tone">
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
                      ['balanced', 'Balanced'],
                      ['concise', 'Concise'],
                      ['technical', 'Technical'],
                      ['mentor', 'Mentor'],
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
                <Row label="Enable personalization">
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
              <Group title="Custom Instructions" hint="Persisted to SQLite and applied to AI sessions starting Phase 03.">
                <div className="space-y-3 p-4">
                  <div>
                    <label
                      htmlFor="ci-about"
                      className="mb-1.5 block text-xs font-medium"
                    >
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
                      placeholder="Stack preferences, OS, hardware constraints, workflow style…"
                      className="w-full rounded-[var(--dia-radius-control)] border p-2.5 text-xs outline-none"
                      style={{
                        borderColor: 'var(--dia-border)',
                        background: 'var(--dia-bg-input)',
                      }}
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="ci-style"
                      className="mb-1.5 block text-xs font-medium"
                    >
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
                <Row label="Apply to new conversations">
                  <Switch
                    checked={settings.custom_instructions.apply_to_new_chats}
                    label="Apply to new conversations"
                    onChange={(v) =>
                      void onUpdate({ custom_instructions: { apply_to_new_chats: v } })
                    }
                  />
                </Row>
              </Group>
            )}

            {section === 'memory' && (
              <Group title="Personal Memory Policy" hint="Semantic retrieval & memory inspector arrive in Phase 04.">
                <Row label="Enable persistent memory">
                  <Switch
                    checked={settings.memory.enabled}
                    label="Enable persistent memory"
                    onChange={(v) => void onUpdate({ memory: { enabled: v } })}
                  />
                </Row>
                <Row label="Auto-save technology preferences">
                  <Switch
                    checked={settings.memory.auto_save_preferences}
                    label="Auto-save preferences"
                    onChange={(v) => void onUpdate({ memory: { auto_save_preferences: v } })}
                  />
                </Row>
                <Row label="Isolate project memories">
                  <Switch
                    checked={settings.memory.isolate_project_memories}
                    label="Isolate project memories"
                    onChange={(v) =>
                      void onUpdate({ memory: { isolate_project_memories: v } })
                    }
                  />
                </Row>
                <Row label="Block saving passwords & credentials">
                  <Switch
                    checked={settings.memory.redact_sensitive_data}
                    label="Redact sensitive data"
                    onChange={(v) => void onUpdate({ memory: { redact_sensitive_data: v } })}
                  />
                </Row>
              </Group>
            )}

            {section === 'voice' && (
              <Group title="Voice Assistant">
                <Row label="Enable voice controls">
                  <Switch
                    checked={settings.voice.enabled}
                    label="Enable voice controls"
                    onChange={(v) => void onUpdate({ voice: { enabled: v } })}
                  />
                </Row>
                <Row label="Primary speech language">
                  <SelectControl
                    label="Speech language"
                    value={settings.voice.input_language}
                    options={[
                      ['en-IN', 'English (India)'],
                      ['en-US', 'English (US)'],
                      ['hi-IN', 'Hindi (हिन्दी)'],
                      ['mr-IN', 'Marathi (मराठी)'],
                    ]}
                    onChange={(v) =>
                      void onUpdate({
                        voice: {
                          input_language: v as BhaiAISettings['voice']['input_language'],
                        },
                      })
                    }
                  />
                </Row>
                <Row label="Text-to-speech responses (Phase 10)">
                  <Switch
                    checked={settings.voice.tts_enabled}
                    label="TTS responses"
                    onChange={(v) => void onUpdate({ voice: { tts_enabled: v } })}
                  />
                </Row>
                <Row label="Interruptible speech output">
                  <Switch
                    checked={settings.voice.interruptible_speech}
                    label="Interruptible speech"
                    onChange={(v) => void onUpdate({ voice: { interruptible_speech: v } })}
                  />
                </Row>
              </Group>
            )}

            {section === 'language' && (
              <Group title="Language">
                <Row label="Interface language">
                  <SelectControl
                    label="Interface language"
                    value={settings.language.ui_language}
                    options={[
                      ['en', 'English'],
                      ['hi', 'Hindi (हिन्दी)'],
                      ['mr', 'Marathi (मराठी)'],
                    ]}
                    onChange={(v) =>
                      void onUpdate({
                        language: { ui_language: v as 'en' | 'hi' | 'mr' },
                      })
                    }
                  />
                </Row>
                <Row label="Preferred AI reply language">
                  <SelectControl
                    label="Reply language"
                    value={settings.language.response_language}
                    options={[
                      ['auto', 'Match prompt language'],
                      ['en', 'English'],
                      ['hi', 'Hindi'],
                      ['mr', 'Marathi'],
                    ]}
                    onChange={(v) =>
                      void onUpdate({
                        language: {
                          response_language: v as 'auto' | 'en' | 'hi' | 'mr',
                        },
                      })
                    }
                  />
                </Row>
              </Group>
            )}

            {section === 'developer_tools' && (
              <Group title="Developer Workspace Defaults">
                <Row label="Auto-open workspace in Developer/Project mode">
                  <Switch
                    checked={settings.developer_tools.workspace_auto_open}
                    label="Auto-open workspace"
                    onChange={(v) =>
                      void onUpdate({ developer_tools: { workspace_auto_open: v } })
                    }
                  />
                </Row>
                <Row label="Default terminal shell">
                  <SelectControl
                    label="Terminal shell"
                    value={settings.developer_tools.terminal_shell}
                    options={[
                      ['powershell', 'Windows PowerShell'],
                      ['pwsh', 'PowerShell 7'],
                      ['cmd', 'Command Prompt'],
                      ['bash', 'Bash / WSL'],
                    ]}
                    onChange={(v) =>
                      void onUpdate({
                        developer_tools: {
                          terminal_shell:
                            v as BhaiAISettings['developer_tools']['terminal_shell'],
                        },
                      })
                    }
                  />
                </Row>
                <Row label="Editor tab size">
                  <SelectControl
                    label="Editor tab size"
                    value={String(settings.developer_tools.tab_size)}
                    options={[
                      ['2', '2 spaces'],
                      ['4', '4 spaces'],
                    ]}
                    onChange={(v) =>
                      void onUpdate({ developer_tools: { tab_size: Number(v) } })
                    }
                  />
                </Row>
              </Group>
            )}

            {section === 'github' && (
              <Group title="GitHub Integration (Phase 08)">
                <Row label="Connection status">
                  <span
                    className="rounded-full border px-2.5 py-0.5 text-[11px]"
                    style={{
                      fontFamily: 'var(--font-mono)',
                      borderColor: 'var(--dia-border)',
                      color: 'var(--dia-text-muted)',
                    }}
                  >
                    {settings.github.connected ? 'Connected' : 'Not connected'}
                  </span>
                </Row>
                <Row label="Require explicit approval before push/delete">
                  <Switch
                    checked={settings.github.require_push_approval}
                    label="Require push approval"
                    onChange={(v) =>
                      void onUpdate({ github: { require_push_approval: v } })
                    }
                  />
                </Row>
                <Row label="AI commit message suggestions">
                  <Switch
                    checked={settings.github.auto_commit_suggestions}
                    label="Commit suggestions"
                    onChange={(v) =>
                      void onUpdate({ github: { auto_commit_suggestions: v } })
                    }
                  />
                </Row>
              </Group>
            )}

            {section === 'automation' && (
              <Group title="System Automation Controls">
                <Row label="Enable automation engine (Phase 11)">
                  <Switch
                    checked={settings.automation.enabled}
                    label="Enable automation"
                    onChange={(v) => void onUpdate({ automation: { enabled: v } })}
                  />
                </Row>
                <Row label="Strict workspace isolation">
                  <Switch
                    checked={settings.automation.workspace_isolation}
                    label="Workspace isolation"
                    onChange={(v) =>
                      void onUpdate({ automation: { workspace_isolation: v } })
                    }
                  />
                </Row>
                <Row label="Confirm destructive commands">
                  <Switch
                    checked={settings.automation.require_confirmation_destructive}
                    label="Confirm destructive commands"
                    onChange={(v) =>
                      void onUpdate({
                        automation: { require_confirmation_destructive: v },
                      })
                    }
                  />
                </Row>
              </Group>
            )}

            {section === 'permissions' && (
              <Group title="Execution Permissions" hint="Enforced by the security gate in Phases 06–11.">
                {(
                  [
                    ['read_files', 'Read project files'],
                    ['write_files', 'Write or edit project files'],
                    ['run_commands', 'Run terminal commands'],
                    ['network_access', 'Network & web research'],
                    ['git_push', 'Push to remote Git repositories'],
                    ['system_automation', 'System automation tasks'],
                  ] as Array<[keyof BhaiAISettings['permissions'], string]>
                ).map(([key, label]) => (
                  <Row key={key} label={label}>
                    <SelectControl
                      label={label}
                      value={settings.permissions[key]}
                      options={[
                        ['allow', 'Allow'],
                        ['ask', 'Ask'],
                        ['deny', 'Deny'],
                      ]}
                      onChange={(v) =>
                        void onUpdate({
                          permissions: { [key]: v as PermissionDecision },
                        })
                      }
                    />
                  </Row>
                ))}
              </Group>
            )}

            {section === 'privacy_security' && (
              <Group title="Privacy & Security">
                <Row label="Redact secrets in audit logs">
                  <Switch
                    checked={settings.privacy_security.redact_secrets_in_logs}
                    label="Redact secrets"
                    onChange={(v) =>
                      void onUpdate({ privacy_security: { redact_secrets_in_logs: v } })
                    }
                  />
                </Row>
                <Row label="Treat external files & web text as untrusted">
                  <Switch
                    checked={settings.privacy_security.treat_external_as_untrusted}
                    label="Untrusted external boundary"
                    onChange={(v) =>
                      void onUpdate({
                        privacy_security: { treat_external_as_untrusted: v },
                      })
                    }
                  />
                </Row>
                <Row label="Default new sessions to Temporary Chat">
                  <Switch
                    checked={settings.privacy_security.temporary_chat_default}
                    label="Default temporary chat"
                    onChange={(v) =>
                      void onUpdate({
                        privacy_security: { temporary_chat_default: v },
                      })
                    }
                  />
                </Row>
              </Group>
            )}

            {section === 'data_management' && (
              <Group title="Settings & Local Data">
                <Row label="Auto-backup project changes (Phase 06)">
                  <Switch
                    checked={settings.data_management.auto_backup_projects}
                    label="Auto-backup projects"
                    onChange={(v) =>
                      void onUpdate({ data_management: { auto_backup_projects: v } })
                    }
                  />
                </Row>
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
                <Row label="Reset all settings to defaults">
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

            {section === 'usage_statistics' && (
              <Group title="Usage Statistics">
                <Row label="Track local token usage">
                  <Switch
                    checked={settings.usage_statistics.track_local_tokens}
                    label="Track local token usage"
                    onChange={(v) =>
                      void onUpdate({ usage_statistics: { track_local_tokens: v } })
                    }
                  />
                </Row>
                <Row label="Monthly token limit budget">
                  <span style={{ fontFamily: 'var(--font-mono)' }} className="text-xs">
                    {settings.ai_models.monthly_token_limit.toLocaleString()} tokens
                  </span>
                </Row>
                <Row label="Recorded Phase 02 tokens">
                  <span style={{ fontFamily: 'var(--font-mono)' }} className="text-xs">
                    0 (provider runtime starts Phase 03)
                  </span>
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
                <Row label="Tagline">
                  <span className="text-xs" style={{ color: 'var(--dia-text-muted)' }}>
                    {settings.about.tagline}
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
