from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from app.ingestion.chunker import chunk_sections, compute_sha256
from app.ingestion.parsers import parse_document
from app.rag.graph import build_rag_graph
from app.rag.state import EvidenceGrade, RewrittenQuery, RouteDecision


class FakeLLM:
    """Mock ChatGroq supporting both .ainvoke() and .with_structured_output()."""

    def __init__(self, structured_responses=None, text_response="Mocked answer [1]."):
        self._structured = list(structured_responses or [])
        self._text = text_response

    def with_structured_output(self, schema):
        parent = self

        class _StructuredWrapper:
            async def ainvoke(self, messages):
                for idx, item in enumerate(parent._structured):
                    if isinstance(item, schema):
                        return parent._structured.pop(idx)
                raise AssertionError(f"No mocked response left for schema {schema.__name__}")

        return _StructuredWrapper()

    async def ainvoke(self, messages):
        msg = MagicMock()
        msg.content = self._text
        return msg


@pytest.mark.asyncio
async def test_kb_hit_flow():
    """KB hit: router -> hybrid_retrieve -> kb_grader (sufficient) -> kb_generator."""
    fake_llm = FakeLLM(
        structured_responses=[
            RouteDecision(route="internal_kb", reasoning="Matches Redis runbook"),
            EvidenceGrade(
                sufficient=True,
                score=0.95,
                reasoning="Runbook explicitly covers Redis connection exhaustion.",
                missing_aspects=[],
            ),
        ],
        text_response="Restart `opsgraph-api` and inspect `INFO clients` [1].",
    )
    fake_kb_docs = [
        {
            "_id": "chunk-1",
            "title": "incident_runbook.md :: Redis Connection Exhaustion",
            "source": "incident_runbook.md",
            "text": "Run `redis-cli INFO clients` and `kubectl rollout restart deployment/opsgraph-api`.",
            "rrf_score": 0.032,
        }
    ]

    with (
        patch("app.rag.nodes.get_llm", return_value=fake_llm),
        patch("app.rag.nodes.embed_query", return_value=[0.1] * 384),
        patch("app.rag.nodes.mongo_manager.hybrid_search", new=AsyncMock(return_value=fake_kb_docs)),
        patch("app.rag.nodes.rerank_documents", return_value=fake_kb_docs),
    ):
        graph = build_rag_graph()
        result = await graph.ainvoke(
            {
                "query": "How do I mitigate Redis connection exhaustion?",
                "user_id": "test-user",
                "kb_docs": [],
                "web_docs": [],
                "rewritten_queries": [],
                "retry_count": 0,
                "trace": [],
            }
        )

    assert result["source_mode"] == "KB"
    assert "INFO clients" in result["answer"]
    assert len(result["citations"]) == 1
    assert result["citations"][0]["origin"] == "kb"
    nodes_executed = [step["node"] for step in result["trace"]]
    assert nodes_executed == ["router", "hybrid_retrieve", "kb_grader", "kb_generator"]


@pytest.mark.asyncio
async def test_kb_miss_web_fallback_flow():
    """KB miss -> query_rewriter -> tavily_search -> web_grader (sufficient) -> web_hybrid_generator."""
    fake_llm = FakeLLM(
        structured_responses=[
            RouteDecision(route="internal_kb", reasoning="Try internal KB first"),
            EvidenceGrade(
                sufficient=False,
                score=0.15,
                reasoning="Internal docs do not mention CVE-2025-12345.",
                missing_aspects=["CVE-2025-12345 patch version"],
            ),
            RewrittenQuery(
                search_query="CVE-2025-12345 Redis vulnerability fix version",
                rationale="Target CVE details on the web",
            ),
            EvidenceGrade(
                sufficient=True,
                score=0.9,
                reasoning="Tavily result provides the patched version.",
                missing_aspects=[],
            ),
        ],
        text_response="Upgrade Redis to 7.2.7 to remediate CVE-2025-12345 [1].",
    )

    mock_tavily = MagicMock()
    mock_tavily.search.return_value = {
        "results": [
            {
                "title": "Redis Security Advisory",
                "url": "https://redis.io/security/cve-2025-12345",
                "content": "CVE-2025-12345 is patched in Redis 7.2.7.",
                "score": 0.92,
            }
        ]
    }

    irrelevant_kb_docs = [
        {
            "_id": "chunk-99",
            "title": "incident_runbook.md :: Unrelated",
            "source": "incident_runbook.md",
            "text": "Always use maxmemory-policy noeviction for BullMQ.",
            "rrf_score": 0.01,
        }
    ]

    with (
        patch("app.rag.nodes.get_llm", return_value=fake_llm),
        patch("app.rag.nodes.embed_query", return_value=[0.1] * 384),
        patch("app.rag.nodes.mongo_manager.hybrid_search", new=AsyncMock(return_value=irrelevant_kb_docs)),
        patch("app.rag.nodes.rerank_documents", return_value=irrelevant_kb_docs),
        patch("app.rag.nodes.TavilyClient", return_value=mock_tavily),
        patch("app.rag.nodes.get_settings") as mock_settings,
    ):
        mock_settings.return_value.retrieval_top_k = 15
        mock_settings.return_value.rerank_top_k = 4
        mock_settings.return_value.tavily_api_key = "tvly-test"
        mock_settings.return_value.max_retries = 2

        graph = build_rag_graph()
        result = await graph.ainvoke(
            {
                "query": "What Redis version patches CVE-2025-12345?",
                "user_id": "test-user",
                "kb_docs": [],
                "web_docs": [],
                "rewritten_queries": [],
                "retry_count": 0,
                "trace": [],
            }
        )

    assert result["source_mode"] == "HYBRID"
    assert result["rewritten_queries"] == ["CVE-2025-12345 Redis vulnerability fix version"]
    assert len(result["citations"]) == 2
    assert {c["origin"] for c in result["citations"]} == {"kb", "web"}
    nodes_executed = [step["node"] for step in result["trace"]]
    assert nodes_executed == [
        "router",
        "hybrid_retrieve",
        "kb_grader",
        "query_rewriter",
        "tavily_search",
        "web_grader",
        "web_hybrid_generator",
    ]


