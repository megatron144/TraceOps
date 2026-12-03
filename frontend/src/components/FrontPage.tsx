import React from "react";
import {
  ArrowRight,
  CheckCircle2,
  Cpu,
  Database,
  Eye,
  FileCode2,
  GitBranch,
  Globe,
  Layers,
  Lock,
  Search,
  ShieldCheck,
  Trash2,
  Upload,
  Zap,
} from "lucide-react";

interface FrontPageProps {
  onLaunchChat: () => void;
  onOpenIngest: () => void;
  onSelectStage: (stageId: string) => void;
}

const FEATURES = [
  {
    icon: <Search className="w-5 h-5" />,
    title: "Hybrid Vector + BM25 Search",
    description:
      "Combines dense 384-dim semantic embeddings (all-MiniLM-L6-v2) with Atlas BM25 lexical search using Reciprocal Rank Fusion (RRF, k=60).",
  },
  {
    icon: <Layers className="w-5 h-5" />,
    title: "Cross-Encoder Reranking",
    description:
      "Refines top-15 fused candidates down to the top-4 highest-signal evidence chunks using ms-marco-MiniLM-L-6-v2.",
  },
  {
    icon: <ShieldCheck className="w-5 h-5" />,
    title: "Evidence Grader & Self-Correction",
    description:
      "An LLM grader verifies whether retrieved internal docs are sufficient before answering, preventing hallucinated runbook steps.",
  },
  {
    icon: <Globe className="w-5 h-5" />,
    title: "Automatic Web Fallback",
    description:
      "When private knowledge is insufficient, TraceOps rewrites the query and falls back to live Tavily web search with cited URLs.",
  },
  {
    icon: <FileCode2 className="w-5 h-5" />,
    title: "AST-Aware & Deduped Ingestion",
    description:
      "Parses Markdown, PDF, and Python/TS/JS ASTs, deduplicates chunks with SHA-256 hashes, and embeds asynchronously via arq workers.",
  },
  {
    icon: <Zap className="w-5 h-5" />,
    title: "Real-Time SSE & Redis Caching",
    description:
      "Streams tokens, node transitions, and grounded citations over Server-Sent Events with fast Redis response caching.",
  },
  {
    icon: <Lock className="w-5 h-5" />,
    title: "Private Accounts & JWT Isolation",
    description:
      "Email/password accounts with JWT auth ensure each user only views, selects, and queries their own uploaded documents.",
  },
  {
    icon: <Eye className="w-5 h-5" />,
    title: "Multi-Doc Scope & Native Viewer",
    description:
      "Target specific files for evaluation and inspect original PDFs, rendered Markdown, or code as-is without leaving your chat.",
  },
  {
    icon: <Trash2 className="w-5 h-5" />,
    title: "3-Day Auto-Cleanup & Manual Delete",
    description:
      "Unused documents automatically expire after 3 days of inactivity via MongoDB TTL indexes, or delete any file instantly at will.",
  },
];

const WORKFLOW_STEPS = [
  {
    id: "ingestion",
    step: "01",
    title: "Ingest & Deduplicate",
    detail:
      "Upload runbooks, PDFs, or source files. Workers chunk by AST/headings, skip duplicates via SHA-256, and store 384-dim vectors in MongoDB Atlas.",
  },
  {
    id: "router",
    step: "02",
    title: "Route Query",
    detail:
      "LangGraph's router classifies whether the prompt needs private knowledge base lookup, live web context, or direct conversational handling.",
  },
  {
    id: "hybrid_retrieve",
    step: "03",
    title: "Hybrid Retrieve & Rerank",
    detail:
      "Executes parallel Vector + BM25 searches, merges rankings with Reciprocal Rank Fusion, and reranks top-15 to top-4 with a Cross-Encoder.",
  },
  {
    id: "grader",
    step: "04",
    title: "Grade Evidence",
    detail:
      "Groq LLM evaluates retrieved chunks for relevance and completeness. Sufficient evidence proceeds straight to grounded generation.",
  },
  {
    id: "tavily",
    step: "05",
    title: "Rewrite & Tavily Fallback",
    detail:
      "If internal evidence is insufficient, the query rewriter reformulates search terms and queries Tavily for up-to-date external documentation.",
  },
  {
    id: "generation",
    step: "06",
    title: "Grounded Generation",
    detail:
      "Streams the final answer token-by-token over SSE with inline [1], [2] citations pointing to verified KB chunks or web URLs.",
  },
];

const TOOLS_STACK = [
  { name: "FastAPI & Uvicorn", role: "Async REST API & SSE Streaming", category: "Backend" },
  { name: "LangGraph", role: "Stateful Agentic RAG Graph", category: "Orchestration" },
  { name: "MongoDB Atlas", role: "Vector Search + BM25 + RRF", category: "Database" },
  { name: "Redis & arq", role: "Async Ingestion Queue & Cache", category: "Queue / Cache" },
  { name: "SentenceTransformers", role: "all-MiniLM-L6-v2 & MiniLM Reranker", category: "Embeddings" },
  { name: "Groq LLM", role: "High-Speed Inference & Grading", category: "LLM" },
  { name: "Tavily Search", role: "Live Web Search Fallback", category: "Web Search" },
  { name: "React 18 + Tailwind", role: "Monochrome Copilot & Trace UI", category: "Frontend" },
];

export const FrontPage: React.FC<FrontPageProps> = ({
  onLaunchChat,
  onOpenIngest,
  onSelectStage,
}) => {
  return (
    <div className="flex-1 overflow-y-auto bg-black text-white">
      <div className="max-w-6xl mx-auto px-4 sm:px-8 py-12 sm:py-16 space-y-20">
        {/* Hero Section */}
        <section className="space-y-8 border-b border-neutral-800 pb-14">
          <div className="max-w-3xl space-y-4">
            <h2 className="text-4xl sm:text-5xl font-bold tracking-tight text-white leading-[1.1]">
              TraceOps
            </h2>
            <p className="text-base sm:text-lg text-neutral-300 leading-relaxed">
              An engineering and incident-response assistant that queries your private runbooks and
              codebases first using Hybrid Search and Cross-Encoder reranking, grades evidence
              sufficiency, and automatically falls back to live web search when internal docs fall
              short.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              onClick={onLaunchChat}
              className="px-5 py-3 rounded-xl bg-white hover:bg-neutral-200 text-black text-sm font-semibold inline-flex items-center gap-2 transition"
            >
              Launch Copilot
              <ArrowRight className="w-4 h-4" />
            </button>
            <button
              onClick={onOpenIngest}
              className="px-5 py-3 rounded-xl bg-black hover:bg-neutral-900 border border-neutral-700 hover:border-white text-white text-sm font-medium inline-flex items-center gap-2 transition"
            >
              <Upload className="w-4 h-4" />
              Ingest Runbooks &amp; Code
            </button>
          </div>
        </section>

        {/* Core Functionalities */}
        <section className="space-y-6">
          <div className="space-y-1">
            <p className="text-xs font-semibold uppercase tracking-wider text-neutral-500">
              Capabilities
            </p>
            <h3 className="text-2xl font-semibold tracking-tight text-white">
              Core Functionalities
            </h3>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {FEATURES.map((feat) => (
              <div
                key={feat.title}
                className="p-5 rounded-2xl bg-neutral-950 border border-neutral-800 hover:border-neutral-600 transition space-y-3"
              >
                <div className="w-9 h-9 rounded-lg bg-black border border-neutral-700 flex items-center justify-center text-white">
                  {feat.icon}
                </div>
                <h4 className="text-sm font-semibold text-white">{feat.title}</h4>
                <p className="text-xs text-neutral-400 leading-relaxed">{feat.description}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Architecture Diagram */}
        <section className="space-y-6">
          <div className="space-y-1">
            <p className="text-xs font-semibold uppercase tracking-wider text-neutral-500">
              System Design
            </p>
            <h3 className="text-2xl font-semibold tracking-tight text-white">
              Architecture Diagram
            </h3>
          </div>

          <div className="p-6 sm:p-8 rounded-2xl bg-neutral-950 border border-neutral-800 space-y-6">
            {/* Top Row: Client -> API -> LangGraph */}
            <div className="grid grid-cols-1 lg:grid-cols-11 gap-4 items-center">
              <button
                type="button"
                onClick={() => onSelectStage("client")}
                className="lg:col-span-3 p-4 rounded-xl bg-black border border-neutral-700 hover:border-white text-left space-y-1.5 transition group"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wide text-neutral-400 group-hover:text-white transition">
                    Client
                  </span>
                  <ArrowRight className="w-3.5 h-3.5 text-neutral-600 group-hover:text-white transition" />
                </div>
                <p className="text-sm font-semibold text-white">React 18 + Vite UI</p>
                <p className="text-[11px] text-neutral-400">
                  Copilot chat, markdown citations &amp; live pipeline steps
                </p>
              </button>

              <div className="hidden lg:flex lg:col-span-1 justify-center text-neutral-500 text-xs">
                ───▶
              </div>

              <button
                type="button"
                onClick={() => onSelectStage("api")}
                className="lg:col-span-3 p-4 rounded-xl bg-black border border-neutral-700 hover:border-white text-left space-y-1.5 transition group"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wide text-neutral-400 group-hover:text-white transition">
                    API
                  </span>
                  <ArrowRight className="w-3.5 h-3.5 text-neutral-600 group-hover:text-white transition" />
                </div>
                <p className="text-sm font-semibold text-white">FastAPI + Uvicorn</p>
                <p className="text-[11px] text-neutral-400">
                  /api/chat/stream, /api/ingest, /api/jobs
                </p>
              </button>

              <div className="hidden lg:flex lg:col-span-1 justify-center text-neutral-500 text-xs">
                ───▶
              </div>

              <button
                type="button"
                onClick={() => onSelectStage("orchestrator")}
                className="lg:col-span-3 p-4 rounded-xl bg-white hover:bg-neutral-200 text-black border border-white text-left space-y-1.5 transition"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wide text-neutral-700">
                    Orchestrator
                  </span>
                  <GitBranch className="w-3.5 h-3.5 text-black" />
                </div>
                <p className="text-sm font-bold">LangGraph StateGraph</p>
                <p className="text-[11px] text-neutral-800">
                  Router → Retrieve → Grade → Rewrite → Tavily → Generate
                </p>
              </button>
            </div>

            {/* Divider */}
            <div className="border-t border-dashed border-neutral-800" />

            {/* Bottom Row: Ingestion + MongoDB + LLM + Tavily */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <button
                type="button"
                onClick={() => onSelectStage("arq_worker")}
                className="p-4 rounded-xl bg-black border border-neutral-800 hover:border-white text-left space-y-1.5 transition group"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-xs font-medium text-neutral-400 group-hover:text-white transition">
                    <Cpu className="w-3.5 h-3.5 text-white" />
                    Ingestion Pipeline
                  </div>
                  <ArrowRight className="w-3.5 h-3.5 text-neutral-600 group-hover:text-white transition" />
                </div>
                <p className="text-sm font-semibold text-white">arq Worker + Redis</p>
                <p className="text-[11px] text-neutral-400">
                  AST / MD / PDF parsing &amp; SHA-256 deduplication
                </p>
              </button>

              <button
                type="button"
                onClick={() => onSelectStage("mongodb_atlas")}
                className="p-4 rounded-xl bg-black border border-neutral-800 hover:border-white text-left space-y-1.5 transition group"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-xs font-medium text-neutral-400 group-hover:text-white transition">
                    <Database className="w-3.5 h-3.5 text-white" />
                    Hybrid Knowledge Store
                  </div>
                  <ArrowRight className="w-3.5 h-3.5 text-neutral-600 group-hover:text-white transition" />
                </div>
                <p className="text-sm font-semibold text-white">MongoDB Atlas</p>
                <p className="text-[11px] text-neutral-400">
                  Vector + BM25 + RRF &amp; MiniLM Cross-Encoder
                </p>
              </button>

              <button
                type="button"
                onClick={() => onSelectStage("groq_llm")}
                className="p-4 rounded-xl bg-black border border-neutral-800 hover:border-white text-left space-y-1.5 transition group"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-xs font-medium text-neutral-400 group-hover:text-white transition">
                    <CheckCircle2 className="w-3.5 h-3.5 text-white" />
                    Reasoning &amp; Grading
                  </div>
                  <ArrowRight className="w-3.5 h-3.5 text-neutral-600 group-hover:text-white transition" />
                </div>
                <p className="text-sm font-semibold text-white">Groq LLM</p>
                <p className="text-[11px] text-neutral-400">
                  Evidence sufficiency grading, rewriting &amp; synthesis
                </p>
              </button>

              <button
                type="button"
                onClick={() => onSelectStage("tavily_search")}
                className="p-4 rounded-xl bg-black border border-neutral-800 hover:border-white text-left space-y-1.5 transition group"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-xs font-medium text-neutral-400 group-hover:text-white transition">
                    <Globe className="w-3.5 h-3.5 text-white" />
                    External Fallback
                  </div>
                  <ArrowRight className="w-3.5 h-3.5 text-neutral-600 group-hover:text-white transition" />
                </div>
                <p className="text-sm font-semibold text-white">Tavily Web Search</p>
                <p className="text-[11px] text-neutral-400">
                  Triggered automatically when KB evidence is insufficient
                </p>
              </button>
            </div>
          </div>
        </section>

        {/* How It Works */}
        <section className="space-y-6">
          <div className="space-y-1">
            <p className="text-xs font-semibold uppercase tracking-wider text-neutral-500">
              Pipeline Flow
            </p>
            <h3 className="text-2xl font-semibold tracking-tight text-white">How It Works</h3>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {WORKFLOW_STEPS.map((item) => (
              <button
                type="button"
                key={item.step}
                onClick={() => onSelectStage(item.id)}
                className="p-5 rounded-2xl bg-black border border-neutral-800 hover:border-white text-left space-y-2.5 transition group"
              >
                <div className="flex items-center justify-between">
                  <span className="inline-block text-xs font-semibold px-2.5 py-0.5 rounded bg-neutral-900 border border-neutral-700 text-white">
                    {item.step}
                  </span>
                  <span className="text-[11px] text-neutral-500 group-hover:text-white inline-flex items-center gap-1 transition">
                    Details <ArrowRight className="w-3 h-3" />
                  </span>
                </div>
                <h4 className="text-sm font-semibold text-white">{item.title}</h4>
                <p className="text-xs text-neutral-400 leading-relaxed">{item.detail}</p>
              </button>
            ))}
          </div>
        </section>

        {/* Tools Used */}
        <section className="space-y-6 pb-6">
          <div className="space-y-1">
            <p className="text-xs font-semibold uppercase tracking-wider text-neutral-500">
              Stack
            </p>
            <h3 className="text-2xl font-semibold tracking-tight text-white">Tools &amp; Technologies Used</h3>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {TOOLS_STACK.map((tool) => (
              <div
                key={tool.name}
                className="p-4 rounded-xl bg-neutral-950 border border-neutral-800 space-y-1.5"
              >
                <span className="text-[11px] font-medium uppercase tracking-wider text-neutral-500">
                  {tool.category}
                </span>
                <p className="text-sm font-semibold text-white">{tool.name}</p>
                <p className="text-xs text-neutral-400">{tool.role}</p>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
};
