"""Runtime configuration for the RiskEngine FastAPI backend."""

from __future__ import annotations

from typing import Annotated, Any, Literal

from pydantic import AliasChoices, BeforeValidator, Field
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict

LlmProvider = Literal["ollama", "gemini", "cloud", "mock"]

DEFAULT_GEMINI_MODELS: tuple[str, ...] = (
    "gemini-3.5-flash-lite",
    "gemini-3.8-flash",
    "gemini-4-hydrogen",
    "gemma-4-31b-it",
)


def _split_comma_list(value: Any) -> Any:
    """Split a comma-separated environment string into stripped items."""
    if isinstance(value, str):
        return [item.strip() for item in value.split(",") if item.strip()]
    return value


def _dedupe_csv(raw_value: str) -> list[str]:
    """Split a comma-separated string into unique non-empty values preserving order."""
    items: list[str] = []
    seen: set[str] = set()
    for part in raw_value.split(","):
        cleaned = part.strip()
        if cleaned and cleaned not in seen:
            seen.add(cleaned)
            items.append(cleaned)
    return items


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

    warehouse_twin_enabled: bool = False
    warehouse_twin_tenants: CommaSeparatedOrigins = []
    warehouse_drill_file: str = ""
    app_version: str = "0.1.0"
    llm_provider: LlmProvider = "ollama"
    llm_timeout_s: float = 60.0
    llm_max_tokens: int = 384
    ollama_base_url: str = "http://localhost:11434"
    ollama_model: str = "qwen2.5:7b-instruct"

    # Gemini OpenAI-compatible multi-key / model-waterfall settings
    gemini_base_url: str = "https://generativelanguage.googleapis.com/v1beta/openai/"
    gemini_api_keys: str = Field(
        default="",
        validation_alias=AliasChoices("gemini_api_keys", "GEMINI_API_KEYS"),
    )
    gemini_api_key: str = Field(
        default="",
        validation_alias=AliasChoices("gemini_api_key", "GEMINI_API_KEY"),
    )
    gemini_models: str = Field(
        default=",".join(DEFAULT_GEMINI_MODELS),
        validation_alias=AliasChoices("gemini_models", "GEMINI_MODELS"),
    )
    gemini_max_tokens: int = 1024
    gemini_timeout_s: float = 15.0
    gemini_total_budget_s: float = 12.0
    gemini_cooldown_s: float = 65.0

    # Generic OpenAI-compatible cloud provider settings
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
    cors_origins: CommaSeparatedOrigins = [
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    ]

    def resolve_gemini_api_keys(self) -> list[str]:
        """Return unique non-empty Gemini keys (pool first, then single-key fallback)."""
        keys = _dedupe_csv(self.gemini_api_keys)
        if keys:
            return keys
        single = self.gemini_api_key.strip() or self.cloud_api_key.strip()
        return [single] if single else []

    def resolve_gemini_models(self) -> list[str]:
        """Return ordered Gemini model waterfall list."""
        models = _dedupe_csv(self.gemini_models)
        return models if models else list(DEFAULT_GEMINI_MODELS)

    @property
    def llm_mode_label(self) -> str:
        """Return safe human-readable mode badge for /api/health diagnostics."""
        mapping = {
            "ollama": "LOCAL_OLLAMA",
            "gemini": "GEMINI_API_POOL",
            "cloud": "CLOUD_API",
            "mock": "MOCK",
        }
        return mapping.get(self.llm_provider, "MOCK")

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
