from functools import lru_cache
from pathlib import Path
from typing import List, Literal

from pydantic import AliasChoices, Field
from pydantic_settings import BaseSettings, SettingsConfigDict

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
    cors_origins: List[str] = Field(
        default_factory=lambda: [
            "http://localhost:5173",
            "http://localhost:3000",
            "http://localhost",
        ]
    )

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
    embedding_provider: Literal["huggingface", "openai"] = "huggingface"
    embedding_model: str = "sentence-transformers/all-MiniLM-L6-v2"
    embedding_dimension: int = 384
    openai_api_key: str = ""

    # Reranker & Retrieval
    reranker_model: str = "cross-encoder/ms-marco-MiniLM-L-6-v2"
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


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """Return cached application settings singleton."""
    return Settings()

