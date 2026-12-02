import asyncio
import json
import logging
import time
import uuid
from collections import defaultdict, deque
from datetime import datetime, timezone
from pathlib import Path
from typing import AsyncIterator, Deque, Dict, List

from arq import create_pool
from arq.connections import RedisSettings
from fastapi import APIRouter, Depends, File, HTTPException, Query, Request, Response, UploadFile
from sse_starlette.sse import EventSourceResponse

from app.core.config import get_settings
from app.db.mongo import mongo_manager
from app.db.redis_client import redis_manager
from app.ingestion.worker import process_ingestion_job
from app.models.schemas import (
    AuditRecord,
    ChatRequest,
    ChatResponse,
    DocumentContentResponse,
    DocumentSummary,
    HealthResponse,
    IngestResponse,
    JobStatusResponse,
)
from app.rag.graph import run_rag_pipeline, stream_rag_pipeline

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api", tags=["opsgraph"])

ALLOWED_EXTENSIONS = {".md", ".markdown", ".pdf", ".txt", ".py", ".js", ".jsx", ".ts", ".tsx"}

_RATE_LIMIT_BUCKETS: Dict[str, Deque[float]] = defaultdict(deque)


def _rate_limit(scope: str, limit_attr: str):
    """Lightweight sliding-window per-IP rate limiter for public demo safety."""

    async def _limiter(req: Request) -> None:
        limit = getattr(get_settings(), limit_attr, 20)
        if limit <= 0:
            return
        forwarded = req.headers.get("x-forwarded-for", "")
        client_ip = forwarded.split(",")[0].strip() if forwarded else (req.client.host if req.client else "unknown")
        key = f"{scope}:{client_ip}"
        now = time.monotonic()
        bucket = _RATE_LIMIT_BUCKETS[key]
        while bucket and now - bucket[0] > 60.0:
            bucket.popleft()
        if len(bucket) >= limit:
            raise HTTPException(
                status_code=429,
                detail=f"Rate limit exceeded ({limit} requests/min). Please retry shortly.",
            )
        bucket.append(now)

    return Depends(_limiter)


@router.get("/health", response_model=HealthResponse)
async def health_check() -> HealthResponse:
    settings = get_settings()
    mongo_ok, redis_ok = await asyncio.gather(mongo_manager.ping(), redis_manager.ping())
    status = "healthy" if (mongo_ok and redis_ok) else "degraded"
    return HealthResponse(
        status=status,
        mongodb="connected" if mongo_ok else "disconnected",
        redis="connected" if redis_ok else "disconnected",
        groq_configured=bool(settings.groq_api_key),
        tavily_configured=bool(settings.tavily_api_key),
        embedding_provider=settings.embedding_provider,
    )


@router.post("/ingest", response_model=IngestResponse, dependencies=[_rate_limit("ingest", "rate_limit_ingest_per_minute")])
async def ingest_document(file: UploadFile = File(...)) -> IngestResponse:
    filename = file.filename or "untitled.txt"
    ext = Path(filename).suffix.lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported file type '{ext}'. Allowed: {sorted(ALLOWED_EXTENSIONS)}",
        )

    content_bytes = await file.read()
    if not content_bytes:
        raise HTTPException(status_code=400, detail="Uploaded file is empty.")

    job_id = str(uuid.uuid4())
    await redis_manager.set_job_status(
        job_id,
        {
            "job_id": job_id,
            "filename": filename,
            "status": "queued",
            "chunks_total": 0,
            "chunks_inserted": 0,
            "chunks_skipped_dedup": 0,
        },
    )

    settings = get_settings()
    try:
        pool = await create_pool(RedisSettings.from_dsn(settings.redis_url))
        await pool.enqueue_job("process_ingestion_job", job_id, filename, content_bytes)
        await pool.aclose()
        mode_msg = "Document queued in Redis/arq for parsing, SHA-256 deduplication, and embedding."
    except Exception as exc:
        logger.warning(
            "Redis/arq unavailable (%s); running ingestion job=%s inline in background.",
            exc,
            job_id,
        )
        asyncio.create_task(process_ingestion_job({}, job_id, filename, content_bytes))
        mode_msg = "Redis unavailable — running ingestion inline in background."

    return IngestResponse(
        job_id=job_id,
        filename=filename,
        status="queued",
        message=mode_msg,
    )


@router.get("/jobs/{job_id}", response_model=JobStatusResponse)
async def get_job_status(job_id: str) -> JobStatusResponse:
    status_data = await redis_manager.get_job_status(job_id)
    if not status_data:
        raise HTTPException(status_code=404, detail=f"Job '{job_id}' not found.")
    return JobStatusResponse(**status_data)