@pytest.mark.asyncio
async def test_max_retries_abstain_flow():
    """When both KB and max_retries web searches fail grading, graph must abstain."""
    fake_llm = FakeLLM(
        structured_responses=[
            RouteDecision(route="internal_kb", reasoning="Check internal docs"),
            EvidenceGrade(sufficient=False, score=0.0, reasoning="No KB match", missing_aspects=["x"]),
            RewrittenQuery(search_query="obscure internal error code 99999", rationale="Retry 1"),
            EvidenceGrade(sufficient=False, score=0.1, reasoning="No web match", missing_aspects=["x"]),
            RewrittenQuery(search_query="opsgraph error 99999 troubleshooting", rationale="Retry 2"),
            EvidenceGrade(sufficient=False, score=0.1, reasoning="Still no match", missing_aspects=["x"]),
        ]
    )

    mock_tavily = MagicMock()
    mock_tavily.search.return_value = {"results": []}

    with (
        patch("app.rag.nodes.get_llm", return_value=fake_llm),
        patch("app.rag.nodes.embed_query", return_value=[0.1] * 384),
        patch("app.rag.nodes.mongo_manager.hybrid_search", new=AsyncMock(return_value=[])),
        patch("app.rag.nodes.rerank_documents", return_value=[]),
        patch("app.rag.nodes.TavilyClient", return_value=mock_tavily),
        patch("app.rag.nodes.get_settings") as mock_settings,
        patch("app.rag.graph.get_settings") as mock_graph_settings,
    ):
        mock_settings.return_value.retrieval_top_k = 15
        mock_settings.return_value.rerank_top_k = 4
        mock_settings.return_value.tavily_api_key = "tvly-test"
        mock_graph_settings.return_value.max_retries = 2

        graph = build_rag_graph()
        result = await graph.ainvoke(
            {
                "query": "What does obscure error code 99999 mean?",
                "kb_docs": [],
                "web_docs": [],
                "rewritten_queries": [],
                "retry_count": 0,
                "trace": [],
            }
        )

    assert result["source_mode"] == "ABSTAIN"
    assert result["retry_count"] == 2
    assert "could not find sufficient verified evidence" in result["answer"].lower()
    assert result["trace"][-1]["node"] == "abstain"


def test_parsers_and_sha256_dedup():
    """Verify Markdown header splitting, Python AST parsing, and deterministic SHA-256."""
    md = b"# Title\nIntro text\n\n## Section A\nDetails A\n\n## Section B\nDetails B"
    md_sections = parse_document("runbook.md", md)
    assert len(md_sections) >= 2
    assert any("Section A" in s.title for s in md_sections)

    py_code = b"import os\n\ndef foo():\n    return 1\n\nclass Bar:\n    pass\n"
    py_sections = parse_document("sample.py", py_code)
    titles = [s.title for s in py_sections]
    assert any("function foo" in t for t in titles)
    assert any("class Bar" in t for t in titles)

    chunks = chunk_sections(md_sections, source="runbook.md", chunk_size=500, chunk_overlap=50)
    assert len(chunks) >= 2
    assert compute_sha256("hello   world", "doc.md") == compute_sha256("hello world", "doc.md")

