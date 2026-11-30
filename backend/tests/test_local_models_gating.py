import pytest

from app.core.config import Settings, get_settings
from app.ingestion.embeddings import get_embedding_model
from app.rag.reranker import _load_cross_encoder, rerank_documents


@pytest.fixture(autouse=True)
def _clear_caches():
    get_settings.cache_clear()
    get_embedding_model.cache_clear()
    _load_cross_encoder.cache_clear()
    yield
    get_settings.cache_clear()
    get_embedding_model.cache_clear()
    _load_cross_encoder.cache_clear()


def test_settings_default_enable_local_models(monkeypatch):
    monkeypatch.delenv("ENABLE_LOCAL_MODELS", raising=False)
    monkeypatch.delenv("ENABLE_LOCAL_EMBEDDINGS", raising=False)
    monkeypatch.delenv("ENABLE_LOCAL_RERANKER", raising=False)
    s = Settings(_env_file=None)
    assert s.enable_local_embeddings is True
    assert s.enable_local_reranker is True


def test_settings_enable_local_models_alias(monkeypatch):
    monkeypatch.setenv("ENABLE_LOCAL_MODELS", "false")
    s = Settings(_env_file=None)
    assert s.enable_local_embeddings is False
    assert s.enable_local_reranker is False


def test_embeddings_raises_when_local_disabled_without_openai(monkeypatch):
    monkeypatch.setenv("ENABLE_LOCAL_EMBEDDINGS", "false")
    monkeypatch.setenv("EMBEDDING_PROVIDER", "huggingface")
    monkeypatch.setenv("OPENAI_API_KEY", "")
    with pytest.raises(RuntimeError, match="Local HuggingFace embeddings are disabled"):
        get_embedding_model()


def test_reranker_skips_cross_encoder_when_disabled(monkeypatch):
    monkeypatch.setenv("ENABLE_LOCAL_RERANKER", "false")
    assert _load_cross_encoder() is None
    docs = [{"text": "a"}, {"text": "b"}, {"text": "c"}]
    assert rerank_documents("query", docs, top_k=2) == docs[:2]


def test_openai_provider_defaults_model_and_dimension(monkeypatch):
    monkeypatch.setenv("EMBEDDING_PROVIDER", "openai")
    monkeypatch.delenv("EMBEDDING_MODEL", raising=False)
    monkeypatch.delenv("EMBEDDING_DIMENSION", raising=False)
    s = Settings(_env_file=None)
    assert s.embedding_model == "text-embedding-3-small"
    assert s.embedding_dimension == 1536


def test_gemini_provider_defaults_model_and_dimension(monkeypatch):
    monkeypatch.setenv("EMBEDDING_PROVIDER", "gemini")
    monkeypatch.setenv("GEMINI_API_KEY", "test-gemini-key")
    monkeypatch.delenv("EMBEDDING_MODEL", raising=False)
    monkeypatch.delenv("EMBEDDING_DIMENSION", raising=False)
    s = Settings(_env_file=None)
    assert s.embedding_model == "models/gemini-embedding-001"
    assert s.embedding_dimension == 3072
    assert s.gemini_api_key == "test-gemini-key"


def test_cors_origins_accepts_plain_comma_and_json(monkeypatch):
    monkeypatch.setenv("CORS_ORIGINS", "https://traceops.vercel.app/")
    assert Settings(_env_file=None).cors_origins == ["https://traceops.vercel.app"]

    monkeypatch.setenv("CORS_ORIGINS", "https://a.vercel.app, http://localhost:5173")
    assert Settings(_env_file=None).cors_origins == ["https://a.vercel.app", "http://localhost:5173"]

    monkeypatch.setenv("CORS_ORIGINS", '["https://b.vercel.app"]')
    assert Settings(_env_file=None).cors_origins == ["https://b.vercel.app"]



