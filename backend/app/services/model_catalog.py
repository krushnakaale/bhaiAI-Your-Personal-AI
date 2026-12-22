"""Provider and model catalog metadata for Phase 01-02 (pre-Phase 03 execution)."""

from __future__ import annotations

import shutil

from app.schemas.settings import ModelCatalogEntry, ModelCatalogResponse, ProviderInfo


def build_model_catalog() -> ModelCatalogResponse:
    """Return honest provider & model metadata reflecting local environment status."""
    ollama_installed = shutil.which("ollama") is not None
    ollama_note = (
        "Ollama CLI detected; provider streaming adapter attaches in Phase 03."
        if ollama_installed
        else "Ollama runtime not detected on PATH."
    )

    providers = [
        ProviderInfo(
            id="gemini",
            name="Google Gemini",
            locality="cloud",
            configured=False,
            availability="not_configured",
            note="API key vault & streaming adapter connect in Phase 03.",
        ),
        ProviderInfo(
            id="openai",
            name="OpenAI",
            locality="cloud",
            configured=False,
            availability="not_configured",
            note="API key vault & streaming adapter connect in Phase 03.",
        ),
        ProviderInfo(
            id="anthropic",
            name="Anthropic Claude",
            locality="cloud",
            configured=False,
            availability="not_configured",
            note="API key vault & streaming adapter connect in Phase 03.",
        ),
        ProviderInfo(
            id="deepseek",
            name="DeepSeek",
            locality="cloud",
            configured=False,
            availability="not_configured",
            note="API key vault & streaming adapter connect in Phase 03.",
        ),
        ProviderInfo(
            id="ollama",
            name="Ollama (Local)",
            locality="local",
            configured=ollama_installed,
            availability="phase_03_pending" if ollama_installed else "offline",
            note=ollama_note,
        ),
        ProviderInfo(
            id="custom",
            name="Custom OpenAI-Compatible",
            locality="custom",
            configured=False,
            availability="not_configured",
            note="Configure custom endpoint URL in Settings -> AI Models.",
        ),
    ]

    status_by_provider = {p.id: p.availability for p in providers}

    models = [
        ModelCatalogEntry(
            id="gemini-2.5-flash",
            display_name="Gemini 2.5 Flash",
            provider_id="gemini",
            provider_name="Google Gemini",
            locality="cloud",
            context_window=1_048_576,
            capabilities=["streaming", "vision", "tools", "reasoning"],
            availability=status_by_provider["gemini"],
        ),
        ModelCatalogEntry(
            id="gemini-2.5-pro",
            display_name="Gemini 2.5 Pro",
            provider_id="gemini",
            provider_name="Google Gemini",
            locality="cloud",
            context_window=1_048_576,
            capabilities=["streaming", "vision", "tools", "reasoning", "coding"],
            availability=status_by_provider["gemini"],
        ),
        ModelCatalogEntry(
            id="gpt-4.1",
            display_name="GPT-4.1",
            provider_id="openai",
            provider_name="OpenAI",
            locality="cloud",
            context_window=1_047_576,
            capabilities=["streaming", "vision", "tools", "coding"],
            availability=status_by_provider["openai"],
        ),
        ModelCatalogEntry(
            id="o4-mini",
            display_name="o4-mini",
            provider_id="openai",
            provider_name="OpenAI",
            locality="cloud",
            context_window=200_000,
            capabilities=["streaming", "reasoning", "tools", "coding"],
            availability=status_by_provider["openai"],
        ),
        ModelCatalogEntry(
            id="claude-sonnet-4",
            display_name="Claude Sonnet 4",
            provider_id="anthropic",
            provider_name="Anthropic Claude",
            locality="cloud",
            context_window=200_000,
            capabilities=["streaming", "vision", "tools", "coding"],
            availability=status_by_provider["anthropic"],
        ),
        ModelCatalogEntry(
            id="deepseek-chat",
            display_name="DeepSeek V3",
            provider_id="deepseek",
            provider_name="DeepSeek",
            locality="cloud",
            context_window=128_000,
            capabilities=["streaming", "tools", "coding"],
            availability=status_by_provider["deepseek"],
        ),
        ModelCatalogEntry(
            id="deepseek-reasoner",
            display_name="DeepSeek R1",
            provider_id="deepseek",
            provider_name="DeepSeek",
            locality="cloud",
            context_window=128_000,
            capabilities=["streaming", "reasoning", "coding"],
            availability=status_by_provider["deepseek"],
        ),
        ModelCatalogEntry(
            id="qwen2.5-coder:3b",
            display_name="Qwen 2.5 Coder 3B (Local)",
            provider_id="ollama",
            provider_name="Ollama",
            locality="local",
            context_window=32_768,
            capabilities=["streaming", "coding", "offline"],
            availability=status_by_provider["ollama"],
        ),
    ]

    return ModelCatalogResponse(providers=providers, models=models)
