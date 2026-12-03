export interface StageExample {
  prompt: string;
  reason: string;
  outcome: string;
}

export interface StageDetail {
  id: string;
  stepNumber: string;
  title: string;
  subtitle: string;
  summary: string;
  howItWorks: string[];
  technicalSpecs: { label: string; value: string }[];
  triggerConditions: string[];
  examples: StageExample[];
}

export const STAGES: Record<string, StageDetail> = {
  ingestion: {
    id: "ingestion",
    stepNumber: "01",
    title: "Ingest & Deduplicate",
    subtitle: "arq Worker + Redis Queue · AST / MD / PDF Parsing",
    summary:
      "Asynchronously parses uploaded runbooks, architecture docs, PDFs, and source code into semantic chunks, deduplicates via SHA-256 content hashes, and stores 384-dim embeddings in MongoDB Atlas.",
    howItWorks: [
      "Files uploaded via POST /api/ingest are queued into Redis as background jobs for the arq worker.",
      "Format-specific parsers split Markdown by headings, PDFs by page/paragraph, and Python/JS/TS files by AST symbols (functions, classes).",
      "Each chunk is hashed with SHA-256; existing hashes in MongoDB are skipped to prevent duplicate embeddings on re-ingestion.",
      "Unique chunks are embedded with all-MiniLM-L6-v2 (384 dimensions) and upserted into the knowledge_chunks collection.",
    ],
    technicalSpecs: [
      { label: "Queue & Worker", value: "Redis + arq (async background jobs)" },
      { label: "Supported Formats", value: ".md, .pdf, .txt, .py, .ts, .tsx, .js, .jsx" },
      { label: "Deduplication", value: "SHA-256 content hash check" },
      { label: "Embedding Model", value: "sentence-transformers/all-MiniLM-L6-v2 (384-dim)" },
    ],
    triggerConditions: [
      "Triggered when a user uploads files through the Ingest Docs modal or calls POST /api/ingest.",
      "Job progress (queued → processing → completed/failed) is polled via GET /api/jobs/{job_id}.",
    ],
    examples: [
      {
        prompt: "How do we drain BullMQ/arq worker queue backlogs?",
        reason: "Queries operational runbook knowledge previously ingested into MongoDB Atlas.",
        outcome: "Retrieves the ingested worker runbook chunks with SHA-256 verified provenance.",
      },
      {
        prompt: "What NGINX annotations are needed for /api/chat/stream SSE?",
        reason: "Matches configuration snippets from ingested internal deployment docs.",
        outcome: "Returns exact proxy_buffering and timeout annotations from your knowledge base.",
      },
    ],
  },
  router: {
    id: "router",
    stepNumber: "02",
    title: "Route Query",
    subtitle: "LangGraph StateGraph · Entry & Intent Classification",
    summary:
      "The entry node of the LangGraph StateGraph classifies every incoming query into one of three paths: internal knowledge base retrieval, direct conversational response, or immediate external web search.",
    howItWorks: [
      "Receives the user query and recent conversation history (up to 6 turns) at graph START.",
      "Evaluates whether the question targets internal runbooks/codebases (internal_kb), general chitchat/greetings (direct), or explicitly live/external topics (external_web).",
      "Conditional edge route_after_router dispatches execution to hybrid_retrieve, direct_answer, or tavily_search.",
    ],
    technicalSpecs: [
      { label: "Graph Node", value: "router_node → route_after_router" },
      { label: "Routes", value: "internal_kb | direct | external_web" },
      { label: "Framework", value: "LangGraph StateGraph" },
      { label: "State Tracked", value: "query, history, source_filter, trace" },
    ],
    triggerConditions: [
      "Executes on every non-cached user query entering /api/chat/stream.",
      "Routes directly to direct_answer for greetings/meta questions, skipping retrieval latency.",
      "Routes to tavily_search immediately when the query explicitly asks for live external news or current releases.",
    ],
    examples: [
      {
        prompt: "How do I mitigate Redis connection exhaustion in production?",
        reason: "Classified as internal_kb because it references production incident runbooks.",
        outcome: "Dispatches to hybrid_retrieve for Vector + BM25 search.",
      },
      {
        prompt: "What is the latest stable FastAPI release and Python support?",
        reason: "Classified as external_web because it asks for the latest external release.",
        outcome: "Routes directly to tavily_search without wasting an internal KB lookup.",
      },
    ],
  },
  hybrid_retrieve: {
    id: "hybrid_retrieve",
    stepNumber: "03",
    title: "Hybrid Retrieve & Rerank",
    subtitle: "MongoDB Atlas Vector + BM25 · RRF + Cross-Encoder",
    summary:
      "Runs dense vector similarity search and Atlas BM25 lexical search in parallel, fuses rankings via Reciprocal Rank Fusion (RRF), and reranks the top 15 candidates down to the top 4 using a Cross-Encoder.",
    howItWorks: [
      "Embeds the user query into a 384-dim vector using all-MiniLM-L6-v2.",
      "Executes Atlas Vector Search (cosine similarity) and Atlas Search BM25 text search concurrently.",
      "Combines both ranked lists using Reciprocal Rank Fusion: RRF(d) = 1/(60 + rank_vector) + 1/(60 + rank_bm25).",
      "Passes the top-15 fused candidates through cross-encoder/ms-marco-MiniLM-L-6-v2 to select the top-4 highest-signal chunks.",
    ],
    technicalSpecs: [
      { label: "Vector Index", value: "vector_index (384-dim, cosine)" },
      { label: "Text Index", value: "text_index (BM25 on text, title, source)" },
      { label: "Fusion Formula", value: "Reciprocal Rank Fusion (k = 60)" },
      { label: "Reranker", value: "ms-marco-MiniLM-L-6-v2 (top-15 → top-4)" },
    ],
    triggerConditions: [
      "Triggered whenever router_node classifies a query as internal_kb.",
      "Combines semantic meaning (Vector) with exact error codes, CLI flags, and symbols (BM25).",
    ],
    examples: [
      {
        prompt: "How do I mitigate Redis connection exhaustion in production?",
        reason: "Needs both semantic concepts (connection exhaustion) and exact commands (INFO clients).",
        outcome: "Fuses Vector + BM25 hits and surfaces the top-4 runbook chunks.",
      },
      {
        prompt: "What NGINX annotations are needed for /api/chat/stream SSE?",
        reason: "Exact path /api/chat/stream benefits from BM25 while SSE streaming matches Vector.",
        outcome: "RRF + Cross-Encoder ranks the exact NGINX ingress snippet first.",
      },
    ],
  },
  grader: {
    id: "grader",
    stepNumber: "04",
    title: "Grade Evidence",
    subtitle: "Groq LLM · Sufficiency & Relevance Verification",
    summary:
      "An LLM evidence grader inspects the top-4 reranked chunks (or Tavily web results) to verify whether they actually contain enough grounded information to answer the user's question.",
    howItWorks: [
      "kb_grader_node evaluates the top-4 internal chunks against the original query using structured output.",
      "If sufficient=true, route_after_kb_grader advances straight to kb_generator for a KB-cited answer.",
      "If sufficient=false, route_after_kb_grader triggers query_rewriter to reformulate the query for external web search.",
      "Similarly, web_grader_node grades Tavily results and either proceeds to web_hybrid_generator, retries query_rewriter (up to max_retries), or abstains.",
    ],
    technicalSpecs: [
      { label: "Graph Nodes", value: "kb_grader_node & web_grader_node" },
      { label: "Decision Output", value: "sufficient: boolean + rationale" },
      { label: "On Sufficient", value: "kb_generator or web_hybrid_generator" },
      { label: "On Insufficient", value: "query_rewriter (with max_retries guard)" },
    ],
    triggerConditions: [
      "Always executes immediately after hybrid_retrieve (kb_grader) and tavily_search (web_grader).",
      "Acts as the anti-hallucination gate: prevents generating answers from weak or off-topic chunks.",
    ],
    examples: [
      {
        prompt: "How do we perform a fast Kubernetes rollback for opsgraph-api?",
        reason: "Internal docs contain the exact kubectl rollout undo steps.",
        outcome: "kb_grader marks sufficient=true and routes to kb_generator.",
      },
      {
        prompt: "What is the latest CVE affecting OpenSSL 3.x this month?",
        reason: "Internal KB has no recent CVE records.",
        outcome: "kb_grader marks sufficient=false and triggers query_rewriter → tavily_search.",
      },
    ],
  },
  tavily: {
    id: "tavily",
    stepNumber: "05",
    title: "Tavily Web Search",
    subtitle: "Query Rewriter + Live Web Fallback",
    summary:
      "When internal documentation is missing or insufficient—or when a query explicitly requires live external information—TraceOps rewrites the query for search precision and queries Tavily for up-to-date web evidence.",
    howItWorks: [
      "If kb_grader_node (or web_grader_node on retry) marks evidence insufficient, query_rewriter_node reformulates the prompt into a concise, keyword-optimized search query.",
      "tavily_search_node calls the Tavily Search API with the rewritten query to fetch live, high-signal web snippets and URLs.",
      "web_grader_node verifies the fetched web snippets; if sufficient, web_hybrid_generator synthesizes the answer with clickable web citations.",
      "If still insufficient after max_retries, the graph safely routes to abstain_node rather than guessing.",
    ],
    technicalSpecs: [
      { label: "Graph Nodes", value: "query_rewriter → tavily_search → web_grader" },
      { label: "Search Provider", value: "Tavily Live Web Search API" },
      { label: "Retry Guard", value: "Bounded by settings.max_retries" },
      { label: "Source Mode", value: "WEB or HYBRID (with external URLs)" },
    ],
    triggerConditions: [
      "Trigger 1 (Direct): router_node classifies the query as external_web (e.g., latest framework releases, live CVEs, external cloud status).",
      "Trigger 2 (Fallback): kb_grader_node returns sufficient=false because internal MongoDB Atlas docs do not cover the question.",
      "Trigger 3 (Retry): web_grader_node returns sufficient=false and retry_count < max_retries, triggering query_rewriter again.",
    ],
    examples: [
      {
        prompt: "What is the latest stable FastAPI release and Python support?",
        reason: "Requires live, up-to-date release information not stored in static internal runbooks.",
        outcome: "Triggers tavily_search directly and returns cited FastAPI release notes.",
      },
      {
        prompt: "What are the newest LangGraph 0.3 breaking changes for StateGraph?",
        reason: "Internal KB lacks external library changelogs, so kb_grader fails over to query_rewriter + Tavily.",
        outcome: "Rewrites query, fetches official LangGraph docs via Tavily, and cites URLs.",
      },
      {
        prompt: "Compare our internal Redis timeout settings with Redis 7.4 official defaults",
        reason: "Internal KB covers your settings, while Tavily supplies current Redis 7.4 defaults.",
        outcome: "Produces a HYBRID response combining KB chunks and Tavily web citations.",
      },
    ],
  },
  generation: {
    id: "generation",
    stepNumber: "06",
    title: "Grounded Generation & Streaming",
    subtitle: "FastAPI SSE + Groq LLM + Verified Citations",
    summary:
      "Synthesizes the final markdown response strictly from verified KB and/or Web evidence, streams tokens in real time over Server-Sent Events (SSE), and attaches numbered [1], [2] source citations.",
    howItWorks: [
      "kb_generator_node or web_hybrid_generator_node formats the answer using only graded evidence chunks.",
      "FastAPI's /api/chat/stream endpoint emits structured SSE events: trace (node transitions), token (streaming text), and done (final citations, source_mode, latency_ms).",
      "Responses are cached in Redis so repeated identical queries return near-instantly with a Cached indicator.",
    ],
    technicalSpecs: [
      { label: "Endpoint", value: "POST /api/chat/stream (Server-Sent Events)" },
      { label: "SSE Events", value: "trace | token | done | error" },
      { label: "Source Modes", value: "KB | WEB | HYBRID | DIRECT | ABSTAIN" },
      { label: "Caching", value: "Redis response cache" },
    ],
    triggerConditions: [
      "Triggered at the terminal node of every successful graph run (kb_generator, web_hybrid_generator, direct_answer, or abstain).",
    ],
    examples: [
      {
        prompt: "How do I mitigate Redis connection exhaustion in production?",
        reason: "Streams grounded runbook steps with [1], [2] KB citations and execution latency.",
        outcome: "Renders markdown tables, code blocks, and Verified Sources cards in Copilot.",
      },
    ],
  },
  client: {
    id: "client",
    stepNumber: "Client",
    title: "React 18 + Vite UI",
    subtitle: "Copilot Chat · Auth · Multi-Doc Scope & Native Viewer",
    summary:
      "The monochrome React frontend provides an interactive Copilot chat interface, real-time LangGraph trace inspector, JWT account authentication, multi-document scope selection, and an in-app native document viewer.",
    howItWorks: [
      "Authenticates users via /api/auth/login and /api/auth/register, persisting the JWT Bearer token in localStorage.",
      "Lets signed-in users upload files, select specific documents or all docs in the Docs bar, and delete files at will.",
      "Renders native PDFs via authenticated Blob URLs in an iframe, formatted Markdown with GFM, and syntax-preserved code blocks.",
      "Consumes Server-Sent Events (SSE) from /api/chat/stream to render live pipeline node transitions and streaming tokens.",
    ],
    technicalSpecs: [
      { label: "Framework", value: "React 18 + TypeScript + Vite" },
      { label: "Styling", value: "Tailwind CSS (Monochrome UI)" },
      { label: "Streaming", value: "Fetch ReadableStream SSE parser" },
      { label: "Document Viewer", value: "PDF iframe + ReactMarkdown + Chunks view" },
    ],
    triggerConditions: [
      "Runs in the browser (localhost:5173 in dev, Vercel in production) and communicates with FastAPI over /api/*.",
    ],
    examples: [
      {
        prompt: "Summarize the key architecture decisions in my uploaded docs.",
        reason: "Streams tokens and live LangGraph trace steps while scoping retrieval to your selected documents.",
        outcome: "Displays inline [1], [2] citations with one-click native document preview.",
      },
    ],
  },
  api: {
    id: "api",
    stepNumber: "API",
    title: "FastAPI + Uvicorn",
    subtitle: "Async REST, JWT Auth, Rate Limiting & SSE Streaming",
    summary:
      "The FastAPI backend serves authenticated document management, async ingestion queuing, per-IP rate limiting, Redis response caching, and SSE streaming for the LangGraph RAG pipeline.",
    howItWorks: [
      "Validates JWT Bearer tokens on /api/ingest, /api/documents/*, and /api/auth/me, isolating all data by user_id.",
      "Enforces sliding-window per-IP rate limits on /api/chat, /api/chat/stream, and /api/ingest.",
      "Enqueues document ingestion jobs into Redis/arq (with automatic inline background fallback if Redis is unavailable).",
      "Streams LangGraph trace events and answer tokens over EventSourceResponse (/api/chat/stream).",
    ],
    technicalSpecs: [
      { label: "Server", value: "FastAPI + Uvicorn (Python 3.12)" },
      { label: "Auth", value: "HS256 JWT (PyJWT) + scrypt password hashing" },
      { label: "Endpoints", value: "/api/auth/*, /api/documents/*, /api/ingest, /api/chat/stream" },
      { label: "Auto Cleanup", value: "3-day MongoDB TTL on last_accessed_at" },
    ],
    triggerConditions: [
      "Handles all HTTP and SSE requests from the frontend or external API clients.",
    ],
    examples: [
      {
        prompt: "What are the latest CVEs affecting Redis 7.2?",
        reason: "Routes through FastAPI's /api/chat/stream endpoint into LangGraph (and works even for guest users via Web Search).",
        outcome: "Streams cited web results and records latency metrics in MongoDB audit logs.",
      },
    ],
  },
  orchestrator: {
    id: "orchestrator",
    stepNumber: "Orchestrator",
    title: "LangGraph StateGraph",
    subtitle: "Stateful Agentic RAG & Conditional Routing",
    summary:
      "LangGraph orchestrates the entire reasoning lifecycle as a typed StateGraph—routing queries, fusing retrieval results, grading evidence sufficiency, rewriting failed queries, and triggering Tavily web fallback.",
    howItWorks: [
      "Maintains a typed AgentState (query, history, source_filter, user_id, kb_docs, web_docs, grades, trace).",
      "Dispatches conditional edges after the router, kb_grader, and web_grader nodes.",
      "Streams each node transition in real time over SSE so the Trace Inspector updates live.",
    ],
    technicalSpecs: [
      { label: "Framework", value: "LangGraph StateGraph" },
      { label: "Nodes", value: "router, hybrid_retrieve, kb_grader, query_rewriter, tavily_search, web_grader, generators" },
      { label: "Max Retries", value: "2 web rewrite loops before abstain" },
      { label: "Streaming", value: "astream(stream_mode='updates')" },
    ],
    triggerConditions: [
      "Invoked on every non-cached /api/chat or /api/chat/stream request.",
    ],
    examples: [
      {
        prompt: "Compare our internal Redis runbook with the latest Redis 7.2 security advisory.",
        reason: "Exercises multi-hop routing across internal KB retrieval and external Tavily fallback.",
        outcome: "Produces a HYBRID response citing both private docs and live web sources.",
      },
    ],
  },
  arq_worker: {
    id: "arq_worker",
    stepNumber: "Ingestion",
    title: "arq Worker + Redis",
    subtitle: "Async Parsing, SHA-256 Deduplication & Job Tracking",
    summary:
      "Background ingestion workers decouple file parsing, chunking, and embedding from HTTP requests using Redis and arq, with an automatic inline asyncio fallback if Redis is unavailable.",
    howItWorks: [
      "Parses Markdown by headings, PDFs by page/paragraph, and Python/JS/TS files by AST symbols.",
      "Stores the original file bytes (up to 15 MB) in MongoDB raw_documents for native as-is viewing.",
      "Deduplicates chunks per user via SHA-256 content_hash before calling the embedding model.",
      "Tracks live job status (queued → processing → completed/failed) in Redis.",
    ],
    technicalSpecs: [
      { label: "Queue", value: "Redis + arq WorkerSettings" },
      { label: "Deduplication", value: "Per-user SHA-256 content_hash" },
      { label: "Raw Storage", value: "MongoDB raw_documents (up to 15 MB)" },
      { label: "TTL Init", value: "Sets last_accessed_at on upload" },
    ],
    triggerConditions: [
      "Triggered by POST /api/ingest for authenticated users.",
    ],
    examples: [
      {
        prompt: "What functions are defined in our uploaded Python service?",
        reason: "Queries AST-parsed function and class chunks produced by the arq ingestion worker.",
        outcome: "Retrieves exact function signatures and docstrings from your codebase.",
      },
    ],
  },
  mongodb_atlas: {
    id: "mongodb_atlas",
    stepNumber: "Storage",
    title: "MongoDB Atlas",
    subtitle: "Vector Search + BM25 + RRF + 3-Day TTL",
    summary:
      "MongoDB Atlas stores user accounts, vectorized knowledge chunks, original raw files, and audit logs—powering hybrid Vector + BM25 search with Reciprocal Rank Fusion and automatic 3-day inactivity cleanup.",
    howItWorks: [
      "Runs parallel Atlas $vectorSearch (cosine similarity) and $search (BM25) scoped strictly to user_id and source_filter.",
      "Fuses rankings via Reciprocal Rank Fusion (RRF, k=60) and falls back cleanly to regex search on local MongoDB.",
      "Enforces a 3-day TTL index on last_accessed_at (refreshed on query or view) to keep storage lean.",
    ],
    technicalSpecs: [
      { label: "Collections", value: "knowledge_chunks, raw_documents, users, audit_logs" },
      { label: "Fusion", value: "Reciprocal Rank Fusion (k=60)" },
      { label: "Isolation", value: "Compound indexes scoped by user_id" },
      { label: "Auto Expiry", value: "3-day TTL on last_accessed_at" },
    ],
    triggerConditions: [
      "Queried on every KB retrieval, document list/view/delete, and user authentication request.",
    ],
    examples: [
      {
        prompt: "Find all references to circuit breakers in my uploaded docs.",
        reason: "Combines semantic vector similarity with exact BM25 keyword matching in MongoDB Atlas.",
        outcome: "Returns RRF-ranked chunks scoped strictly to your account.",
      },
    ],
  },
  groq_llm: {
    id: "groq_llm",
    stepNumber: "LLM",
    title: "Groq LLM",
    subtitle: "Structured Routing, Evidence Grading & Grounded Synthesis",
    summary:
      "Groq's high-speed inference powers structured query routing, KB/Web evidence sufficiency grading, query rewriting, and grounded citation synthesis.",
    howItWorks: [
      "Uses Pydantic structured outputs (RouteDecision, EvidenceGrade, RewrittenQuery) for deterministic control flow.",
      "Grades retrieved KB and Web chunks on a 0.0–1.0 sufficiency scale before generating an answer.",
      "Synthesizes final answers with strict inline [1], [2] citations pointing only to verified evidence.",
    ],
    technicalSpecs: [
      { label: "Provider", value: "Groq Cloud API (langchain-groq)" },
      { label: "Structured Schemas", value: "RouteDecision, EvidenceGrade, RewrittenQuery" },
      { label: "Grounding", value: "Citation-enforced prompts + Abstain fallback" },
    ],
    triggerConditions: [
      "Called at router, kb_grader, query_rewriter, web_grader, and generator nodes.",
    ],
    examples: [
      {
        prompt: "Why is our Kubernetes pod stuck in CrashLoopBackOff?",
        reason: "Groq grades internal runbook evidence and synthesizes step-by-step remediation.",
        outcome: "Delivers fast, structured triage steps grounded in your docs.",
      },
    ],
  },
  tavily_search: {
    id: "tavily_search",
    stepNumber: "Web Search",
    title: "Tavily Web Search",
    subtitle: "Live External Fallback & Cited Web Context",
    summary:
      "Tavily provides real-time external web search whenever the router detects an external query, a guest user asks a question, or internal KB evidence is graded insufficient.",
    howItWorks: [
      "Receives a keyword-optimized query from query_rewriter (or directly from router for external_web).",
      "Fetches top live web results with titles, URLs, snippets, and relevance scores.",
      "Feeds results to web_grader; if sufficient, web_hybrid_generator cites both KB and Web sources.",
    ],
    technicalSpecs: [
      { label: "Client", value: "tavily-python (advanced search depth)" },
      { label: "Max Results", value: "5 live web documents per search" },
      { label: "Output Mode", value: "WEB or HYBRID with clickable URLs" },
    ],
    triggerConditions: [
      "Triggered on external_web routes, guest queries, or when kb_grader marks KB evidence insufficient.",
    ],
    examples: [
      {
        prompt: "What is the latest stable release of FastAPI?",
        reason: "Requires live external documentation beyond static internal runbooks.",
        outcome: "Returns up-to-date web search results with verified source URLs.",
      },
    ],
  },
};

export const ARCH_ORDER = [
  "client",
  "api",
  "orchestrator",
  "arq_worker",
  "mongodb_atlas",
  "groq_llm",
  "tavily_search",
] as const;

export const STAGE_ORDER = [
  "ingestion",
  "router",
  "hybrid_retrieve",
  "grader",
  "tavily",
  "generation",
] as const;
