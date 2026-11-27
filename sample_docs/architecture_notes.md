# OpsGraph — System Architecture & Design Notes

## 1. Overview
OpsGraph is a **Hybrid Agentic RAG & Incident Triage Copilot** built to prioritize internal private knowledge (runbooks, architecture docs, source code) before falling back to live web search.

```text
User Query
   │
   ▼
[Router] ──(direct/greeting)──► [Direct Answer]
   │
   ├──(internal_kb / hybrid)──► [Hybrid Retrieve (Atlas Vector + BM25 RRF)]
   │                                  │
   │                                  ▼
   │                            [Cross-Encoder Rerank (top-15 -> top-4)]
   │                                  │
   │                                  ▼
   │                            [KB Evidence Grader]
   │                              ├── sufficient ──► [Grounded KB Generator]
   │                              └── insufficient ─► [Query Rewriter] ──► [Tavily Search]
   │                                                                            │
   └──(external_web)────────────────────────────────────────────────────────────▼
                                                                          [Web Grader]
                                                                            ├── sufficient ──► [Grounded Web/Hybrid Generator]
                                                                            └── insufficient ─► (retry <= MAX_RETRIES) or [Abstain]
```

## 2. Authentication & Security Flows
- **API Auth:** Production deployments sit behind an OIDC/JWT gateway (Auth0 / Okta). Service-to-service calls use short-lived mTLS certificates rotated every 24h via cert-manager.
- **Tenant & Source Isolation:** Every chunk stored in MongoDB Atlas carries `source`, `doc_id`, `content_hash` (SHA-256), and optional `namespace` metadata for RBAC pre-filtering inside `$vectorSearch`.
- **Prompt Injection Defense:** Retrieved KB chunks and Tavily web snippets are wrapped in XML-like `<evidence>` delimiters and strictly separated from system instructions.

## 3. Hybrid Retrieval & Deduplication
- **Chunking:**
  - Markdown files split by `H1/H2/H3` headers first, then bounded to `800` chars with `120` char overlap.
  - Python/JS/TS files parsed via AST/structural boundaries (functions, classes, top-level blocks).
- **SHA-256 Deduplication:** Each chunk computes `sha256(normalized_text + source)`. Re-ingesting unchanged files skips embedding generation and MongoDB upserts.
- **Reciprocal Rank Fusion (RRF):** Combines dense cosine similarity (`all-MiniLM-L6-v2`, 384-dim) and Atlas BM25 full-text search using:
  `RRF_score(d) = 1 / (k + rank_vector(d)) + 1 / (k + rank_bm25(d))` with `k = 60`.
- **Cross-Encoder Reranking:** `cross-encoder/ms-marco-MiniLM-L-6-v2` scores the top-15 RRF candidates and retains the top-4 highest-relevance chunks.

## 4. Deployment Specifications
- **API Pod:** 2 vCPU, 4Gi RAM (needed for local MiniLM embedding + Cross-Encoder model weights in memory).
- **Worker Pod:** 2 vCPU, 4Gi RAM, `arq` async worker consuming Redis queue.
- **Redis:** Persistent AOF enabled; stores query response cache (`TTL=3600s`) and ingestion job state (`opsgraph:job:<id>`).
- **Observability:** Every LangGraph execution emits node-level traces (`node`, `status`, `latency_ms`, `details`) over SSE and persists an audit record in MongoDB `audit_logs`.

