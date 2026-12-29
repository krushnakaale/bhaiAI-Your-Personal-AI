"""Pydantic schemas for Cloud AI provider verification, chat streaming, and token tracking."""

from __future__ import annotations

from typing import Any, Literal
from pydantic import BaseModel, ConfigDict, Field, model_validator

ProviderId = Literal["gemini", "groq", "openrouter"]
MemoryCategory = Literal["preference", "project", "workflow", "fact"]
AttachmentKind = Literal["image", "pdf", "audio", "text"]
AspectRatio = Literal["1:1", "16:9", "9:16", "4:3", "3:2"]
ImageStylePreset = Literal["realistic", "cinematic", "portrait", "art", "3d", "logo"]
ImageQuality = Literal["standard", "hd"]
ToneStyle = Literal["balanced", "concise", "technical", "mentor"]


class AttachmentItem(BaseModel):
    id: str
    name: str
    mime_type: str
    size_bytes: int
    kind: AttachmentKind
    url: str


class ProviderStatusItem(BaseModel):
    id: str
    name: str
    locality: Literal["cloud"] = "cloud"
    configured: bool
    reachable: bool
    status: Literal["ready", "not_configured", "offline", "no_models", "rate_limited", "error", "planned"]
    message: str
    model_count: int = 0


class LiveModelItem(BaseModel):
    id: str
    display_name: str
    provider_id: ProviderId
    provider_name: str
    context_window: int | None = None
    is_free_tier: bool = True
    available: bool = True
    details: str = ""


class ProvidersStatusResponse(BaseModel):
    providers: list[ProviderStatusItem]
    models: list[LiveModelItem]
    has_ready_provider: bool


class VerifyProviderKeyRequest(BaseModel):
    api_key: str = Field(min_length=8, max_length=512)
    save: bool = True


class VerifyProviderKeyResponse(BaseModel):
    ok: bool
    saved: bool
    message: str
    models: list[LiveModelItem] = Field(default_factory=list)


VerifyGeminiKeyRequest = VerifyProviderKeyRequest
VerifyGeminiKeyResponse = VerifyProviderKeyResponse


class ChatMessageInput(BaseModel):
    role: Literal["user", "assistant", "system"]
    content: str = Field(default="", max_length=100_000)
    attachment_ids: list[str] = Field(default_factory=list, max_length=10)

    @model_validator(mode="after")
    def _require_content_or_attachment(self) -> ChatMessageInput:
        if not self.content.strip() and not self.attachment_ids:
            raise ValueError("Message must include text or at least one attachment.")
        return self


class WebSourceItem(BaseModel):
    title: str
    url: str


class ChatStreamRequest(BaseModel):
    request_id: str | None = Field(default=None, max_length=64)
    provider_id: ProviderId = "gemini"
    model_id: str = Field(min_length=1, max_length=200)
    messages: list[ChatMessageInput] = Field(min_length=1, max_length=200)
    response_style: ToneStyle | None = None
    web_search: bool = False
    temperature: float | None = Field(default=None, ge=0.0, le=2.0)
    timeout_sec: float | None = Field(default=None, ge=5.0, le=300.0)
    project_id: str | None = Field(default=None, max_length=64)
    context_files: list[str] = Field(default_factory=list, max_length=12)


class ModelUsageSummary(BaseModel):
    provider_id: str
    model_id: str
    request_count: int
    prompt_tokens: int
    completion_tokens: int
    total_tokens: int


class UsageStatsResponse(BaseModel):
    request_count: int
    prompt_tokens: int
    completion_tokens: int
    total_tokens: int
    monthly_limit: int
    by_model: list[ModelUsageSummary]


class ImageGenerateRequest(BaseModel):
    request_id: str | None = Field(default=None, max_length=64)
    prompt: str = Field(min_length=1, max_length=4000)
    model_id: str | None = Field(default=None, max_length=200)
    image_model: str | None = Field(default=None, max_length=120)
    aspect_ratio: AspectRatio = "1:1"
    style: ImageStylePreset = "realistic"
    quality: ImageQuality = "standard"
    auto_enhance: bool = True
    negative_prompt: str = Field(default="", max_length=600)
    reference_attachment_ids: list[str] = Field(default_factory=list, max_length=4)


