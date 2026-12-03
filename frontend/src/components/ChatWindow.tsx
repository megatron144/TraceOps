import React, { useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  Bot,
  Check,
  ChevronDown,
  Database,
  ExternalLink,
  Eye,
  FileText,
  Globe,
  Layers,
  RefreshCw,
  Send,
  ShieldAlert,
  Sparkles,
  Trash2,
  User,
  X,
  Zap,
} from "lucide-react";
import { ChatMessage, DocumentSummary, SourceMode } from "../types";

interface ChatWindowProps {
  messages: ChatMessage[];
  isStreaming: boolean;
  documents: DocumentSummary[];
  selectedSources: string[];
  onToggleSource: (source: string) => void;
  onClearSources: () => void;
  onRefreshDocuments: () => void;
  onViewDocument: (source: string) => void;
  onDeleteDocument: (source: string) => Promise<void> | void;
  onSend: (query: string) => void;
  onSelectTrace: (msg: ChatMessage) => void;
}

const SOURCE_BADGE: Record<
  SourceMode,
  { label: string; className: string; icon: React.ReactNode }
> = {
  KB: {
    label: "KB",
    className: "bg-white text-black border-white",
    icon: <Database className="w-3 h-3" />,
  },
  WEB: {
    label: "WEB",
    className: "bg-neutral-900 text-white border-white/40",
    icon: <Globe className="w-3 h-3" />,
  },
  HYBRID: {
    label: "HYBRID",
    className: "bg-neutral-200 text-black border-neutral-300",
    icon: <Layers className="w-3 h-3" />,
  },
  DIRECT: {
    label: "DIRECT",
    className: "bg-neutral-800 text-neutral-200 border-neutral-600",
    icon: <Sparkles className="w-3 h-3" />,
  },
  ABSTAIN: {
    label: "ABSTAIN",
    className: "bg-black text-neutral-300 border-neutral-600 border-dashed",
    icon: <ShieldAlert className="w-3 h-3" />,
  },
};

const QUICK_PROMPTS = [
  "How do I mitigate Redis connection exhaustion in production?",
  "What NGINX annotations are needed for /api/chat/stream SSE?",
  "How do we drain BullMQ/arq worker queue backlogs?",
  "What is the latest stable FastAPI release and Python support?",
];

