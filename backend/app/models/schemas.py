from datetime import datetime
from typing import Any, Dict, List, Literal, Optional, Union

from pydantic import BaseModel, Field


class ChatMessageTurn(BaseModel):
    role: Literal["user", "assistant"]
    content: str


class ChatRequest(BaseModel):
    query: str = Field(..., min_length=1, max_length=4000, description="User engineering question")
    history: List[ChatMessageTurn] = Field(
        default_factory=list, description="Recent conversation turns for follow-up context"
    )
    session_id: Optional[str] = Field(default=None, description="Optional conversation session ID")
    source_filter: Optional[Union[str, List[str]]] = Field(
        default=None, description="Optional document source name or list of source names to evaluate"
    )
    bypass_cache: bool = Field(default=False, description="Skip Redis query cache")


class Citation(BaseModel):
    id: str
    title: str
    source: str
    origin: Literal["kb", "web"]
    url: Optional[str] = None
    score: Optional[float] = None
    snippet: str


class TraceStep(BaseModel):
    node: str
    status: Literal["started", "completed", "skipped", "error"]
    latency_ms: float = 0.0
    details: Dict[str, Any] = Field(default_factory=dict)


class ChatResponse(BaseModel):
    answer: str
    source_mode: Literal["KB", "WEB", "HYBRID", "DIRECT", "ABSTAIN"]
    citations: List[Citation] = Field(default_factory=list)
    trace: List[TraceStep] = Field(default_factory=list)
    rewritten_queries: List[str] = Field(default_factory=list)
    cached: bool = False
    latency_ms: float = 0.0


class IngestResponse(BaseModel):
    job_id: str
    filename: str
    status: Literal["queued", "processing", "completed", "failed"]
    message: str


class JobStatusResponse(BaseModel):
    job_id: str
    filename: str
    status: Literal["queued", "processing", "completed", "failed"]
    chunks_total: int = 0
    chunks_inserted: int = 0
    chunks_skipped_dedup: int = 0
    error: Optional[str] = None
    updated_at: Optional[datetime] = None


class HealthResponse(BaseModel):
    status: Literal["healthy", "degraded"]
    mongodb: Literal["connected", "disconnected"]
    redis: Literal["connected", "disconnected"]
    groq_configured: bool
    tavily_configured: bool
    embedding_provider: str


class AuditRecord(BaseModel):
    id: str
    query: str
    source_mode: str
    rewritten_queries: List[str] = Field(default_factory=list)
    citation_count: int = 0
    latency_ms: float = 0.0
    cached: bool = False
    created_at: datetime


class DocumentSummary(BaseModel):
    source: str
    title: str
    chunk_count: int
    updated_at: Optional[datetime] = None


class DocumentChunkItem(BaseModel):
    chunk_index: int
    text: str
    metadata: Dict[str, Any] = Field(default_factory=dict)


class DocumentContentResponse(BaseModel):
    source: str
    title: str
    chunk_count: int
    has_raw: bool = False
    content_type: Optional[str] = None
    chunks: List[DocumentChunkItem] = Field(default_factory=list)
    full_text: str


class DeleteDocumentResponse(BaseModel):
    source: str
    chunks_deleted: int
    raw_deleted: int


class RegisterRequest(BaseModel):
    email: str = Field(..., min_length=3, max_length=254)
    password: str = Field(..., min_length=6, max_length=128)
    name: str = Field(default="", max_length=100)


class LoginRequest(BaseModel):
    email: str = Field(..., min_length=3, max_length=254)
    password: str = Field(..., min_length=1, max_length=128)


class UserProfile(BaseModel):
    id: str
    email: str
    name: str = ""


class AuthResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserProfile


