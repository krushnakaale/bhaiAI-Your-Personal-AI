export type ThemeMode = 'dark' | 'light' | 'system';

export type VoiceLanguage = 'en-IN' | 'en-US' | 'hi-IN' | 'mr-IN';

export type AttachmentKind = 'image' | 'pdf' | 'audio' | 'text';
export type ImageAspectRatio = '1:1' | '16:9' | '9:16' | '4:3' | '3:2';
export type ImageStylePreset =
  | 'realistic'
  | 'cinematic'
  | 'portrait'
  | 'art'
  | '3d'
  | 'logo';
export type ImageQuality = 'standard' | 'hd';
export type ComposerMode = 'chat' | 'image';
export type ToneStyle = 'balanced' | 'concise' | 'technical' | 'mentor';

export interface ChatAttachment {
  id: string;
  name: string;
  mime_type: string;
  size_bytes: number;
  kind: AttachmentKind;
  url: string;
}

export type DiaAtmosphere =
  | 'charcoal'
  | 'celestial'
  | 'violet'
  | 'crimson'
  | 'emerald'
  | 'gold'
  | 'rose';

export type ProviderId = 'gemini' | 'groq' | 'openrouter';

export type SettingsSectionId =
  | 'general'
  | 'appearance'
  | 'ai_models'
  | 'personalization'
  | 'custom_instructions'
  | 'memory'
  | 'data_management'
  | 'about';

export type MemoryCategory = 'preference' | 'project' | 'workflow' | 'fact';

export interface MemoryItem {
  id: string;
  content: string;
  category: MemoryCategory;
  pinned: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface MemoriesListResponse {
  memories: MemoryItem[];
  count: number;
}

export type ProjectTemplate = 'empty' | 'python-fastapi' | 'web-app';

export interface ProjectItem {
  id: string;
  name: string;
  rootPath: string;
  description: string;
  exists: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectTreeEntry {
  path: string;
  name: string;
  kind: 'file' | 'dir';
  size_bytes: number;
}

export interface ProjectFileProposal {
  path: string;
  content: string;
}

export interface ProjectFileDiff {
  path: string;
  action: 'create' | 'update' | 'unchanged';
  diff: string;
  size_bytes: number;
}

export interface ProjectApplyResponse {
  ok: boolean;
  applied_count: number;
  backup_dir?: string | null;
  results: ProjectFileDiff[];
}

export interface BhaiAISettings {
  general: {
    auto_generate_titles: boolean;
    send_with_enter: boolean;
    show_token_badges: boolean;
    voice_language: VoiceLanguage;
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
    default_provider: ProviderId;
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
    tone_style: ToneStyle;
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
  memory: {
    enabled: boolean;
    max_injected: number;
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

export interface VerifyProviderKeyResponse {
  ok: boolean;
  saved: boolean;
  message: string;
  models: LiveModelItem[];
}

export type VerifyGeminiKeyResponse = VerifyProviderKeyResponse;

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

export interface PollinationsImageModelItem {
  id: string;
  name: string;
  description: string;
}

export interface PollinationsStatusResponse {
  configured: boolean;
  ok: boolean;
  saved?: boolean;
  message: string;
  models: PollinationsImageModelItem[];
}

export interface ImageGenerateResponse {
  ok: boolean;
  provider_id: string;
  model_id: string;
  caption: string;
  enhanced_prompt?: string | null;
  style?: ImageStylePreset;
  dimensions?: string | null;
  notice?: string | null;
  attachments: ChatAttachment[];
  usage?: TokenUsage | null;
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

export interface WebSourceItem {
  title: string;
  url: string;
}

export interface MessageNode {
  id: string;
  parentId: string | null;
  role: 'user' | 'assistant';
  content: string;
  attachments?: ChatAttachment[];
  createdAt: string;
  providerId?: ProviderId;
  modelId?: string;
  status?: 'streaming' | 'complete' | 'error' | 'cancelled';
  generationMode?: ComposerMode;
  webSearch?: boolean;
  webSearchQueries?: string[];
  sources?: WebSourceItem[];
  imagePrompt?: string;
  imageAspectRatio?: ImageAspectRatio;
  imageStyle?: ImageStylePreset;
  imageQuality?: ImageQuality;
  imageModel?: string;
  imageEnhance?: boolean;
  enhancedPrompt?: string;
  imageDimensions?: string;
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

export interface KrutixUserItem {
  id: string;
  name: string;
  email: string;
  email_verified: boolean;
  provider: string;
  joined_at: string;
  last_login_at: string;
}

export interface KrutixAuthStatusResponse {
  authenticated: boolean;
  user: KrutixUserItem | null;
  sso_configured: boolean;
  krutix_base_url: string;
  client_id: string;
  authorize_endpoint: string;
  register_portal_url: string;
}

export type DeepPartial<T> = {
  [K in keyof T]?: T[K] extends object ? DeepPartial<T[K]> : T[K];
};
