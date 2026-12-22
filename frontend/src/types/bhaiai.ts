export type ThemeMode = 'dark' | 'light' | 'system';

export type DiaAtmosphere =
  | 'charcoal'
  | 'celestial'
  | 'violet'
  | 'crimson'
  | 'emerald'
  | 'gold'
  | 'rose';

export type IntelligenceMode =
  | 'chat'
  | 'thinking'
  | 'developer'
  | 'project'
  | 'research'
  | 'automation';

export type PermissionDecision = 'allow' | 'ask' | 'deny';

export type SettingsSectionId =
  | 'general'
  | 'appearance'
  | 'ai_models'
  | 'personalization'
  | 'custom_instructions'
  | 'memory'
  | 'voice'
  | 'language'
  | 'developer_tools'
  | 'github'
  | 'automation'
  | 'permissions'
  | 'privacy_security'
  | 'data_management'
  | 'usage_statistics'
  | 'about';

export interface BhaiAISettings {
  general: {
    launch_at_startup: boolean;
    auto_generate_titles: boolean;
    send_with_enter: boolean;
    show_token_badges: boolean;
    compact_density: boolean;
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
    default_provider: 'gemini' | 'openai' | 'anthropic' | 'deepseek' | 'ollama' | 'custom';
    default_model: string;
    default_mode: IntelligenceMode;
    stream_responses: boolean;
    ollama_base_url: string;
    custom_openai_base_url: string;
    monthly_token_limit: number;
    temperature: number;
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
  memory: {
    enabled: boolean;
    auto_save_preferences: boolean;
    isolate_project_memories: boolean;
    redact_sensitive_data: boolean;
  };
  voice: {
    enabled: boolean;
    input_language: 'en-IN' | 'hi-IN' | 'mr-IN' | 'en-US';
    tts_enabled: boolean;
    interruptible_speech: boolean;
    auto_detect_language: boolean;
  };
  language: {
    ui_language: 'en' | 'hi' | 'mr';
    response_language: 'auto' | 'en' | 'hi' | 'mr';
  };
  developer_tools: {
    workspace_auto_open: boolean;
    editor_font_size: number;
    tab_size: number;
    word_wrap: boolean;
    terminal_shell: 'powershell' | 'pwsh' | 'cmd' | 'bash';
  };
  github: {
    connected: boolean;
    default_visibility: 'private' | 'public';
    require_push_approval: boolean;
    auto_commit_suggestions: boolean;
  };
  automation: {
    enabled: boolean;
    workspace_isolation: boolean;
    command_timeout_sec: number;
    require_confirmation_destructive: boolean;
  };
  permissions: {
    read_files: PermissionDecision;
    write_files: PermissionDecision;
    run_commands: PermissionDecision;
    network_access: PermissionDecision;
    git_push: PermissionDecision;
    system_automation: PermissionDecision;
  };
  privacy_security: {
    redact_secrets_in_logs: boolean;
    treat_external_as_untrusted: boolean;
    telemetry_opt_in: boolean;
    temporary_chat_default: boolean;
  };
  data_management: {
    auto_backup_projects: boolean;
    backup_retention_count: number;
  };
  usage_statistics: {
    track_local_tokens: boolean;
    reset_period: 'weekly' | 'monthly';
  };
  about: {
    app_name: string;
    version: string;
    developer: string;
    tagline: string;
    theme_origin: string;
  };
}

export interface ProviderInfo {
  id: string;
  name: string;
  locality: 'local' | 'cloud' | 'custom';
  configured: boolean;
  availability: 'available' | 'not_configured' | 'offline' | 'phase_03_pending';
  note: string;
}

export interface ModelCatalogEntry {
  id: string;
  display_name: string;
  provider_id: string;
  provider_name: string;
  locality: 'local' | 'cloud' | 'custom';
  context_window: number;
  capabilities: string[];
  availability: 'available' | 'not_configured' | 'offline' | 'phase_03_pending';
}

export interface ModelCatalogResponse {
  providers: ProviderInfo[];
  models: ModelCatalogEntry[];
}

export interface HealthResponse {
  status: string;
  app: string;
  version: string;
  developer: string;
  tagline: string;
  phase: string;
  runtime: {
    python: string;
    platform: string;
    sqlite: string;
    cpu_count: number;
    ram_total_gb: number;
  };
  data_dir: string;
}

export interface AttachmentItem {
  id: string;
  name: string;
  size: number;
  mimeType: string;
  kind: 'image' | 'file';
  previewUrl?: string;
  textSnippet?: string;
}

export interface MessageNode {
  id: string;
  parentId: string | null;
  role: 'user' | 'assistant' | 'system';
  content: string;
  createdAt: string;
  modelId?: string;
  mode?: IntelligenceMode;
  attachments?: AttachmentItem[];
  contextPaths?: string[];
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
  projectId: string | null;
  modelId: string;
  mode: IntelligenceMode;
  nodes: Record<string, MessageNode>;
  rootIds: string[];
  activeRootIndex: number;
}

export interface ProjectWorkspace {
  id: string;
  name: string;
  path: string;
  description: string;
  createdAt: string;
}

export type DeepPartial<T> = {
  [K in keyof T]?: T[K] extends object ? DeepPartial<T[K]> : T[K];
};