export const ChatWindow: React.FC<ChatWindowProps> = ({
  messages,
  isStreaming,
  documents,
  selectedSources,
  onToggleSource,
  onClearSources,
  onRefreshDocuments,
  onViewDocument,
  onDeleteDocument,
  onSend,
  onSelectTrace,
}) => {
  const [input, setInput] = useState("");
  const [docsOpen, setDocsOpen] = useState(false);
  const [deletingSource, setDeletingSource] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || isStreaming) return;
    onSend(trimmed);
    setInput("");
  };

  return (
    <div className="flex flex-col h-full bg-black text-white">
      {/* Messages */}
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-6 space-y-6">
        {messages.length === 0 ? (
          <div className="max-w-2xl mx-auto mt-12 text-center space-y-6">
            <div className="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-white p-1.5 border border-white/20">
              <img src="/logo.png" alt="TraceOps" className="w-full h-full object-contain" />
            </div>
            <div>
              <h2 className="text-xl font-semibold tracking-tight text-white">
                TraceOps Incident &amp; Engineering Copilot
              </h2>
              <p className="text-sm text-neutral-400 mt-2 leading-relaxed">
                Queries private runbooks &amp; codebases via Atlas Hybrid RRF + Cross-Encoder
                reranking first, grades evidence sufficiency, and falls back to Tavily web search
                automatically.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-left">
              {QUICK_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  onClick={() => onSend(prompt)}
                  className="p-3.5 rounded-xl bg-neutral-950 hover:bg-neutral-900 border border-neutral-800 hover:border-white/40 text-xs text-neutral-300 hover:text-white transition text-left"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((msg) => (
            <div
              key={msg.id}
              className={`max-w-3xl mx-auto flex gap-3.5 ${
                msg.role === "user" ? "justify-end" : "justify-start"
              }`}
            >
              {msg.role === "assistant" && (
                <div className="w-8 h-8 rounded-lg bg-neutral-950 border border-neutral-700 flex items-center justify-center shrink-0 mt-0.5 text-white">
                  <Bot className="w-4 h-4" />
                </div>
              )}

              <div
                className={`rounded-2xl px-4 py-3 max-w-[85%] ${
                  msg.role === "user"
                    ? "bg-white text-black font-medium"
                    : "bg-neutral-950 border border-neutral-800 text-neutral-200 w-full"
                }`}
              >
                {msg.role === "user" ? (
                  <p className="text-sm whitespace-pre-wrap">{msg.content}</p>
                ) : (
                  <div className="space-y-3">
                    {/* Metadata bar */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-neutral-800">
                      <div className="flex items-center gap-2">
                        {msg.sourceMode && (
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium border ${
                              SOURCE_BADGE[msg.sourceMode].className
                            }`}
                          >
                            {SOURCE_BADGE[msg.sourceMode].icon}
                            {SOURCE_BADGE[msg.sourceMode].label}
                          </span>
                        )}
                        {msg.cached && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] bg-neutral-900 text-neutral-200 border border-neutral-700">
                            <Zap className="w-3 h-3" /> Cached
                          </span>
                        )}
                        {msg.latencyMs !== undefined && (
                          <span className="text-[11px] text-neutral-500 font-mono">
                            {msg.latencyMs.toFixed(0)} ms
                          </span>
                        )}
                      </div>
                      {msg.trace && msg.trace.length > 0 && (
                        <button
                          onClick={() => onSelectTrace(msg)}
                          className="text-[11px] text-neutral-400 hover:text-white underline underline-offset-4 transition"
                        >
                          View Steps ({msg.trace.length})
                        </button>
                      )}
                    </div>

                    {/* Markdown content */}
                    <div className="prose prose-invert prose-sm max-w-none prose-pre:bg-black prose-pre:border prose-pre:border-neutral-800 prose-code:text-white prose-a:text-white overflow-x-auto [&_table]:w-full [&_table]:border-collapse [&_table]:my-3 [&_th]:border [&_th]:border-neutral-700 [&_th]:bg-neutral-900 [&_th]:px-3 [&_th]:py-1.5 [&_th]:text-left [&_th]:text-xs [&_td]:border [&_td]:border-neutral-800 [&_td]:px-3 [&_td]:py-1.5 [&_td]:text-xs">
                      {msg.content ? (
                        <ReactMarkdown remarkPlugins={[remarkGfm]}>{msg.content}</ReactMarkdown>
                      ) : (
                        <span className="inline-flex items-center gap-2 text-xs text-neutral-400">
                          <span className="w-2 h-2 rounded-full bg-white animate-pulse" />
                          Executing LangGraph pipeline...
                        </span>
                      )}
                    </div>

                    {/* Citations */}
                    {msg.citations && msg.citations.length > 0 && (
                      <div className="pt-2 border-t border-neutral-800">
                        <p className="text-[11px] font-medium uppercase tracking-wider text-neutral-400 mb-2">
                          Verified Sources
                        </p>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {msg.citations.map((cit) => (
                            <div
                              key={cit.id}
                              className="p-2.5 rounded-lg bg-black border border-neutral-800 text-xs space-y-1"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-medium text-white truncate">
                                  [{cit.id}] {cit.title}
                                </span>
                                <span
                                  className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border ${
                                    cit.origin === "kb"
                                      ? "bg-white text-black border-white"
                                      : "bg-neutral-900 text-neutral-200 border-neutral-700"
                                  }`}
                                >
                                  {cit.origin.toUpperCase()}
                                </span>
                              </div>
                              <p className="text-[11px] text-neutral-400 line-clamp-2">
                                {cit.snippet}
                              </p>
                              {cit.url ? (
                                <a
                                  href={cit.url}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-1 text-[11px] text-white hover:underline"
                                >
                                  Open link <ExternalLink className="w-3 h-3" />
                                </a>
                              ) : cit.origin === "kb" && cit.source ? (
                                <button
                                  type="button"
                                  onClick={() => onViewDocument(cit.source)}
                                  className="inline-flex items-center gap-1 text-[11px] text-neutral-300 hover:text-white hover:underline"
                                >
                                  <Eye className="w-3 h-3" /> View full doc
                                </button>
                              ) : null}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {msg.role === "user" && (
                <div className="w-8 h-8 rounded-lg bg-neutral-900 border border-neutral-700 flex items-center justify-center shrink-0 mt-0.5 text-white">
                  <User className="w-4 h-4" />
                </div>
              )}
            </div>
          ))
        )}
        <div ref={endRef} />
      </div>

      {/* Input + Document Scope Selector */}
      <div className="border-t border-neutral-800 bg-black p-4 space-y-2.5">
        <div className="max-w-3xl mx-auto relative">
          {docsOpen && (
            <div className="mb-2 rounded-xl bg-neutral-950 border border-neutral-800 shadow-2xl overflow-hidden">
              <div className="px-3.5 py-2.5 border-b border-neutral-800 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <FileText className="w-3.5 h-3.5 text-neutral-300" />
                  <span className="text-xs font-medium text-white">
                    Select Documents to Evaluate
                  </span>
                  <span className="text-[11px] text-neutral-500">
                    ({selectedSources.length === 0 ? "All active" : `${selectedSources.length} selected`})
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  {selectedSources.length > 0 && (
                    <button
                      type="button"
                      onClick={onClearSources}
                      className="px-2 py-1 rounded-md text-[11px] text-neutral-300 hover:text-white hover:bg-neutral-900 transition"
                    >
                      Use All
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onRefreshDocuments}
                    className="p-1 rounded-md text-neutral-400 hover:text-white hover:bg-neutral-900 transition"
                    title="Refresh document list"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setDocsOpen(false)}
                    className="p-1 rounded-md text-neutral-400 hover:text-white hover:bg-neutral-900 transition"
                    title="Close selector"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="max-h-52 overflow-y-auto divide-y divide-neutral-900">
                {documents.length === 0 ? (
                  <div className="px-4 py-4 text-xs text-neutral-500">
                    No ingested documents found in the knowledge base yet.
                  </div>
                ) : (
                  documents.map((doc) => {
                    const checked = selectedSources.includes(doc.source);
                    return (
                      <div
                        key={doc.source}
                        className="px-3.5 py-2 flex items-center justify-between gap-3 hover:bg-neutral-900/60 transition"
                      >
                        <button
                          type="button"
                          onClick={() => onToggleSource(doc.source)}
                          className="flex items-center gap-2.5 min-w-0 flex-1 text-left"
                        >
                          <span
                            className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 transition ${
                              checked
                                ? "bg-white border-white text-black"
                                : "border-neutral-700 bg-black"
                            }`}
                          >
                            {checked && <Check className="w-3 h-3" />}
                          </span>
                          <span className="text-xs text-neutral-200 truncate">{doc.source}</span>
                          <span className="text-[10px] text-neutral-500 shrink-0">
                            {doc.chunk_count} chunks
                          </span>
                        </button>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => onViewDocument(doc.source)}
                            className="px-2 py-1 rounded-md border border-neutral-800 hover:border-neutral-600 text-[11px] text-neutral-300 hover:text-white inline-flex items-center gap-1 transition"
                            title={`View full ${doc.source}`}
                          >
                            <Eye className="w-3 h-3" />
                            View
                          </button>
                          <button
                            type="button"
                            disabled={deletingSource === doc.source}
                            onClick={async () => {
                              setDeletingSource(doc.source);
                              try {
                                await onDeleteDocument(doc.source);
                              } finally {
                                setDeletingSource(null);
                              }
                            }}
                            className="p-1.5 rounded-md border border-neutral-800 hover:border-red-800 text-neutral-400 hover:text-red-400 disabled:opacity-40 transition"
                            title={`Delete ${doc.source}`}
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-1.5 mb-2">
            <button
              type="button"
              onClick={() => {
                if (!docsOpen) onRefreshDocuments();
                setDocsOpen((o) => !o);
              }}
              className={`px-2.5 py-1 rounded-lg border text-xs inline-flex items-center gap-1.5 transition ${
                selectedSources.length > 0
                  ? "bg-white text-black border-white font-medium"
                  : "bg-neutral-950 text-neutral-300 border-neutral-800 hover:border-neutral-600 hover:text-white"
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              <span>
                {selectedSources.length === 0
                  ? `Docs: All (${documents.length})`
                  : `Docs: ${selectedSources.length} selected`}
              </span>
              <ChevronDown className={`w-3 h-3 transition ${docsOpen ? "rotate-180" : ""}`} />
            </button>

            {selectedSources.map((src) => (
              <span
                key={src}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-neutral-900 border border-neutral-700 text-[11px] text-neutral-200 max-w-[200px]"
              >
                <button
                  type="button"
                  onClick={() => onViewDocument(src)}
                  className="truncate hover:underline"
                  title={`View ${src}`}
                >
                  {src}
                </button>
                <button
                  type="button"
                  onClick={() => onToggleSource(src)}
                  className="text-neutral-400 hover:text-white shrink-0"
                  title={`Remove ${src}`}
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            ))}
          </div>
        </div>

        <form onSubmit={handleSubmit} className="max-w-3xl mx-auto flex gap-2">
          <div className="flex-1 flex items-center gap-2.5 rounded-xl bg-neutral-950 border border-neutral-800 focus-within:border-white px-3 py-2 transition">
            <img
              src="/logo.png"
              alt="TraceOps"
              className="w-6 h-6 rounded-md bg-white p-0.5 object-contain shrink-0"
            />
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask about an incident, runbook, architecture spec, or live CVE..."
              disabled={isStreaming}
              className="flex-1 bg-transparent py-1 text-sm text-white placeholder-neutral-500 focus:outline-none disabled:opacity-50"
            />
          </div>
          <button
            type="submit"
            disabled={isStreaming || !input.trim()}
            className="px-4 py-3 rounded-xl bg-white hover:bg-neutral-200 disabled:opacity-40 text-black text-sm font-semibold inline-flex items-center gap-2 transition"
          >
            <Send className="w-4 h-4" />
            <span className="hidden sm:inline">Send</span>
          </button>
        </form>
      </div>
    </div>
  );
};
