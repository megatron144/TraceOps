from functools import lru_cache
from typing import Any, AsyncIterator, Dict, Literal

from langgraph.graph import END, START, StateGraph

from app.core.config import get_settings
from app.rag.nodes import (
    abstain_node,
    direct_answer_node,
    hybrid_retrieve_node,
    kb_generator_node,
    kb_grader_node,
    query_rewriter_node,
    router_node,
    tavily_search_node,
    web_grader_node,
    web_hybrid_generator_node,
)
from app.rag.state import AgentState


def route_after_router(state: AgentState) -> Literal["direct_answer", "hybrid_retrieve", "tavily_search"]:
    route = state.get("route", "internal_kb")
    if route == "direct":
        return "direct_answer"
    if route == "external_web":
        return "tavily_search"
    return "hybrid_retrieve"


def route_after_kb_grader(state: AgentState) -> Literal["kb_generator", "query_rewriter"]:
    grade = state.get("kb_grade") or {}
    if grade.get("sufficient"):
        return "kb_generator"
    return "query_rewriter"


def route_after_web_grader(
    state: AgentState,
) -> Literal["web_hybrid_generator", "query_rewriter", "abstain"]:
    grade = state.get("web_grade") or {}
    if grade.get("sufficient"):
        return "web_hybrid_generator"
    max_retries = get_settings().max_retries
    if state.get("retry_count", 0) < max_retries:
        return "query_rewriter"
    return "abstain"


def build_rag_graph():
    """Compile the OpsGraph LangGraph StateGraph."""
    builder = StateGraph(AgentState)

    builder.add_node("router", router_node)
    builder.add_node("direct_answer", direct_answer_node)
    builder.add_node("hybrid_retrieve", hybrid_retrieve_node)
    builder.add_node("kb_grader", kb_grader_node)
    builder.add_node("query_rewriter", query_rewriter_node)
    builder.add_node("tavily_search", tavily_search_node)
    builder.add_node("web_grader", web_grader_node)
    builder.add_node("kb_generator", kb_generator_node)
    builder.add_node("web_hybrid_generator", web_hybrid_generator_node)
    builder.add_node("abstain", abstain_node)

    builder.add_edge(START, "router")
    builder.add_conditional_edges(
        "router",
        route_after_router,
        {
            "direct_answer": "direct_answer",
            "hybrid_retrieve": "hybrid_retrieve",
            "tavily_search": "tavily_search",
        },
    )
    builder.add_edge("direct_answer", END)
    builder.add_edge("hybrid_retrieve", "kb_grader")
    builder.add_conditional_edges(
        "kb_grader",
        route_after_kb_grader,
        {
            "kb_generator": "kb_generator",
            "query_rewriter": "query_rewriter",
        },
    )
    builder.add_edge("kb_generator", END)
    builder.add_edge("query_rewriter", "tavily_search")
    builder.add_edge("tavily_search", "web_grader")
    builder.add_conditional_edges(
        "web_grader",
        route_after_web_grader,
        {
            "web_hybrid_generator": "web_hybrid_generator",
            "query_rewriter": "query_rewriter",
            "abstain": "abstain",
        },
    )
    builder.add_edge("web_hybrid_generator", END)
    builder.add_edge("abstain", END)

    return builder.compile()


@lru_cache(maxsize=1)
def get_compiled_graph():
    return build_rag_graph()


async def run_rag_pipeline(
    query: str,
    source_filter: str | list[str] | None = None,
    history: list[dict[str, str]] | None = None,
    user_id: str | None = None,
) -> Dict[str, Any]:
    """Execute the full RAG graph and return the final state."""
    graph = get_compiled_graph()
    initial_state: AgentState = {
        "query": query,
        "history": history or [],
        "source_filter": source_filter,
        "user_id": user_id,
        "kb_docs": [],
        "web_docs": [],
        "rewritten_queries": [],
        "retry_count": 0,
        "trace": [],
    }
    return await graph.ainvoke(initial_state)


async def stream_rag_pipeline(
    query: str,
    source_filter: str | list[str] | None = None,
    history: list[dict[str, str]] | None = None,
    user_id: str | None = None,
) -> AsyncIterator[Dict[str, Any]]:
    """
    Stream LangGraph node updates as structured events for SSE consumption.
    Yields {"event": "trace" | "final", "data": ...}
    """
    graph = get_compiled_graph()
    initial_state: AgentState = {
        "query": query,
        "history": history or [],
        "source_filter": source_filter,
        "user_id": user_id,
        "kb_docs": [],
        "web_docs": [],
        "rewritten_queries": [],
        "retry_count": 0,
        "trace": [],
    }

    final_state: Dict[str, Any] = dict(initial_state)
    async for chunk in graph.astream(initial_state, stream_mode="updates"):
        for node_name, node_output in chunk.items():
            final_state.update(node_output)
            node_traces = node_output.get("trace", [])
            if node_traces:
                yield {"event": "trace", "data": node_traces[-1]}

    yield {
        "event": "final",
        "data": {
            "answer": final_state.get("answer", ""),
            "source_mode": final_state.get("source_mode", "ABSTAIN"),
            "citations": final_state.get("citations", []),
            "trace": final_state.get("trace", []),
            "rewritten_queries": final_state.get("rewritten_queries", []),
        },
    }

