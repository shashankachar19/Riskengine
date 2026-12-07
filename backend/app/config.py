"""Runtime configuration for the RiskEngine FastAPI backend."""

from __future__ import annotations

from typing import Annotated, Any, Literal

from pydantic import BeforeValidator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict

LlmProvider = Literal["ollama", "cloud"]


def _split_comma_list(value: Any) -> Any:
    """Split a comma-separated environment string into stripped items."""
    if isinstance(value, str):
        return [item.strip() for item in value.split(",") if item.strip()]
    return value


CommaSeparatedOrigins = Annotated[
    list[str],
    NoDecode,
    BeforeValidator(_split_comma_list),
]


class Settings(BaseSettings):
    """Application settings loaded from environment variables and optional .env."""

    model_config = SettingsConfigDict(
        env_file=("backend/.env", ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_version: str = "0.1.0"
    llm_provider: LlmProvider = "ollama"
    ollama_base_url: str = "http://localhost:11434"
    ollama_model: str = "qwen2.5:7b-instruct"
    cloud_llm_api_key: str = ""
    cloud_llm_model: str = ""
    cors_origins: CommaSeparatedOrigins = ["http://localhost:5173"]


def get_settings() -> Settings:
    """Instantiate and return validated application settings."""
    return Settings()