@router.post("/chat", response_model=ChatResponse, dependencies=[_rate_limit("chat", "rate_limit_chat_per_minute")])
async def chat_sync(request: ChatRequest) -> ChatResponse:
    start = time.perf_counter()

    if not request.bypass_cache:
        cached = await redis_manager.get_cached_response(request.query, request.source_filter)
        if cached:
            cached["cached"] = True
            cached["latency_ms"] = round((time.perf_counter() - start) * 1000, 2)
            return ChatResponse(**cached)

    history = [turn.model_dump() for turn in request.history]
    final_state = await run_rag_pipeline(
        request.query, source_filter=request.source_filter, history=history
    )
    elapsed = round((time.perf_counter() - start) * 1000, 2)

    payload = {
        "answer": final_state.get("answer", ""),
        "source_mode": final_state.get("source_mode", "ABSTAIN"),
        "citations": final_state.get("citations", []),
        "trace": final_state.get("trace", []),
        "rewritten_queries": final_state.get("rewritten_queries", []),
        "cached": False,
        "latency_ms": elapsed,
    }

    if payload["source_mode"] != "ABSTAIN":
        await redis_manager.set_cached_response(request.query, payload, request.source_filter)

    await mongo_manager.log_audit(
        {
            "query": request.query,
            "source_mode": payload["source_mode"],
            "rewritten_queries": payload["rewritten_queries"],
            "citation_count": len(payload["citations"]),
            "latency_ms": elapsed,
            "cached": False,
            "created_at": datetime.now(timezone.utc),
        }
    )
    return ChatResponse(**payload)


@router.post("/chat/stream", dependencies=[_rate_limit("chat", "rate_limit_chat_per_minute")])
async def chat_stream(request: ChatRequest) -> EventSourceResponse:
    """Stream LangGraph node traces and answer tokens over Server-Sent Events (SSE)."""

    async def event_generator() -> AsyncIterator[dict]:
        start = time.perf_counter()
        try:
            if not request.bypass_cache:
                cached = await redis_manager.get_cached_response(
                    request.query, request.source_filter
                )
                if cached:
                    for step in cached.get("trace", []):
                        yield {"event": "trace", "data": json.dumps(step)}
                    for token in _chunk_tokens(cached.get("answer", "")):
                        yield {"event": "token", "data": json.dumps({"token": token})}
                        await asyncio.sleep(0.005)
                    elapsed = round((time.perf_counter() - start) * 1000, 2)
                    done_payload = {**cached, "cached": True, "latency_ms": elapsed}
                    yield {"event": "done", "data": json.dumps(done_payload)}
                    return

            final_data: dict = {}
            history = [turn.model_dump() for turn in request.history]
            async for item in stream_rag_pipeline(
                request.query, source_filter=request.source_filter, history=history
            ):
                if item["event"] == "trace":
                    yield {"event": "trace", "data": json.dumps(item["data"])}
                elif item["event"] == "final":
                    final_data = item["data"]

            answer = final_data.get("answer", "")
            for token in _chunk_tokens(answer):
                yield {"event": "token", "data": json.dumps({"token": token})}
                await asyncio.sleep(0.008)

            elapsed = round((time.perf_counter() - start) * 1000, 2)
            done_payload = {
                "answer": answer,
                "source_mode": final_data.get("source_mode", "ABSTAIN"),
                "citations": final_data.get("citations", []),
                "trace": final_data.get("trace", []),
                "rewritten_queries": final_data.get("rewritten_queries", []),
                "cached": False,
                "latency_ms": elapsed,
            }

            if done_payload["source_mode"] != "ABSTAIN":
                await redis_manager.set_cached_response(
                    request.query, done_payload, request.source_filter
                )

            await mongo_manager.log_audit(
                {
                    "query": request.query,
                    "source_mode": done_payload["source_mode"],
                    "rewritten_queries": done_payload["rewritten_queries"],
                    "citation_count": len(done_payload["citations"]),
                    "latency_ms": elapsed,
                    "cached": False,
                    "created_at": datetime.now(timezone.utc),
                }
            )
            yield {"event": "done", "data": json.dumps(done_payload)}

        except Exception as exc:
            logger.exception("SSE stream error")
            yield {"event": "error", "data": json.dumps({"message": str(exc)})}

    return EventSourceResponse(event_generator())


@router.get("/documents", response_model=List[DocumentSummary])
async def list_documents() -> List[DocumentSummary]:
    """List distinct ingested document sources currently stored in the knowledge base."""
    docs = await mongo_manager.list_documents()
    return [DocumentSummary(**doc) for doc in docs]


@router.get("/documents/{source:path}/raw")
async def get_raw_document(source: str) -> Response:
    """Serve the original uploaded document bytes inline for as-is browser rendering."""
    doc = await mongo_manager.get_raw_document(source)
    if not doc:
        raise HTTPException(status_code=404, detail=f"Original file for '{source}' not found.")
    safe_name = Path(source).name.replace('"', "")
    return Response(
        content=doc["data"],
        media_type=doc["content_type"],
        headers={"Content-Disposition": f'inline; filename="{safe_name}"'},
    )


@router.get("/documents/{source:path}/content", response_model=DocumentContentResponse)
async def get_document_content(source: str) -> DocumentContentResponse:
    """Return full ordered text and chunks for a given ingested document source."""
    doc = await mongo_manager.get_document_content(source)
    if not doc:
        raise HTTPException(status_code=404, detail=f"Document '{source}' not found.")
    return DocumentContentResponse(**doc)


@router.get("/audit", response_model=List[AuditRecord])
async def list_audit_logs(limit: int = Query(default=25, ge=1, le=200)) -> List[AuditRecord]:
    records = await mongo_manager.get_recent_audits(limit=limit)
    return [AuditRecord(**rec) for rec in records]


def _chunk_tokens(text: str, words_per_chunk: int = 3) -> List[str]:
    if not text:
        return []
    words = text.split(" ")
    chunks: List[str] = []
    for i in range(0, len(words), words_per_chunk):
        piece = " ".join(words[i : i + words_per_chunk])
        if i + words_per_chunk < len(words):
            piece += " "
        chunks.append(piece)
    return chunks

