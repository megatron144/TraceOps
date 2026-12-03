import logging
import mimetypes
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Union

from bson import Binary
from motor.motor_asyncio import AsyncIOMotorClient, AsyncIOMotorCollection, AsyncIOMotorDatabase
from pymongo.errors import PyMongoError

from app.core.config import get_settings

logger = logging.getLogger(__name__)


def _build_source_clause(
    source_filter: Optional[Union[str, List[str]]],
) -> Optional[Dict[str, Any]]:
    """Normalize a single source name or list of source names into a MongoDB filter clause."""
    if not source_filter:
        return None
    if isinstance(source_filter, str):
        cleaned = source_filter.strip()
        return {"source": cleaned} if cleaned else None
    cleaned_list = [s.strip() for s in source_filter if isinstance(s, str) and s.strip()]
    if not cleaned_list:
        return None
    if len(cleaned_list) == 1:
        return {"source": cleaned_list[0]}
    return {"source": {"$in": cleaned_list}}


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

    @property
    def raw_documents_collection(self) -> AsyncIOMotorCollection:
        if self._db is None:
            raise RuntimeError("MongoDB not connected. Call connect() first.")
        return self._db["raw_documents"]

    @property
    def users_collection(self) -> AsyncIOMotorCollection:
        if self._db is None:
            raise RuntimeError("MongoDB not connected. Call connect() first.")
        return self._db["users"]

    async def ensure_indexes(self) -> None:
        """Create standard B-tree indexes for deduplication, users, and audit queries."""
        try:
            await self.connect()
            # Drop legacy single-field unique indexes if they exist so users can share filenames/content
            for coll, idx_name in (
                (self.chunks_collection, "content_hash_1"),
                (self.raw_documents_collection, "source_1"),
            ):
                try:
                    info = await coll.index_information()
                    if idx_name in info and info[idx_name].get("unique"):
                        await coll.drop_index(idx_name)
                except PyMongoError:
                    pass

            await self.chunks_collection.create_index([("user_id", 1), ("content_hash", 1)], unique=True)
            await self.chunks_collection.create_index([("user_id", 1), ("source", 1)])
            await self.raw_documents_collection.create_index([("user_id", 1), ("source", 1)], unique=True)
            await self.users_collection.create_index("email", unique=True)
            await self.audit_collection.create_index("created_at")

            # Auto-expire unused documents after document_ttl_days (default 3 days)
            ttl_seconds = max(1, get_settings().document_ttl_days) * 86400
            for coll in (self.chunks_collection, self.raw_documents_collection):
                try:
                    await coll.create_index("last_accessed_at", expireAfterSeconds=ttl_seconds)
                except PyMongoError:
                    try:
                        await coll.drop_index("last_accessed_at_1")
                        await coll.create_index("last_accessed_at", expireAfterSeconds=ttl_seconds)
                    except PyMongoError as ttl_exc:
                        logger.warning("Could not update TTL index on %s: %s", coll.name, ttl_exc)

            now = datetime.now(timezone.utc)
            await self.chunks_collection.update_many(
                {"last_accessed_at": {"$exists": False}},
                {"$set": {"last_accessed_at": now}},
            )
            await self.raw_documents_collection.update_many(
                {"last_accessed_at": {"$exists": False}},
                {"$set": {"last_accessed_at": now}},
            )
            logger.info("MongoDB standard & TTL (%ds) indexes verified", ttl_seconds)
        except PyMongoError as exc:
            logger.warning("Could not verify MongoDB indexes: %s", exc)

    async def create_user(self, email: str, password_hash: str, name: str = "") -> Optional[Dict[str, Any]]:
        """Create a new user account in MongoDB; returns None if email already exists."""
        normalized_email = email.strip().lower()
        doc = {
            "email": normalized_email,
            "password_hash": password_hash,
            "name": name.strip() or normalized_email.split("@")[0],
            "created_at": datetime.now(timezone.utc),
        }
        try:
            res = await self.users_collection.insert_one(doc)
            return {
                "id": str(res.inserted_id),
                "email": doc["email"],
                "name": doc["name"],
            }
        except PyMongoError as exc:
            if getattr(exc, "code", None) == 11000:
                return None
            raise

    async def get_user_by_email(self, email: str) -> Optional[Dict[str, Any]]:
        """Fetch user record (including password_hash) by email."""
        normalized_email = email.strip().lower()
        doc = await self.users_collection.find_one({"email": normalized_email})
        if not doc:
            return None
        return {
            "id": str(doc["_id"]),
            "email": doc["email"],
            "name": doc.get("name", ""),
            "password_hash": doc["password_hash"],
        }

    async def existing_hashes(
        self, hashes: List[str], user_id: Optional[str] = None
    ) -> set[str]:
        """Return subset of content_hash values already stored for this user."""
        if not hashes:
            return set()
        query: Dict[str, Any] = {"content_hash": {"$in": hashes}}
        if user_id is not None:
            query["user_id"] = user_id
        cursor = self.chunks_collection.find(
            query,
            {"content_hash": 1, "_id": 0},
        )
        return {doc["content_hash"] async for doc in cursor}

    async def upsert_chunks(self, documents: List[Dict[str, Any]]) -> int:
        """Insert deduplicated chunks into MongoDB."""
        if not documents:
            return 0
        inserted = 0
        for doc in documents:
            filter_key: Dict[str, Any] = {"content_hash": doc["content_hash"]}
            if "user_id" in doc:
                filter_key["user_id"] = doc["user_id"]
            res = await self.chunks_collection.update_one(
                filter_key,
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
        source_filter: Optional[Union[str, List[str]]] = None,
        rrf_k: int = 60,
        user_id: Optional[str] = None,
    ) -> List[Dict[str, Any]]:
        """
        Execute MongoDB Atlas Vector Search + BM25 Text Search and fuse via
        Reciprocal Rank Fusion (RRF), scoped strictly to user_id.
        """
        if not user_id:
            return []

        settings = get_settings()
        vector_results: List[Dict[str, Any]] = []
        text_results: List[Dict[str, Any]] = []
        source_clause = _build_source_clause(source_filter)
        owner_filter: Dict[str, Any] = {"user_id": user_id}
        if source_clause:
            owner_filter.update(source_clause)

        # 1. Atlas Vector Search
        try:
            vector_stage: Dict[str, Any] = {
                "index": settings.mongodb_vector_index,
                "path": "embedding",
                "queryVector": query_embedding,
                "numCandidates": min(top_k * 10, 150),
                "limit": top_k,
                "filter": owner_filter,
            }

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
            text_pipeline: List[Dict[str, Any]] = [
                {"$search": search_stage},
                {"$match": owner_filter},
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
            text_results = await self.chunks_collection.aggregate(text_pipeline).to_list(
                length=top_k
            )
        except PyMongoError as exc:
            logger.warning("Atlas $search failed (falling back): %s", exc)

        # 3. Local regex fallback if Atlas search indexes are not provisioned
        if not vector_results and not text_results:
            return await self._local_keyword_fallback(
                query_text, top_k, source_filter, user_id=user_id
            )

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

        ranked = sorted(fused.values(), key=lambda x: x["rrf_score"], reverse=True)[:top_k]
        touched_sources = list({d["source"] for d in ranked if d.get("source")})
        if touched_sources:
            await self.touch_documents(touched_sources, user_id)
        return ranked

    async def _local_keyword_fallback(
        self,
        query_text: str,
        top_k: int,
        source_filter: Optional[Union[str, List[str]]],
        user_id: Optional[str] = None,
    ) -> List[Dict[str, Any]]:
        """Lightweight fallback when running without Atlas Search indexes."""
        if not user_id:
            return []
        tokens = [t for t in query_text.split() if len(t) > 2][:6]
        source_clause = _build_source_clause(source_filter)
        base_filter: Dict[str, Any] = {"user_id": user_id}
        if source_clause:
            base_filter.update(source_clause)
        query: Dict[str, Any] = dict(base_filter)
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
            if not source_clause and docs:
                seen_ids = {str(d["_id"]) for d in docs}
                extra = (
                    await self.chunks_collection.find({"user_id": user_id}, {"embedding": 0})
                    .sort("created_at", -1)
                    .limit(fetch_limit)
                    .to_list(length=fetch_limit)
                )
                for d in extra:
                    if str(d["_id"]) not in seen_ids:
                        docs.append(d)
                        seen_ids.add(str(d["_id"]))
            # If keyword regex matched nothing, return recent chunks for this user
            if not docs:
                docs = (
                    await self.chunks_collection.find(base_filter, {"embedding": 0})
                    .sort("created_at", -1)
                    .limit(fetch_limit)
                    .to_list(length=fetch_limit)
                )
            for idx, doc in enumerate(docs):
                doc["_id"] = str(doc["_id"])
                doc["rrf_score"] = 1.0 / (60 + idx + 1)
            touched_sources = list({d["source"] for d in docs if d.get("source")})
            if touched_sources:
                await self.touch_documents(touched_sources, user_id)
            return docs
        except PyMongoError as exc:
            logger.warning("Local keyword fallback failed: %s", exc)
            return []

    async def list_documents(self, user_id: Optional[str] = None) -> List[Dict[str, Any]]:
        """Return distinct ingested document sources owned by user_id."""
        if not user_id:
            return []
        try:
            pipeline = [
                {"$match": {"user_id": user_id}},
                {
                    "$group": {
                        "_id": "$source",
                        "title": {"$first": "$title"},
                        "chunk_count": {"$sum": 1},
                        "updated_at": {"$max": "$created_at"},
                    }
                },
                {"$sort": {"updated_at": -1, "_id": 1}},
            ]
            docs = await self.chunks_collection.aggregate(pipeline).to_list(length=200)
            return [
                {
                    "source": d["_id"],
                    "title": d.get("title") or d["_id"],
                    "chunk_count": d.get("chunk_count", 0),
                    "updated_at": d.get("updated_at"),
                }
                for d in docs
                if d.get("_id")
            ]
        except PyMongoError as exc:
            logger.warning("Failed to list documents: %s", exc)
            return []

    async def save_raw_document(
        self, source: str, content_bytes: bytes, user_id: Optional[str] = None
    ) -> None:
        """Store original file bytes in MongoDB (up to 15 MB) for as-is rendering."""
        if not content_bytes or len(content_bytes) > 15 * 1024 * 1024 or not user_id:
            return
        guessed_type, _ = mimetypes.guess_type(source)
        content_type = guessed_type or "application/octet-stream"
        if source.lower().endswith(".md") or source.lower().endswith(".markdown"):
            content_type = "text/markdown; charset=utf-8"
        try:
            now = datetime.now(timezone.utc)
            await self.raw_documents_collection.update_one(
                {"user_id": user_id, "source": source},
                {
                    "$set": {
                        "user_id": user_id,
                        "source": source,
                        "content_type": content_type,
                        "size_bytes": len(content_bytes),
                        "data": Binary(content_bytes),
                        "updated_at": now,
                        "last_accessed_at": now,
                    }
                },
                upsert=True,
            )
        except PyMongoError as exc:
            logger.warning("Failed to store raw document for %s: %s", source, exc)

    async def touch_documents(self, sources: List[str], user_id: str) -> None:
        """Reset the 3-day inactivity TTL for documents that were just viewed or queried."""
        if not sources or not user_id:
            return
        now = datetime.now(timezone.utc)
        filt = {"user_id": user_id, "source": {"$in": sources}}
        try:
            await self.chunks_collection.update_many(filt, {"$set": {"last_accessed_at": now}})
            await self.raw_documents_collection.update_many(filt, {"$set": {"last_accessed_at": now}})
        except PyMongoError as exc:
            logger.warning("Failed to update last_accessed_at: %s", exc)

    async def delete_document(self, source: str, user_id: str) -> Dict[str, int]:
        """Permanently delete a user's document chunks and raw file from MongoDB."""
        if not source or not user_id:
            return {"chunks_deleted": 0, "raw_deleted": 0}
        filt = {"user_id": user_id, "source": source}
        chunks_res = await self.chunks_collection.delete_many(filt)
        raw_res = await self.raw_documents_collection.delete_many(filt)
        return {
            "chunks_deleted": int(chunks_res.deleted_count),
            "raw_deleted": int(raw_res.deleted_count),
        }

    async def get_raw_document(
        self, source: str, user_id: Optional[str] = None
    ) -> Optional[Dict[str, Any]]:
        """Retrieve original file bytes and content type for a given source owned by user_id."""
        if not user_id:
            return None
        try:
            doc = await self.raw_documents_collection.find_one(
                {"user_id": user_id, "source": source}
            )
            if not doc:
                return None
            await self.touch_documents([source], user_id)
            return {
                "source": doc["source"],
                "content_type": doc.get("content_type", "application/octet-stream"),
                "data": bytes(doc["data"]),
            }
        except PyMongoError as exc:
            logger.warning("Failed to fetch raw document for %s: %s", source, exc)
            return None

    async def get_document_content(
        self, source: str, user_id: Optional[str] = None
    ) -> Optional[Dict[str, Any]]:
        """Return all ordered chunks and stitched full text for a given document source."""
        if not user_id:
            return None
        try:
            cursor = (
                self.chunks_collection.find(
                    {"user_id": user_id, "source": source}, {"embedding": 0}
                )
                .sort("chunk_index", 1)
            )
            docs = await cursor.to_list(length=1000)
            if not docs:
                return None
            await self.touch_documents([source], user_id)
            raw_meta = await self.raw_documents_collection.find_one(
                {"user_id": user_id, "source": source}, {"_id": 0, "content_type": 1}
            )
            chunks = [
                {
                    "chunk_index": int(d.get("chunk_index", idx)),
                    "text": d.get("text", ""),
                    "metadata": d.get("metadata") or {},
                }
                for idx, d in enumerate(docs)
            ]
            full_text = "\n\n".join(c["text"] for c in chunks if c["text"])
            return {
                "source": source,
                "title": docs[0].get("title") or source,
                "chunk_count": len(chunks),
                "has_raw": raw_meta is not None,
                "content_type": raw_meta.get("content_type") if raw_meta else None,
                "chunks": chunks,
                "full_text": full_text,
            }
        except PyMongoError as exc:
            logger.warning("Failed to fetch document content for %s: %s", source, exc)
            return None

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

