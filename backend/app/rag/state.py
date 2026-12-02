from typing import Any, Dict, List, Literal, Optional, TypedDict, Union

from pydantic import BaseModel, Field


class RouteDecision(BaseModel):
    """Structured output for the initial query router."""

    route: Literal["internal_kb", "external_web", "direct"] = Field(
        description=(
            "Use 'internal_kb' for engineering runbooks, system architecture, internal APIs, "
            "or codebase questions. Use 'external_web' for public CVEs, latest library releases, "
            "or general external tech news. Use 'direct' for greetings or simple meta questions."
        )
    )
    reasoning: str = Field(description="Brief justification for the chosen route.")


class EvidenceGrade(BaseModel):
    """Structured output for KB and Web evidence sufficiency grading."""

    sufficient: bool = Field(
        description="True if the retrieved evidence directly and reliably answers the user's question."
    )
    score: float = Field(
        ge=0.0,
        le=1.0,
        description="Confidence score between 0.0 and 1.0.",
    )
    reasoning: str = Field(description="Concise explanation of what the evidence covers or lacks.")
    missing_aspects: List[str] = Field(
        default_factory=list,
        description="Specific facts or details missing from the evidence.",
    )


class RewrittenQuery(BaseModel):
    """Structured output for rewriting failed/insufficient queries for web search."""

    search_query: str = Field(
        description="Concise, keyword-rich search query optimized for Tavily web search."
    )
    rationale: str = Field(description="Why this rewrite targets the missing information.")


class AgentState(TypedDict, total=False):
    """LangGraph shared state across all RAG & Triage nodes."""

    query: str
    history: List[Dict[str, str]]
    source_filter: Optional[Union[str, List[str]]]
    user_id: Optional[str]
    route: Literal["internal_kb", "external_web", "direct"]
    kb_docs: List[Dict[str, Any]]
    web_docs: List[Dict[str, Any]]
    kb_grade: Optional[Dict[str, Any]]
    web_grade: Optional[Dict[str, Any]]
    rewritten_queries: List[str]
    retry_count: int
    answer: str
    source_mode: Literal["KB", "WEB", "HYBRID", "DIRECT", "ABSTAIN"]
    citations: List[Dict[str, Any]]
    trace: List[Dict[str, Any]]

