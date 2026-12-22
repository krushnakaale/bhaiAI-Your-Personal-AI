import { create } from 'zustand';
import { api } from '@/services/api';
import type {
  BhaiAISettings,
  DeepPartial,
  DiaAtmosphere,
  ModelCatalogResponse,
  ThemeMode,
} from '@/types/bhaiai';

export const DEFAULT_SETTINGS: BhaiAISettings = {
  general: {
    launch_at_startup: false,
    auto_generate_titles: true,
    send_with_enter: true,
    show_token_badges: true,
    compact_density: false,
  },
  appearance: {
    theme_mode: 'dark',
    dia_atmosphere: 'charcoal',
    animations: true,
    ambient_glow: true,
    background_grid: true,
    font_size: 'md',
  },
  ai_models: {
    default_provider: 'gemini',
    default_model: 'gemini-2.5-flash',
    default_mode: 'chat',
    stream_responses: true,
    ollama_base_url: 'http://127.0.0.1:11434',
    custom_openai_base_url: '',
    monthly_token_limit: 2_000_000,
    temperature: 0.7,
  },
  personalization: {
    display_name: 'Krushna Kale',
    preferred_role: 'Software Engineer',
    tone_style: 'balanced',
    enable_personalization: true,
  },
  custom_instructions: {
    about_user: '',
    response_style: '',
    apply_to_new_chats: true,
  },
  memory: {
    enabled: true,
    auto_save_preferences: true,
    isolate_project_memories: true,
    redact_sensitive_data: true,
  },
  voice: {
    enabled: true,
    input_language: 'en-IN',
    tts_enabled: false,
    interruptible_speech: true,
    auto_detect_language: true,
  },
  language: {
    ui_language: 'en',
    response_language: 'auto',
  },
  developer_tools: {
    workspace_auto_open: false,
    editor_font_size: 14,
    tab_size: 2,
    word_wrap: true,
    terminal_shell: 'powershell',
  },
  github: {
    connected: false,
    default_visibility: 'private',
    require_push_approval: true,
    auto_commit_suggestions: true,
  },
  automation: {
    enabled: true,
    workspace_isolation: true,
    command_timeout_sec: 60,
    require_confirmation_destructive: true,
  },
  permissions: {
    read_files: 'allow',
    write_files: 'ask',
    run_commands: 'ask',
    network_access: 'ask',
    git_push: 'ask',
    system_automation: 'ask',
  },
  privacy_security: {
    redact_secrets_in_logs: true,
    treat_external_as_untrusted: true,
    telemetry_opt_in: false,
    temporary_chat_default: false,
  },
  data_management: {
    auto_backup_projects: true,
    backup_retention_count: 5,
  },
  usage_statistics: {
    track_local_tokens: true,
    reset_period: 'monthly',
  },
  about: {
    app_name: 'bhaiAI',
    version: '0.1.0',
    developer: 'Krushna Kale',
    tagline: 'Your Personal AI. Your Development Partner.',
    theme_origin: 'Extracted read-only from DIA (D:\\Dia-source-1.5.2)',
  },
};

export const FALLBACK_MODEL_CATALOG: ModelCatalogResponse = {
  providers: [
    {
      id: 'gemini',
      name: 'Google Gemini',
      locality: 'cloud',
      configured: false,
      availability: 'not_configured',
      note: 'Connects in Phase 03.',
    },
    {
      id: 'openai',
      name: 'OpenAI',
      locality: 'cloud',
      configured: false,
      availability: 'not_configured',
      note: 'Connects in Phase 03.',
    },
    {
      id: 'anthropic',
      name: 'Anthropic Claude',
      locality: 'cloud',
      configured: false,
      availability: 'not_configured',
      note: 'Connects in Phase 03.',
    },
    {
      id: 'deepseek',
      name: 'DeepSeek',
      locality: 'cloud',
      configured: false,
      availability: 'not_configured',
      note: 'Connects in Phase 03.',
    },
    {
      id: 'ollama',
      name: 'Ollama (Local)',
      locality: 'local',
      configured: false,
      availability: 'offline',
      note: 'Ollama runtime not detected.',
    },
    {
      id: 'custom',
      name: 'Custom OpenAI-Compatible',
      locality: 'custom',
      configured: false,
      availability: 'not_configured',
      note: 'Configure endpoint URL in Settings -> AI Models.',
    },
  ],
  models: [
    {
      id: 'gemini-2.5-flash',
      display_name: 'Gemini 2.5 Flash',
      provider_id: 'gemini',
      provider_name: 'Google Gemini',
      locality: 'cloud',
      context_window: 1_048_576,
      capabilities: ['streaming', 'vision', 'tools', 'reasoning'],
      availability: 'not_configured',
    },
    {
      id: 'gpt-4.1',
      display_name: 'GPT-4.1',
      provider_id: 'openai',
      provider_name: 'OpenAI',
      locality: 'cloud',
      context_window: 1_047_576,
      capabilities: ['streaming', 'vision', 'tools', 'coding'],
      availability: 'not_configured',
    },
    {
      id: 'claude-sonnet-4',
      display_name: 'Claude Sonnet 4',
      provider_id: 'anthropic',
      provider_name: 'Anthropic Claude',
      locality: 'cloud',
      context_window: 200_000,
      capabilities: ['streaming', 'vision', 'tools', 'coding'],
      availability: 'not_configured',
    },
    {
      id: 'deepseek-chat',
      display_name: 'DeepSeek V3',
      provider_id: 'deepseek',
      provider_name: 'DeepSeek',
      locality: 'cloud',
      context_window: 128_000,
      capabilities: ['streaming', 'tools', 'coding'],
      availability: 'not_configured',
    },
    {
      id: 'qwen2.5-coder:3b',
      display_name: 'Qwen 2.5 Coder 3B (Local)',
      provider_id: 'ollama',
      provider_name: 'Ollama',
      locality: 'local',
      context_window: 32_768,
      capabilities: ['streaming', 'coding', 'offline'],
      availability: 'offline',
    },
  ],
};

