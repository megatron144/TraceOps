import json
from functools import lru_cache
from pathlib import Path
from typing import Annotated, List, Literal

from pydantic import AliasChoices, Field, field_validator, model_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict

_ROOT_ENV = Path(__file__).resolve().parents[3] / ".env"


class Settings(BaseSettings):
    """Application settings loaded from environment variables or .env file."""

    model_config = SettingsConfigDict(
        env_file=(str(_ROOT_ENV), ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    # App
    app_name: str = "TraceOps"
    app_env: Literal["development", "staging", "production"] = "development"
    log_level: str = "INFO"
    cors_origins: Annotated[List[str], NoDecode] = Field(
        default_factory=lambda: [
            "http://localhost:5173",
            "http://localhost:3000",
            "http://localhost",
        ]
    )

    @field_validator("cors_origins", mode="before")
    @classmethod
    def _parse_cors_origins(cls, value: object) -> List[str]:
        """Accept JSON arrays, comma-separated strings, or single origin URLs."""
        if isinstance(value, str):
            raw = value.strip()
            if not raw:
                return ["http://localhost:5173", "http://localhost:3000", "http://localhost"]
            if raw.startswith("["):
                parsed = json.loads(raw)
                return [str(item).strip().rstrip("/") for item in parsed if str(item).strip()]
            return [item.strip().rstrip("/") for item in raw.split(",") if item.strip()]
        if isinstance(value, (list, tuple)):
            return [str(item).strip().rstrip("/") for item in value if str(item).strip()]
        raise ValueError("cors_origins must be a list or string")

    # LLM & Search
    groq_api_key: str = Field(
        default="",
        validation_alias=AliasChoices("GROQ_API_KEY", "GROQ_KEY"),
    )
    groq_model: str = "openai/gpt-oss-20b"
    groq_strong_model: str = "openai/gpt-oss-20b"
    tavily_api_key: str = Field(
        default="",
        validation_alias=AliasChoices("TAVILY_API_KEY", "TAVILY_KEY"),
    )

    # Embeddings
    embedding_provider: Literal["huggingface", "openai", "gemini"] = "huggingface"
    embedding_model: str = "sentence-transformers/all-MiniLM-L6-v2"
    embedding_dimension: int = 384
    openai_api_key: str = ""
    gemini_api_key: str = Field(
        default="",
        validation_alias=AliasChoices("GEMINI_API_KEY", "GOOGLE_API_KEY"),
    )
    enable_local_embeddings: bool = Field(
        default=True,
        validation_alias=AliasChoices("ENABLE_LOCAL_EMBEDDINGS", "ENABLE_LOCAL_MODELS"),
    )

    # Reranker & Retrieval
    reranker_model: str = "cross-encoder/ms-marco-MiniLM-L-6-v2"
    enable_local_reranker: bool = Field(
        default=True,
        validation_alias=AliasChoices("ENABLE_LOCAL_RERANKER", "ENABLE_LOCAL_MODELS"),
    )
    retrieval_top_k: int = 15
    rerank_top_k: int = 4

    # MongoDB Atlas
    mongodb_uri: str = "mongodb://localhost:27017"
    mongodb_db_name: str = "opsgraph"
    mongodb_collection: str = "knowledge_chunks"
    mongodb_audit_collection: str = "audit_logs"
    mongodb_vector_index: str = "vector_index"
    mongodb_text_index: str = "text_index"

    # Redis & Cache
    redis_url: str = "redis://localhost:6379/0"
    cache_ttl_seconds: int = 3600

    # Pipeline controls
    max_retries: int = 2
    chunk_size: int = 800
    chunk_overlap: int = 120
    rate_limit_chat_per_minute: int = 20
    rate_limit_ingest_per_minute: int = 10
    document_ttl_days: int = 3

    # Authentication (JWT)
    jwt_secret_key: str = "traceops-dev-secret-change-in-production"
    jwt_algorithm: str = "HS256"
    jwt_expire_minutes: int = 60 * 24 * 7

    @model_validator(mode="after")
    def _apply_openai_embedding_defaults(self) -> "Settings":
        """Use cloud embedding defaults when provider is openai/gemini and model wasn't overridden."""
        if self.embedding_provider == "openai":
            if self.embedding_model == "sentence-transformers/all-MiniLM-L6-v2":
                self.embedding_model = "text-embedding-3-small"
            if self.embedding_dimension == 384 and self.embedding_model == "text-embedding-3-small":
                self.embedding_dimension = 1536
        elif self.embedding_provider == "gemini":
            if self.embedding_model == "sentence-transformers/all-MiniLM-L6-v2":
                self.embedding_model = "models/gemini-embedding-001"
            if self.embedding_dimension == 384 and self.embedding_model == "models/gemini-embedding-001":
                self.embedding_dimension = 3072
        return self


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """Return cached application settings singleton."""
    return Settings()

