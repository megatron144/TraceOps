import React, { useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  Bot,
  Database,
  ExternalLink,
  Globe,
  Layers,
  Send,
  ShieldAlert,
  Sparkles,
  User,
  Zap,
} from "lucide-react";
import { ChatMessage, SourceMode } from "../types";

interface ChatWindowProps {
  messages: ChatMessage[];
  isStreaming: boolean;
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
  onSend,
  onSelectTrace,
}) => {
  const [input, setInput] = useState("");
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
                              {cit.url && (
                                <a
                                  href={cit.url}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-1 text-[11px] text-white hover:underline"
                                >
                                  Open link <ExternalLink className="w-3 h-3" />
                                </a>
                              )}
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

      {/* Input */}
      <div className="border-t border-neutral-800 bg-black p-4">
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
