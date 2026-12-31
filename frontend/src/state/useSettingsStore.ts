import { create } from 'zustand';
import { api } from '@/services/api';
import type {
  BhaiAISettings,
  DeepPartial,
  DiaAtmosphere,
  MemoryCategory,
  MemoryItem,
  PollinationsStatusResponse,
  ProvidersStatusResponse,
  ThemeMode,
  UsageStatsResponse,
} from '@/types/bhaiai';

export const DEFAULT_SETTINGS: BhaiAISettings = {
  general: {
    auto_generate_titles: true,
    send_with_enter: true,
    show_token_badges: true,
    voice_language: 'en-IN',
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
    default_model: '',
    stream_responses: true,
    prefer_free_tier: true,
    enable_free_fallback: true,
    allow_paid_models: true,
    temperature: 0.7,
    timeout_sec: 60,
    monthly_token_limit: 2_000_000,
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
  privacy_security: {
    temporary_chat_default: false,
  },
  memory: {
    enabled: true,
    max_injected: 8,
  },
  about: {
    app_name: 'bhaiAI',
    version: '0.1.0',
    developer: 'Krushna Kale',
    tagline: 'Your Personal AI. Your Development Partner.',
    architecture: 'Cloud AI Architecture (Gemini, Groq, OpenRouter)',
    theme_origin: 'Extracted read-only from DIA (D:\\Dia-source-1.5.2)',
  },
};

export const EMPTY_PROVIDERS_STATUS: ProvidersStatusResponse = {
  providers: [],
  models: [],
  has_ready_provider: false,
};

export const EMPTY_POLLINATIONS_STATUS: PollinationsStatusResponse = {
  configured: false,
  ok: false,
  saved: false,
  message:
    'No Pollinations key configured. Free Classic mode works automatically; add a free key from enter.pollinations.ai to unlock HD FLUX.2 / Z-Image.',
  models: [],
};

function mergeSettings(
  current: BhaiAISettings,
  patch: DeepPartial<BhaiAISettings>,
): BhaiAISettings {
  const next = structuredClone(current);
  for (const [sectionKey, sectionPatch] of Object.entries(patch)) {
    if (sectionKey === 'about' || !sectionPatch || typeof sectionPatch !== 'object') continue;
    const key = sectionKey as keyof Omit<BhaiAISettings, 'about'>;
    if (next[key] && typeof next[key] === 'object') {
      Object.assign(next[key], sectionPatch);
    }
  }
  return next;
}

export function resolveThemeMode(mode: ThemeMode): 'dark' | 'light' {
  if (mode === 'light' || mode === 'dark') return mode;
  if (
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-color-scheme: light)').matches
  ) {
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
  accountScope: string;
  settings: BhaiAISettings;
  providersStatus: ProvidersStatusResponse;
  pollinationsStatus: PollinationsStatusResponse;
  usageStats: UsageStatsResponse | null;
  memories: MemoryItem[];
  checkingProviders: boolean;
  backendOnline: boolean;
  syncError: string | null;
  loading: boolean;
  setSettingsScope: (scope: string) => void;
  hydrate: () => Promise<void>;
  refreshProviders: () => Promise<ProvidersStatusResponse>;
  refreshPollinations: () => Promise<PollinationsStatusResponse>;
  refreshUsage: () => Promise<void>;
  resetUsage: () => Promise<void>;
  clearLocalMemories: () => void;
  refreshMemories: (query?: string) => Promise<void>;
  addMemory: (payload: {
    content: string;
    category?: MemoryCategory;
    pinned?: boolean;
  }) => Promise<MemoryItem>;
  updateMemory: (
    memoryId: string,
    payload: { content?: string; category?: MemoryCategory; pinned?: boolean },
  ) => Promise<MemoryItem>;
  deleteMemory: (memoryId: string) => Promise<void>;
  clearAllMemories: () => Promise<void>;
  updateSettings: (patch: DeepPartial<BhaiAISettings>) => Promise<void>;
  resetSettings: () => Promise<void>;
}

const LOCAL_PREF_KEY = 'bhaiai.settings.cache.v2';

function getScopedPrefKey(scope = 'guest'): string {
  const safe = (scope || 'guest').trim() || 'guest';
  return `${LOCAL_PREF_KEY}:${safe}`;
}

function loadCachedSettings(scope = 'guest'): BhaiAISettings {
  if (typeof window === 'undefined') return DEFAULT_SETTINGS;
  try {
    const raw = window.localStorage.getItem(getScopedPrefKey(scope));
    if (!raw) return DEFAULT_SETTINGS;
    return mergeSettings(DEFAULT_SETTINGS, JSON.parse(raw) as DeepPartial<BhaiAISettings>);
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function saveCachedSettings(settings: BhaiAISettings, scopeOverride?: string): void {
  if (typeof window === 'undefined') return;
  try {
    const scope = scopeOverride ?? useSettingsStore.getState().accountScope;
    window.localStorage.setItem(getScopedPrefKey(scope), JSON.stringify(settings));
  } catch {
    /* ignore */
  }
}

let latestUpdateSeq = 0;
let latestMemorySeq = 0;

export const useSettingsStore = create<SettingsState>((set, get) => ({
  accountScope: 'guest',
  settings: loadCachedSettings('guest'),
  providersStatus: EMPTY_PROVIDERS_STATUS,
  pollinationsStatus: EMPTY_POLLINATIONS_STATUS,
  usageStats: null,
  memories: [],
  checkingProviders: false,
  backendOnline: false,
  syncError: null,
  loading: false,

  setSettingsScope: (scope) => {
    const safeScope = (scope || 'guest').trim() || 'guest';
    latestUpdateSeq += 1;
    latestMemorySeq += 1;
    const cached = loadCachedSettings(safeScope);
    applyDiaThemeToDocument(cached);
    set({
      accountScope: safeScope,
      settings: cached,
      usageStats: null,
      memories: [],
      syncError: null,
    });
  },

  hydrate: async () => {
    const requestedScope = get().accountScope;
    set({ loading: true, checkingProviders: true, syncError: null });
    applyDiaThemeToDocument(get().settings);
    try {
      const [remoteSettings, providersStatus, usageStats, pollinationsStatus, memoriesResp] =
        await Promise.all([
          api.getSettings(),
          api.getProvidersStatus(),
          api.getUsageStats(),
          api.getPollinationsStatus().catch(() => EMPTY_POLLINATIONS_STATUS),
          api.listMemories().catch(() => ({ memories: [], count: 0 })),
        ]);
      if (get().accountScope !== requestedScope) {
        return;
      }
      applyDiaThemeToDocument(remoteSettings);
      saveCachedSettings(remoteSettings, requestedScope);
      set({
        settings: remoteSettings,
        providersStatus,
        pollinationsStatus,
        usageStats,
        memories: memoriesResp.memories,
        checkingProviders: false,
        backendOnline: true,
        loading: false,
      });
    } catch (err) {
      if (get().accountScope !== requestedScope) {
        return;
      }
      set({
        backendOnline: false,
        checkingProviders: false,
        loading: false,
        syncError: err instanceof Error ? err.message : 'Service unreachable',
      });
    }
  },

  refreshProviders: async () => {
    set({ checkingProviders: true });
    try {
      const providersStatus = await api.getProvidersStatus();
      set({ providersStatus, checkingProviders: false, backendOnline: true });
      return providersStatus;
    } catch (err) {
      set({
        checkingProviders: false,
        backendOnline: false,
        syncError: err instanceof Error ? err.message : 'Backend unreachable',
      });
      return get().providersStatus;
    }
  },

  refreshPollinations: async () => {
    try {
      const pollinationsStatus = await api.getPollinationsStatus();
      set({ pollinationsStatus });
      return pollinationsStatus;
    } catch {
      return get().pollinationsStatus;
    }
  },

  refreshUsage: async () => {
    try {
      const usageStats = await api.getUsageStats();
      set({ usageStats });
    } catch {
      /* ignore transient fetch failure */
    }
  },

  resetUsage: async () => {
    try {
      const usageStats = await api.resetUsageStats();
      set({ usageStats });
    } catch {
      /* ignore */
    }
  },

  clearLocalMemories: () => {
    latestMemorySeq += 1;
    set({ memories: [] });
  },

  refreshMemories: async (query = '') => {
    const seq = ++latestMemorySeq;
    try {
      const res = await api.listMemories(query);
      if (seq !== latestMemorySeq) return;
      set({ memories: res.memories });
    } catch {
      /* ignore transient fetch failure */
    }
  },

  addMemory: async (payload) => {
    const created = await api.createMemory(payload);
    set((state) => {
      const rest = state.memories.filter((m) => m.id !== created.id);
      return { memories: [created, ...rest] };
    });
    return created;
  },

  updateMemory: async (memoryId, payload) => {
    const updated = await api.updateMemory(memoryId, payload);
    set((state) => ({
      memories: state.memories.map((m) => (m.id === updated.id ? updated : m)),
    }));
    return updated;
  },

  deleteMemory: async (memoryId) => {
    await api.deleteMemory(memoryId);
    set((state) => ({
      memories: state.memories.filter((m) => m.id !== memoryId),
    }));
  },

  clearAllMemories: async () => {
    await api.clearAllMemories();
    set({ memories: [] });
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
