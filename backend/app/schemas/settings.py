"""Pydantic schemas for all 16 bhaiAI settings categories and model catalog."""

from __future__ import annotations

from typing import Literal
from pydantic import BaseModel, ConfigDict, Field

from app.config import APP_NAME, APP_VERSION, DEVELOPER, TAGLINE

ThemeMode = Literal["dark", "light", "system"]
DiaAtmosphere = Literal[
    "charcoal",
    "celestial",
    "violet",
    "crimson",
    "emerald",
    "gold",
    "rose",
]
IntelligenceMode = Literal["chat", "thinking", "developer", "project", "research", "automation"]
PermissionDecision = Literal["allow", "ask", "deny"]
UiLanguage = Literal["en", "hi", "mr"]


class GeneralSettings(BaseModel):
    launch_at_startup: bool = False
    auto_generate_titles: bool = True
    send_with_enter: bool = True
    show_token_badges: bool = True
    compact_density: bool = False


class AppearanceSettings(BaseModel):
    theme_mode: ThemeMode = "dark"
    dia_atmosphere: DiaAtmosphere = "charcoal"
    animations: bool = True
    ambient_glow: bool = True
    background_grid: bool = True
    font_size: Literal["sm", "md", "lg"] = "md"


class AiModelsSettings(BaseModel):
    default_provider: Literal["gemini", "openai", "anthropic", "deepseek", "ollama", "custom"] = "gemini"
    default_model: str = "gemini-2.5-flash"
    default_mode: IntelligenceMode = "chat"
    stream_responses: bool = True
    ollama_base_url: str = "http://127.0.0.1:11434"
    custom_openai_base_url: str = ""
    monthly_token_limit: int = Field(default=2_000_000, ge=10_000, le=100_000_000)
    temperature: float = Field(default=0.7, ge=0.0, le=2.0)


class PersonalizationSettings(BaseModel):
    display_name: str = Field(default="Krushna Kale", max_length=80)
    preferred_role: str = Field(default="Software Engineer", max_length=80)
    tone_style: Literal["balanced", "concise", "technical", "mentor"] = "balanced"
    enable_personalization: bool = True


class CustomInstructionsSettings(BaseModel):
    about_user: str = Field(default="", max_length=4000)
    response_style: str = Field(default="", max_length=4000)
    apply_to_new_chats: bool = True


class MemorySettings(BaseModel):
    enabled: bool = True
    auto_save_preferences: bool = True
    isolate_project_memories: bool = True
    redact_sensitive_data: bool = True


class VoiceSettings(BaseModel):
    enabled: bool = True
    input_language: Literal["en-IN", "hi-IN", "mr-IN", "en-US"] = "en-IN"
    tts_enabled: bool = False
    interruptible_speech: bool = True
    auto_detect_language: bool = True


class LanguageSettings(BaseModel):
    ui_language: UiLanguage = "en"
    response_language: Literal["auto", "en", "hi", "mr"] = "auto"


class DeveloperToolsSettings(BaseModel):
    workspace_auto_open: bool = False
    editor_font_size: int = Field(default=14, ge=11, le=22)
    tab_size: int = Field(default=2, ge=2, le=8)
    word_wrap: bool = True
    terminal_shell: Literal["powershell", "pwsh", "cmd", "bash"] = "powershell"


class GitHubSettings(BaseModel):
    connected: bool = False
    default_visibility: Literal["private", "public"] = "private"
    require_push_approval: bool = True
    auto_commit_suggestions: bool = True


class AutomationSettings(BaseModel):
    enabled: bool = True
    workspace_isolation: bool = True
    command_timeout_sec: int = Field(default=60, ge=5, le=600)
    require_confirmation_destructive: bool = True


class PermissionsSettings(BaseModel):
    read_files: PermissionDecision = "allow"
    write_files: PermissionDecision = "ask"
    run_commands: PermissionDecision = "ask"
    network_access: PermissionDecision = "ask"
    git_push: PermissionDecision = "ask"
    system_automation: PermissionDecision = "ask"


class PrivacySecuritySettings(BaseModel):
    redact_secrets_in_logs: bool = True
    treat_external_as_untrusted: bool = True
    telemetry_opt_in: bool = False
    temporary_chat_default: bool = False


class DataManagementSettings(BaseModel):
    auto_backup_projects: bool = True
    backup_retention_count: int = Field(default=5, ge=1, le=30)


class UsageStatisticsSettings(BaseModel):
    track_local_tokens: bool = True
    reset_period: Literal["weekly", "monthly"] = "monthly"


class AboutMetadata(BaseModel):
    app_name: str = APP_NAME
    version: str = APP_VERSION
    developer: str = DEVELOPER
    tagline: str = TAGLINE
    theme_origin: str = "Extracted read-only from DIA (D:\\Dia-source-1.5.2)"


class BhaiAISettings(BaseModel):
    model_config = ConfigDict(extra="forbid")

    general: GeneralSettings = Field(default_factory=GeneralSettings)
    appearance: AppearanceSettings = Field(default_factory=AppearanceSettings)
    ai_models: AiModelsSettings = Field(default_factory=AiModelsSettings)
    personalization: PersonalizationSettings = Field(default_factory=PersonalizationSettings)
    custom_instructions: CustomInstructionsSettings = Field(default_factory=CustomInstructionsSettings)
    memory: MemorySettings = Field(default_factory=MemorySettings)
    voice: VoiceSettings = Field(default_factory=VoiceSettings)
    language: LanguageSettings = Field(default_factory=LanguageSettings)
    developer_tools: DeveloperToolsSettings = Field(default_factory=DeveloperToolsSettings)
    github: GitHubSettings = Field(default_factory=GitHubSettings)
    automation: AutomationSettings = Field(default_factory=AutomationSettings)
    permissions: PermissionsSettings = Field(default_factory=PermissionsSettings)
    privacy_security: PrivacySecuritySettings = Field(default_factory=PrivacySecuritySettings)
    data_management: DataManagementSettings = Field(default_factory=DataManagementSettings)
    usage_statistics: UsageStatisticsSettings = Field(default_factory=UsageStatisticsSettings)
    about: AboutMetadata = Field(default_factory=AboutMetadata)


class ProviderInfo(BaseModel):
    id: str
    name: str
    locality: Literal["local", "cloud", "custom"]
    configured: bool
    availability: Literal["available", "not_configured", "offline", "phase_03_pending"]
    note: str


class ModelCatalogEntry(BaseModel):
    id: str
    display_name: str
    provider_id: str
    provider_name: str
    locality: Literal["local", "cloud", "custom"]
    context_window: int
    capabilities: list[str]
    availability: Literal["available", "not_configured", "offline", "phase_03_pending"]


class ModelCatalogResponse(BaseModel):
    providers: list[ProviderInfo]
    models: list[ModelCatalogEntry]