class ImageGenerateResponse(BaseModel):
    ok: bool
    provider_id: str
    model_id: str
    caption: str
    enhanced_prompt: str | None = None
    style: ImageStylePreset = "realistic"
    dimensions: str | None = None
    notice: str | None = None
    attachments: list[AttachmentItem] = Field(default_factory=list)
    usage: dict[str, int] | None = None


class VerifyPollinationsKeyRequest(BaseModel):
    api_key: str = Field(min_length=6, max_length=512)
    save: bool = True


class PollinationsImageModelItem(BaseModel):
    id: str
    name: str
    description: str = ""


class PollinationsStatusResponse(BaseModel):
    configured: bool
    ok: bool
    saved: bool = False
    message: str
    models: list[PollinationsImageModelItem] = Field(default_factory=list)


class ConversationPayload(BaseModel):
    model_config = ConfigDict(extra="allow")

    id: str = Field(min_length=1, max_length=64)
    title: str = Field(default="New Chat", max_length=200)
    createdAt: str = Field(min_length=1, max_length=64)
    updatedAt: str = Field(min_length=1, max_length=64)
    pinned: bool = False
    archived: bool = False
    temporary: bool = False
    providerId: ProviderId = "gemini"
    modelId: str = Field(default="", max_length=200)
    nodes: dict[str, dict[str, Any]] = Field(default_factory=dict)
    rootIds: list[str] = Field(default_factory=list)
    activeRootIndex: int = 0


class ConversationsSyncRequest(BaseModel):
    conversations: list[ConversationPayload] = Field(default_factory=list, max_length=500)


class ConversationsListResponse(BaseModel):
    conversations: list[ConversationPayload] = Field(default_factory=list)
    count: int = 0


class MemoryCreateRequest(BaseModel):
    content: str = Field(min_length=2, max_length=2000)
    category: MemoryCategory = "fact"
    pinned: bool = False


class MemoryUpdateRequest(BaseModel):
    content: str | None = Field(default=None, min_length=2, max_length=2000)
    category: MemoryCategory | None = None
    pinned: bool | None = None


class MemoryItem(BaseModel):
    id: str
    content: str
    category: MemoryCategory
    pinned: bool
    createdAt: str
    updatedAt: str


class MemoriesListResponse(BaseModel):
    memories: list[MemoryItem] = Field(default_factory=list)
    count: int = 0


ProjectTemplate = Literal["empty", "python-fastapi", "web-app"]


class ProjectCreateRequest(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    root_path: str | None = Field(default=None, max_length=500)
    description: str = Field(default="", max_length=1000)
    create_if_missing: bool = True
    starter_template: ProjectTemplate = "empty"


class ProjectItem(BaseModel):
    id: str
    name: str
    rootPath: str
    description: str = ""
    exists: bool = True
    createdAt: str
    updatedAt: str


class ProjectsListResponse(BaseModel):
    projects: list[ProjectItem] = Field(default_factory=list)
    count: int = 0


class ProjectTreeEntry(BaseModel):
    path: str
    name: str
    kind: Literal["file", "dir"]
    size_bytes: int = 0


class ProjectTreeResponse(BaseModel):
    project: ProjectItem
    entries: list[ProjectTreeEntry] = Field(default_factory=list)
    truncated: bool = False


class ProjectFileResponse(BaseModel):
    path: str
    content: str
    size_bytes: int
    truncated: bool = False


class ProjectFileProposal(BaseModel):
    path: str = Field(min_length=1, max_length=400)
    content: str = Field(max_length=500_000)


class ProjectPreviewRequest(BaseModel):
    changes: list[ProjectFileProposal] = Field(min_length=1, max_length=40)


class ProjectFileDiff(BaseModel):
    path: str
    action: Literal["create", "update", "unchanged"]
    diff: str
    size_bytes: int


class ProjectPreviewResponse(BaseModel):
    results: list[ProjectFileDiff] = Field(default_factory=list)


class ProjectApplyResponse(BaseModel):
    ok: bool
    applied_count: int
    backup_dir: str | None = None
    results: list[ProjectFileDiff] = Field(default_factory=list)


class ProjectFolderCreateRequest(BaseModel):
    path: str = Field(min_length=1, max_length=400)


class ProjectFolderResponse(BaseModel):
    ok: bool
    path: str
