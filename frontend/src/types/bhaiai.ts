export type ThemeMode = 'dark' | 'light' | 'system';

export type DiaAtmosphere =
  | 'charcoal'
  | 'celestial'
  | 'violet'
  | 'crimson'
  | 'emerald'
  | 'gold'
  | 'rose';

export type ProviderId = 'gemini';

export type SettingsSectionId =
  | 'general'
  | 'appearance'
  | 'ai_models'
  | 'personalization'
  | 'custom_instructions'
  | 'data_management'
  | 'about';

export interface BhaiAISettings {
  general: {
    auto_generate_titles: boolean;
    send_with_enter: boolean;
    show_token_badges: boolean;
  };
  appearance: {
    theme_mode: ThemeMode;
    dia_atmosphere: DiaAtmosphere;
    animations: boolean;
    ambient_glow: boolean;
    background_grid: boolean;
    font_size: 'sm' | 'md' | 'lg';
  };
  ai_models: {
    default_provider: 'gemini';
    default_model: string;
    stream_responses: boolean;
    prefer_free_tier: boolean;
    enable_free_fallback: boolean;
    allow_paid_models: boolean;
    temperature: number;
    timeout_sec: number;
    monthly_token_limit: number;
  };
  personalization: {
    display_name: string;
    preferred_role: string;
    tone_style: 'balanced' | 'concise' | 'technical' | 'mentor';
    enable_personalization: boolean;
  };
  custom_instructions: {
    about_user: string;
    response_style: string;
    apply_to_new_chats: boolean;
  };
  privacy_security: {
    temporary_chat_default: boolean;
  };
  about: {
    app_name: string;
    version: string;
    developer: string;
    tagline: string;
    architecture: string;
    theme_origin: string;
  };
}

export interface ProviderStatusItem {
  id: string;
  name: string;
  locality: 'cloud';
  configured: boolean;
  reachable: boolean;
  status:
    | 'ready'
    | 'not_configured'
    | 'offline'
    | 'no_models'
    | 'rate_limited'
    | 'error'
    | 'planned';
  message: string;
  model_count: number;
}

export interface LiveModelItem {
  id: string;
  display_name: string;
  provider_id: ProviderId;
  provider_name: string;
  context_window?: number | null;
  is_free_tier: boolean;
  available: boolean;
  details: string;
}

export interface ProvidersStatusResponse {
  providers: ProviderStatusItem[];
  models: LiveModelItem[];
  has_ready_provider: boolean;
}

export interface VerifyGeminiKeyResponse {
  ok: boolean;
  saved: boolean;
  message: string;
  models: LiveModelItem[];
}

export interface ModelUsageSummary {
  provider_id: string;
  model_id: string;
  request_count: number;
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
}

export interface UsageStatsResponse {
  request_count: number;
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
  monthly_limit: number;
  by_model: ModelUsageSummary[];
}

export interface HealthResponse {
  status: string;
  app: string;
  version: string;
  developer: string;
  tagline: string;
  architecture: string;
  runtime: {
    python: string;
    platform: string;
    sqlite: string;
    cpu_count: number;
    ram_total_gb: number;
  };
  data_dir: string;
}

export interface TokenUsage {
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
}

export interface MessageNode {
  id: string;
  parentId: string | null;
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
  providerId?: ProviderId;
  modelId?: string;
  status?: 'streaming' | 'complete' | 'error' | 'cancelled';
  errorMessage?: string;
  noticeMessage?: string;
  usage?: TokenUsage;
  childrenIds: string[];
  activeChildIndex: number;
}

export interface Conversation {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  pinned: boolean;
  archived: boolean;
  temporary: boolean;
  providerId: ProviderId;
  modelId: string;
  nodes: Record<string, MessageNode>;
  rootIds: string[];
  activeRootIndex: number;
}

export type DeepPartial<T> = {
  [K in keyof T]?: T[K] extends object ? DeepPartial<T[K]> : T[K];
};
