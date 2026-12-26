"""Pydantic schemas for cloud-only bhaiAI settings."""

from __future__ import annotations

from typing import Literal
from pydantic import BaseModel, ConfigDict, Field

from app.config import APP_NAME, APP_VERSION, DEVELOPER, TAGLINE

ThemeMode = Literal["dark", "light", "system"]
VoiceLanguage = Literal["en-IN", "en-US", "hi-IN", "mr-IN"]
DiaAtmosphere = Literal[
    "charcoal",
    "celestial",
    "violet",
    "crimson",
    "emerald",
    "gold",
    "rose",
]


class GeneralSettings(BaseModel):
    auto_generate_titles: bool = True
    send_with_enter: bool = True
    show_token_badges: bool = True
    voice_language: VoiceLanguage = "en-IN"


class AppearanceSettings(BaseModel):
    theme_mode: ThemeMode = "dark"
    dia_atmosphere: DiaAtmosphere = "charcoal"
    animations: bool = True
    ambient_glow: bool = True
    background_grid: bool = True
    font_size: Literal["sm", "md", "lg"] = "md"


class AiModelsSettings(BaseModel):
    default_provider: Literal["gemini", "groq", "openrouter"] = "gemini"
    default_model: str = ""
    stream_responses: bool = True
    prefer_free_tier: bool = True
    enable_free_fallback: bool = True
    allow_paid_models: bool = False
    temperature: float = Field(default=0.7, ge=0.0, le=2.0)
    timeout_sec: float = Field(default=60.0, ge=5.0, le=300.0)
    monthly_token_limit: int = Field(default=2_000_000, ge=10_000, le=100_000_000)


class PersonalizationSettings(BaseModel):
    display_name: str = Field(default="Krushna Kale", max_length=80)
    preferred_role: str = Field(default="Software Engineer", max_length=80)
    tone_style: Literal["balanced", "concise", "technical", "mentor"] = "balanced"
    enable_personalization: bool = True


class CustomInstructionsSettings(BaseModel):
    about_user: str = Field(default="", max_length=4000)
    response_style: str = Field(default="", max_length=4000)
    apply_to_new_chats: bool = True


class PrivacySecuritySettings(BaseModel):
    temporary_chat_default: bool = False


class MemorySettings(BaseModel):
    enabled: bool = True
    max_injected: int = Field(default=8, ge=1, le=20)


class AboutMetadata(BaseModel):
    app_name: str = APP_NAME
    version: str = APP_VERSION
    developer: str = DEVELOPER
    tagline: str = TAGLINE
    architecture: str = "Cloud AI Architecture (Gemini, Groq, OpenRouter)"
    theme_origin: str = "Extracted read-only from DIA (D:\\Dia-source-1.5.2)"


class BhaiAISettings(BaseModel):
    model_config = ConfigDict(extra="ignore")

    general: GeneralSettings = Field(default_factory=GeneralSettings)
    appearance: AppearanceSettings = Field(default_factory=AppearanceSettings)
    ai_models: AiModelsSettings = Field(default_factory=AiModelsSettings)
    personalization: PersonalizationSettings = Field(default_factory=PersonalizationSettings)
    custom_instructions: CustomInstructionsSettings = Field(default_factory=CustomInstructionsSettings)
    privacy_security: PrivacySecuritySettings = Field(default_factory=PrivacySecuritySettings)
    memory: MemorySettings = Field(default_factory=MemorySettings)
    about: AboutMetadata = Field(default_factory=AboutMetadata)