function mergeSettings(
  current: BhaiAISettings,
  patch: DeepPartial<BhaiAISettings>,
): BhaiAISettings {
  const next = structuredClone(current);
  for (const [sectionKey, sectionPatch] of Object.entries(patch)) {
    if (sectionKey === 'about' || !sectionPatch || typeof sectionPatch !== 'object') continue;
    const key = sectionKey as keyof Omit<BhaiAISettings, 'about'>;
    Object.assign(next[key], sectionPatch);
  }
  return next;
}

export function resolveThemeMode(mode: ThemeMode): 'dark' | 'light' {
  if (mode === 'light' || mode === 'dark') return mode;
  if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: light)').matches) {
    return 'light';
  }
  return 'dark';
}

export function applyDiaThemeToDocument(settings: BhaiAISettings): void {
  if (typeof document === 'undefined') return;
  const html = document.documentElement;
  const resolved = resolveThemeMode(settings.appearance.theme_mode);
  const atmosphere: DiaAtmosphere = settings.appearance.dia_atmosphere;
  html.setAttribute('data-theme', resolved);
  html.setAttribute('data-atmosphere', atmosphere);
  html.setAttribute('data-animations', settings.appearance.animations ? 'true' : 'false');
  const fontPx =
    settings.appearance.font_size === 'sm'
      ? '14px'
      : settings.appearance.font_size === 'lg'
        ? '16.5px'
        : '15px';
  html.style.setProperty('--bhaiai-font-size', fontPx);
}

interface SettingsState {
  settings: BhaiAISettings;
  catalog: ModelCatalogResponse;
  backendOnline: boolean;
  syncError: string | null;
  loading: boolean;
  hydrate: () => Promise<void>;
  updateSettings: (patch: DeepPartial<BhaiAISettings>) => Promise<void>;
  resetSettings: () => Promise<void>;
}

const LOCAL_PREF_KEY = 'bhaiai.settings.cache.v1';

function loadCachedSettings(): BhaiAISettings {
  if (typeof window === 'undefined') return DEFAULT_SETTINGS;
  try {
    const raw = window.localStorage.getItem(LOCAL_PREF_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    return mergeSettings(DEFAULT_SETTINGS, JSON.parse(raw) as DeepPartial<BhaiAISettings>);
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function saveCachedSettings(settings: BhaiAISettings): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LOCAL_PREF_KEY, JSON.stringify(settings));
  } catch {
    /* ignore storage quota failures */
  }
}

let latestUpdateSeq = 0;

export const useSettingsStore = create<SettingsState>((set, get) => ({
  settings: loadCachedSettings(),
  catalog: FALLBACK_MODEL_CATALOG,
  backendOnline: false,
  syncError: null,
  loading: false,

  hydrate: async () => {
    set({ loading: true, syncError: null });
    applyDiaThemeToDocument(get().settings);
    try {
      const [remoteSettings, catalog] = await Promise.all([
        api.getSettings(),
        api.getModelCatalog(),
      ]);
      applyDiaThemeToDocument(remoteSettings);
      saveCachedSettings(remoteSettings);
      set({
        settings: remoteSettings,
        catalog,
        backendOnline: true,
        loading: false,
      });
    } catch (err) {
      set({
        backendOnline: false,
        loading: false,
        syncError: err instanceof Error ? err.message : 'Local backend unreachable',
      });
    }
  },

  updateSettings: async (patch) => {
    const seq = ++latestUpdateSeq;
    const previous = get().settings;
    const optimistic = mergeSettings(previous, patch);
    applyDiaThemeToDocument(optimistic);
    saveCachedSettings(optimistic);
    set({ settings: optimistic, syncError: null });

    try {
      const persisted = await api.patchSettings(patch);
      if (seq !== latestUpdateSeq) return;
      applyDiaThemeToDocument(persisted);
      saveCachedSettings(persisted);
      set({ settings: persisted, backendOnline: true });
    } catch (err) {
      if (seq !== latestUpdateSeq) return;
      set({
        backendOnline: false,
        syncError:
          err instanceof Error
            ? `Saved locally; backend sync pending (${err.message})`
            : 'Saved locally; backend offline',
      });
    }
  },

  resetSettings: async () => {
    try {
      const defaults = await api.resetSettings();
      applyDiaThemeToDocument(defaults);
      saveCachedSettings(defaults);
      set({ settings: defaults, backendOnline: true, syncError: null });
    } catch {
      applyDiaThemeToDocument(DEFAULT_SETTINGS);
      saveCachedSettings(DEFAULT_SETTINGS);
      set({ settings: DEFAULT_SETTINGS, backendOnline: false });
    }
  },
}));
