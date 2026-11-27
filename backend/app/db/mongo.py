import logging
from typing import Any, Dict, List, Optional

from motor.motor_asyncio import AsyncIOMotorClient, AsyncIOMotorCollection, AsyncIOMotorDatabase
from pymongo.errors import PyMongoError

from app.core.config import get_settings

logger = logging.getLogger(__name__)


class MongoManager:
    """Manages async MongoDB Atlas connection and Hybrid RRF search."""

    def __init__(self) -> None:
        self._client: Optional[AsyncIOMotorClient] = None
        self._db: Optional[AsyncIOMotorDatabase] = None

    async def connect(self) -> None:
        settings = get_settings()
        if self._client is None:
            self._client = AsyncIOMotorClient(
                settings.mongodb_uri,
                serverSelectionTimeoutMS=5000,
                maxPoolSize=50,
            )
            self._db = self._client[settings.mongodb_db_name]
            logger.info("MongoDB client initialized for db=%s", settings.mongodb_db_name)

    async def close(self) -> None:
        if self._client is not None:
            self._client.close()
            self._client = None
            self._db = None
            logger.info("MongoDB connection closed")

    async def ping(self) -> bool:
        try:
            await self.connect()
            assert self._client is not None
            await self._client.admin.command("ping")
            return True
        except Exception as exc:
            logger.warning("MongoDB ping failed: %s", exc)
            return False

    @property
    def chunks_collection(self) -> AsyncIOMotorCollection:
        if self._db is None:
            raise RuntimeError("MongoDB not connected. Call connect() first.")
        return self._db[get_settings().mongodb_collection]

    @property
    def audit_collection(self) -> AsyncIOMotorCollection:
        if self._db is None:
            raise RuntimeError("MongoDB not connected. Call connect() first.")
        return self._db[get_settings().mongodb_audit_collection]

    async def ensure_indexes(self) -> None:
        """Create standard B-tree indexes for deduplication and audit queries."""
        try:
            await self.connect()
            await self.chunks_collection.create_index("content_hash", unique=True)
            await self.chunks_collection.create_index("source")
            await self.audit_collection.create_index("created_at")
            logger.info("MongoDB standard indexes verified")
        except PyMongoError as exc:
            logger.warning("Could not verify MongoDB indexes: %s", exc)

    async def existing_hashes(self, hashes: List[str]) -> set[str]:
        """Return subset of content_hash values already stored in MongoDB."""
        if not hashes:
            return set()
        cursor = self.chunks_collection.find(
            {"content_hash": {"$in": hashes}},
            {"content_hash": 1, "_id": 0},
        )
        return {doc["content_hash"] async for doc in cursor}

    async def upsert_chunks(self, documents: List[Dict[str, Any]]) -> int:
        """Insert deduplicated chunks into MongoDB."""
        if not documents:
            return 0
        inserted = 0
        for doc in documents:
            res = await self.chunks_collection.update_one(
                {"content_hash": doc["content_hash"]},
                {"$setOnInsert": doc},
                upsert=True,
            )
            if res.upserted_id is not None:
                inserted += 1
        return inserted

    async def hybrid_search(
        self,
        query_text: str,
        query_embedding: List[float],
        top_k: int = 15,
        source_filter: Optional[str] = None,
        rrf_k: int = 60,
    ) -> List[Dict[str, Any]]:
        """
        Execute MongoDB Atlas Vector Search + BM25 Text Search and fuse via
        Reciprocal Rank Fusion (RRF). Falls back gracefully if Atlas search indexes
        are unavailable (e.g., local MongoDB).
        """
        settings = get_settings()
        vector_results: List[Dict[str, Any]] = []
        text_results: List[Dict[str, Any]] = []

        # 1. Atlas Vector Search
        try:
            vector_stage: Dict[str, Any] = {
                "index": settings.mongodb_vector_index,
                "path": "embedding",
                "queryVector": query_embedding,
                "numCandidates": min(top_k * 10, 150),
                "limit": top_k,
            }
            if source_filter:
                vector_stage["filter"] = {"source": source_filter}

            vector_pipeline = [
                {"$vectorSearch": vector_stage},
                {
                    "$project": {
                        "_id": 1,
                        "text": 1,
                        "title": 1,
                        "source": 1,
                        "chunk_index": 1,
                        "content_hash": 1,
                        "metadata": 1,
                        "score": {"$meta": "vectorSearchScore"},
                    }
                },
            ]
            vector_results = await self.chunks_collection.aggregate(vector_pipeline).to_list(
                length=top_k
            )
        except PyMongoError as exc:
            logger.warning("Atlas $vectorSearch failed (falling back): %s", exc)

        # 2. Atlas Full-Text Search (BM25)
        try:
            search_stage: Dict[str, Any] = {
                "index": settings.mongodb_text_index,
                "text": {
                    "query": query_text,
                    "path": ["text", "title", "source"],
                },
            }
            text_pipeline: List[Dict[str, Any]] = [{"$search": search_stage}]
            if source_filter:
                text_pipeline.append({"$match": {"source": source_filter}})
            text_pipeline.extend(
                [
                    {"$limit": top_k},
                    {
                        "$project": {
                            "_id": 1,
                            "text": 1,
                            "title": 1,
                            "source": 1,
                            "chunk_index": 1,
                            "content_hash": 1,
                            "metadata": 1,
                            "score": {"$meta": "searchScore"},
                        }
                    },
                ]
            )
            text_results = await self.chunks_collection.aggregate(text_pipeline).to_list(
                length=top_k
            )
        except PyMongoError as exc:
            logger.warning("Atlas $search failed (falling back): %s", exc)

        # 3. Local regex fallback if Atlas search indexes are not provisioned
        if not vector_results and not text_results:
            return await self._local_keyword_fallback(query_text, top_k, source_filter)

        # 4. Reciprocal Rank Fusion (RRF)
        fused: Dict[str, Dict[str, Any]] = {}
        for rank, doc in enumerate(vector_results, start=1):
            doc_id = str(doc["_id"])
            entry = fused.setdefault(doc_id, {**doc, "_id": doc_id, "rrf_score": 0.0})
            entry["rrf_score"] += 1.0 / (rrf_k + rank)

        for rank, doc in enumerate(text_results, start=1):
            doc_id = str(doc["_id"])
            entry = fused.setdefault(doc_id, {**doc, "_id": doc_id, "rrf_score": 0.0})
            entry["rrf_score"] += 1.0 / (rrf_k + rank)

        ranked = sorted(fused.values(), key=lambda x: x["rrf_score"], reverse=True)
        return ranked[:top_k]

    async def _local_keyword_fallback(
        self,
        query_text: str,
        top_k: int,
        source_filter: Optional[str],
    ) -> List[Dict[str, Any]]:
        """Lightweight fallback when running without Atlas Search indexes."""
        tokens = [t for t in query_text.split() if len(t) > 2][:6]
        query: Dict[str, Any] = {}
        if source_filter:
            query["source"] = source_filter
        if tokens:
            or_clauses: List[Dict[str, Any]] = []
            for tok in tokens:
                or_clauses.append({"text": {"$regex": tok, "$options": "i"}})
                or_clauses.append({"source": {"$regex": tok, "$options": "i"}})
                or_clauses.append({"title": {"$regex": tok, "$options": "i"}})
            query["$or"] = or_clauses
        try:
            fetch_limit = max(top_k * 2, 30)
            docs = (
                await self.chunks_collection.find(query, {"embedding": 0})
                .limit(fetch_limit)
                .to_list(length=fetch_limit)
            )
            # Ensure we also include chunks from other sources if regex was skewed to one file
            if not source_filter and docs:
                seen_ids = {str(d["_id"]) for d in docs}
                extra = (
                    await self.chunks_collection.find({}, {"embedding": 0})
                    .sort("created_at", -1)
                    .limit(fetch_limit)
                    .to_list(length=fetch_limit)
                )
                for d in extra:
                    if str(d["_id"]) not in seen_ids:
                        docs.append(d)
                        seen_ids.add(str(d["_id"]))
            # If keyword regex matched nothing, return recent chunks
            if not docs:
                base_filter = {"source": source_filter} if source_filter else {}
                docs = (
                    await self.chunks_collection.find(base_filter, {"embedding": 0})
                    .sort("created_at", -1)
                    .limit(fetch_limit)
                    .to_list(length=fetch_limit)
                )
            for idx, doc in enumerate(docs):
                doc["_id"] = str(doc["_id"])
                doc["rrf_score"] = 1.0 / (60 + idx + 1)
            return docs
        except PyMongoError as exc:
            logger.warning("Local keyword fallback failed: %s", exc)
            return []

    async def log_audit(self, record: Dict[str, Any]) -> None:
        try:
            await self.audit_collection.insert_one(record)
        except PyMongoError as exc:
            logger.warning("Failed to write audit record: %s", exc)

    async def get_recent_audits(self, limit: int = 50) -> List[Dict[str, Any]]:
        try:
            cursor = self.audit_collection.find().sort("created_at", -1).limit(limit)
            docs = await cursor.to_list(length=limit)
            for d in docs:
                d["id"] = str(d.pop("_id"))
            return docs
        except PyMongoError as exc:
            logger.warning("Failed to fetch audit logs: %s", exc)
            return []


mongo_manager = MongoManager()

