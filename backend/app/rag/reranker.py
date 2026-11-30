import logging
from functools import lru_cache
from typing import Any, Dict, List

from app.core.config import get_settings

logger = logging.getLogger(__name__)


@lru_cache(maxsize=1)
def _load_cross_encoder():
    settings = get_settings()
    if not getattr(settings, "enable_local_reranker", getattr(settings, "enable_local_embeddings", True)):
        return None
    from sentence_transformers import CrossEncoder

    logger.info("Loading CrossEncoder model: %s", settings.reranker_model)
    return CrossEncoder(settings.reranker_model, device="cpu")


def rerank_documents(
    query: str,
    documents: List[Dict[str, Any]],
    top_k: int | None = None,
) -> List[Dict[str, Any]]:
    """
    Rerank candidate chunks (e.g. top-15 from RRF) down to top-4 using
    cross-encoder/ms-marco-MiniLM-L-6-v2.
    """
    if not documents:
        return []

    settings = get_settings()
    k = top_k or settings.rerank_top_k

    try:
        model = _load_cross_encoder()
        if model is None:
            return documents[:k]
        pairs = [(query, doc.get("text", "")) for doc in documents]
        scores = model.predict(pairs)
        enriched = []
        for doc, score in zip(documents, scores):
            copy = dict(doc)
            copy["rerank_score"] = float(score)
            enriched.append(copy)
        enriched.sort(key=lambda d: d["rerank_score"], reverse=True)
        return enriched[:k]
    except Exception as exc:
        logger.warning("CrossEncoder rerank failed, falling back to RRF order: %s", exc)
        return documents[:k]

