"""Runtime configuration for the RiskEngine FastAPI backend."""

from __future__ import annotations

from typing import Annotated, Any, Literal

from pydantic import AliasChoices, BeforeValidator, Field
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict

LlmProvider = Literal["ollama", "cloud", "mock"]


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
        populate_by_name=True,
    )

    app_version: str = "0.1.0"
    llm_provider: LlmProvider = "ollama"
    llm_timeout_s: float = 10.0
    llm_max_tokens: int = 160
    ollama_base_url: str = "http://localhost:11434"
    ollama_model: str = "qwen2.5:7b-instruct"
    cloud_api_base_url: str = ""
    cloud_api_key: str = Field(
        default="",
        validation_alias=AliasChoices(
            "cloud_api_key",
            "CLOUD_API_KEY",
            "CLOUD_LLM_API_KEY",
        ),
    )
    cloud_model: str = Field(
        default="",
        validation_alias=AliasChoices(
            "cloud_model",
            "CLOUD_MODEL",
            "CLOUD_LLM_MODEL",
        ),
    )
    database_url: str = "sqlite:///./backend/riskengine_dev.db"
    jwt_secret_key: str = "riskengine-dev-only-secret-change-me-32chars"
    jwt_algorithm: str = "HS256"
    jwt_expire_minutes: int = 120
    enable_demo_auth: bool = True
    cors_origins: CommaSeparatedOrigins = ["http://localhost:5173"]

    @property
    def is_postgres(self) -> bool:
        """Return True when DATABASE_URL targets a PostgreSQL server."""
        lowered = self.database_url.strip().lower()
        return lowered.startswith(("postgresql://", "postgresql+", "postgres://"))

    @property
    def sqlalchemy_database_url(self) -> str:
        """Return SQLAlchemy-compatible DB URL using psycopg3 driver for Postgres."""
        raw = self.database_url.strip()
        if raw.startswith("postgres://"):
            return "postgresql+psycopg://" + raw[len("postgres://") :]
        if raw.startswith("postgresql://"):
            return "postgresql+psycopg://" + raw[len("postgresql://") :]
        return raw

    @property
    def postgres_conninfo(self) -> str:
        """Return libpq/psycopg connection URI without SQLAlchemy dialect suffix."""
        raw = self.database_url.strip()
        if raw.startswith("postgres://"):
            return "postgresql://" + raw[len("postgres://") :]
        if raw.startswith("postgresql+psycopg://"):
            return "postgresql://" + raw[len("postgresql+psycopg://") :]
        return raw


def get_settings() -> Settings:
    """Instantiate and return validated application settings."""
    return Settings()
