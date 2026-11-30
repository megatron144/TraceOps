from functools import lru_cache
from typing import List

from app.core.config import get_settings


@lru_cache(maxsize=1)
def get_embedding_model():
    """Return configured LangChain embedding model (OpenAI, Gemini, or local HuggingFace)."""
    settings = get_settings()
    if settings.embedding_provider == "openai" and settings.openai_api_key:
        from langchain_openai import OpenAIEmbeddings

        return OpenAIEmbeddings(
            model=settings.embedding_model,
            api_key=settings.openai_api_key,
        )

    if settings.embedding_provider == "gemini" and settings.gemini_api_key:
        from langchain_google_genai import GoogleGenerativeAIEmbeddings

        return GoogleGenerativeAIEmbeddings(
            model=settings.embedding_model,
            google_api_key=settings.gemini_api_key,
        )

    if not getattr(settings, "enable_local_embeddings", True):
        raise RuntimeError(
            "Local HuggingFace embeddings are disabled (ENABLE_LOCAL_MODELS=false / ENABLE_LOCAL_EMBEDDINGS=false). "
            "Set EMBEDDING_PROVIDER=gemini with GEMINI_API_KEY (or EMBEDDING_PROVIDER=openai with OPENAI_API_KEY), "
            "or enable local models."
        )

    from langchain_huggingface import HuggingFaceEmbeddings

    return HuggingFaceEmbeddings(
        model_name=settings.embedding_model,
        model_kwargs={"device": "cpu"},
        encode_kwargs={"normalize_embeddings": True},
    )


def embed_query(text: str) -> List[float]:
    model = get_embedding_model()
    return model.embed_query(text)


def embed_documents(texts: List[str]) -> List[List[float]]:
    if not texts:
        return []
    model = get_embedding_model()
    return model.embed_documents(texts)

