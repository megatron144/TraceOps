import asyncio
import logging
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from arq.connections import RedisSettings

from app.core.config import get_settings
from app.core.logging import setup_logging
from app.db.mongo import mongo_manager
from app.db.redis_client import redis_manager
from app.ingestion.chunker import chunk_sections
from app.ingestion.embeddings import embed_documents
from app.ingestion.parsers import parse_document

logger = logging.getLogger(__name__)


async def process_ingestion_job(
    ctx: Dict[str, Any],
    job_id: str,
    filename: str,
    content_bytes: bytes,
    user_id: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Background arq task:
    1. Parse file (MD / AST / PDF / TXT)
    2. Structure-aware chunking + SHA-256 hashing
    3. Deduplicate against MongoDB existing hashes
    4. Embed new chunks & upsert into MongoDB
    """
    await redis_manager.set_job_status(
        job_id,
        {
            "job_id": job_id,
            "filename": filename,
            "status": "processing",
            "chunks_total": 0,
            "chunks_inserted": 0,
            "chunks_skipped_dedup": 0,
        },
    )

    try:
        await mongo_manager.connect()
        await mongo_manager.save_raw_document(filename, content_bytes, user_id=user_id)
        sections = parse_document(filename, content_bytes)
        chunks = chunk_sections(sections, source=filename)
        total = len(chunks)

        if total == 0:
            result = {
                "job_id": job_id,
                "filename": filename,
                "status": "completed",
                "chunks_total": 0,
                "chunks_inserted": 0,
                "chunks_skipped_dedup": 0,
            }
            await redis_manager.set_job_status(job_id, result)
            return result

        existing = await mongo_manager.existing_hashes(
            [c.content_hash for c in chunks], user_id=user_id
        )
        new_chunks = [c for c in chunks if c.content_hash not in existing]
        skipped = total - len(new_chunks)

        inserted = 0
        if new_chunks:
            vectors = await asyncio.to_thread(embed_documents, [c.text for c in new_chunks])
            now = datetime.now(timezone.utc)
            docs: List[Dict[str, Any]] = []
            for chunk, vector in zip(new_chunks, vectors):
                docs.append(
                    {
                        "user_id": user_id,
                        "text": chunk.text,
                        "title": chunk.title,
                        "source": chunk.source,
                        "chunk_index": chunk.chunk_index,
                        "content_hash": chunk.content_hash,
                        "metadata": chunk.metadata,
                        "embedding": vector,
                        "created_at": now,
                        "last_accessed_at": now,
                    }
                )
            inserted = await mongo_manager.upsert_chunks(docs)

        result = {
            "job_id": job_id,
            "filename": filename,
            "status": "completed",
            "chunks_total": total,
            "chunks_inserted": inserted,
            "chunks_skipped_dedup": skipped,
        }
        await redis_manager.set_job_status(job_id, result)
        logger.info(
            "Ingestion job=%s file=%s total=%d inserted=%d skipped=%d",
            job_id,
            filename,
            total,
            inserted,
            skipped,
        )
        return result

    except Exception as exc:
        logger.exception("Ingestion failed for job=%s file=%s", job_id, filename)
        await redis_manager.set_job_status(
            job_id,
            {
                "job_id": job_id,
                "filename": filename,
                "status": "failed",
                "chunks_total": 0,
                "chunks_inserted": 0,
                "chunks_skipped_dedup": 0,
                "error": str(exc),
            },
        )
        raise


async def startup(ctx: Dict[str, Any]) -> None:
    setup_logging()
    await mongo_manager.connect()
    await mongo_manager.ensure_indexes()
    await redis_manager.connect()
    logger.info("OpsGraph arq worker started")


async def shutdown(ctx: Dict[str, Any]) -> None:
    await mongo_manager.close()
    await redis_manager.close()
    logger.info("OpsGraph arq worker stopped")


class WorkerSettings:
    functions = [process_ingestion_job]
    on_startup = startup
    on_shutdown = shutdown
    redis_settings = RedisSettings.from_dsn(get_settings().redis_url)
    max_jobs = 10
    job_timeout = 300

