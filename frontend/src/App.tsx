import React, { useCallback, useEffect, useState } from "react";
import { MessageSquare, Upload } from "lucide-react";
import { ChatWindow } from "./components/ChatWindow";
import { DocumentViewerModal } from "./components/DocumentViewerModal";
import { FrontPage } from "./components/FrontPage";
import { IngestModal } from "./components/IngestModal";
import { StageDetailPage } from "./components/StageDetailPage";
import { TraceInspector } from "./components/TraceInspector";
import { ChatMessage, DocumentSummary, TraceStep } from "./types";

const API_BASE = import.meta.env.VITE_API_BASE_URL || "";

type ActiveView = "frontpage" | "stage" | "chat";

export const App: React.FC = () => {
  const [activeView, setActiveView] = useState<ActiveView>("frontpage");
  const [selectedStageId, setSelectedStageId] = useState<string>("tavily");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [isStreaming, setIsStreaming] = useState(false);
  const [traceOpen, setTraceOpen] = useState(true);
  const [activeTrace, setActiveTrace] = useState<TraceStep[]>([]);
  const [activeRewrites, setActiveRewrites] = useState<string[]>([]);
  const [ingestOpen, setIngestOpen] = useState(false);
  const [documents, setDocuments] = useState<DocumentSummary[]>([]);
  const [selectedSources, setSelectedSources] = useState<string[]>([]);
  const [viewingSource, setViewingSource] = useState<string | null>(null);

  const fetchDocuments = useCallback(async () => {
    try {
      const res = await fetch(`${API_BASE}/api/documents`);
      if (!res.ok) return;
      const data = (await res.json()) as DocumentSummary[];
      setDocuments(data);
    } catch {
      // Keep existing list on transient network error
    }
  }, []);

  useEffect(() => {
    fetchDocuments();
  }, [fetchDocuments]);

  const handleToggleSource = (source: string) => {
    setSelectedSources((prev) =>
      prev.includes(source) ? prev.filter((s) => s !== source) : [...prev, source]
    );
  };

  const handleSend = async (query: string) => {
    const userMsg: ChatMessage = {
      id: `user-${Date.now()}`,
      role: "user",
      content: query,
    };
    const assistantId = `assistant-${Date.now()}`;
    const assistantMsg: ChatMessage = {
      id: assistantId,
      role: "assistant",
      content: "",
      trace: [],
      rewrittenQueries: [],
      isStreaming: true,
    };

    setMessages((prev) => [...prev, userMsg, assistantMsg]);
    setActiveTrace([]);
    setActiveRewrites([]);
    setIsStreaming(true);

    try {
      const history = messages
        .filter((m) => m.content && !m.isStreaming)
        .slice(-6)
        .map((m) => ({ role: m.role, content: m.content }));

      const response = await fetch(`${API_BASE}/api/chat/stream`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          query,
          history,
          source_filter: selectedSources.length > 0 ? selectedSources : null,
        }),
      });

      if (!response.ok || !response.body) {
        throw new Error(`HTTP ${response.status}: Failed to stream response`);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let currentEvent = "message";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const lines = buffer.split("\n");
        buffer = lines.pop() || "";

        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line) {
            currentEvent = "message";
            continue;
          }
          if (line.startsWith("event:")) {
            currentEvent = line.slice(6).trim();
            continue;
          }
          if (line.startsWith("data:")) {
            const dataStr = line.slice(5).trim();
            if (!dataStr) continue;
            const payload = JSON.parse(dataStr);

            if (currentEvent === "trace") {
              const step = payload as TraceStep;
              setActiveTrace((prev) => [...prev, step]);
              if (step.node === "query_rewriter" && step.details?.rewritten_query) {
                setActiveRewrites((prev) => [...prev, String(step.details.rewritten_query)]);
              }
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantId ? { ...m, trace: [...(m.trace || []), step] } : m
                )
              );
            } else if (currentEvent === "token") {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantId
                    ? { ...m, content: m.content + (payload.token || "") }
                    : m
                )
              );
            } else if (currentEvent === "done") {
              setActiveTrace(payload.trace || []);
              setActiveRewrites(payload.rewritten_queries || []);
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantId
                    ? {
                        ...m,
                        content: payload.answer || m.content,
                        sourceMode: payload.source_mode,
                        citations: payload.citations || [],
                        trace: payload.trace || m.trace,
                        rewrittenQueries: payload.rewritten_queries || [],
                        cached: payload.cached,
                        latencyMs: payload.latency_ms,
                        isStreaming: false,
                      }
                    : m
                )
              );
            } else if (currentEvent === "error") {
              throw new Error(payload.message || "Streaming error");
            }
          }
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Request failed";
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantId
            ? { ...m, content: `**Error:** ${msg}`, sourceMode: "ABSTAIN", isStreaming: false }
            : m
        )
      );
    } finally {
      setIsStreaming(false);
    }
  };

  return (
    <div className="h-screen flex flex-col bg-black text-white">
      {/* Header */}
      <header className="h-14 px-4 sm:px-6 border-b border-neutral-800 flex items-center justify-between bg-black shrink-0">
        <button
          onClick={() => setActiveView("frontpage")}
          className="flex items-center gap-3 text-left group"
        >
          <img
            src="/logo.png"
            alt="TraceOps Logo"
            className="w-8 h-8 rounded-lg bg-white p-0.5 object-contain"
          />
          <div>
            <h1 className="text-sm font-semibold leading-none text-white group-hover:underline underline-offset-4">
              TraceOps
            </h1>
          </div>
        </button>

        <div className="flex items-center gap-2">
          <nav className="flex items-center bg-neutral-950 border border-neutral-800 rounded-lg p-0.5">
            <button
              onClick={() => setActiveView("frontpage")}
              className={`px-3 py-1 rounded-md text-xs font-medium transition ${
                activeView === "frontpage" || activeView === "stage"
                  ? "bg-white text-black"
                  : "text-neutral-400 hover:text-white"
              }`}
            >
              Overview
            </button>
            <button
              onClick={() => setActiveView("chat")}
              className={`px-3 py-1 rounded-md text-xs font-medium inline-flex items-center gap-1.5 transition ${
                activeView === "chat"
                  ? "bg-white text-black"
                  : "text-neutral-400 hover:text-white"
              }`}
            >
              <MessageSquare className="w-3 h-3" />
              Copilot
            </button>
          </nav>

          <button
            onClick={() => setIngestOpen(true)}
            className="px-3 py-1.5 rounded-lg bg-neutral-950 hover:bg-neutral-900 border border-neutral-800 hover:border-neutral-600 text-xs font-medium text-white inline-flex items-center gap-1.5 transition"
          >
            <Upload className="w-3.5 h-3.5 text-white" />
            <span className="hidden sm:inline">Ingest Docs</span>
          </button>
        </div>
      </header>

      {/* Main Content */}
      {activeView === "frontpage" ? (
        <FrontPage
          onLaunchChat={() => setActiveView("chat")}
          onOpenIngest={() => setIngestOpen(true)}
          onSelectStage={(stageId) => {
            setSelectedStageId(stageId);
            setActiveView("stage");
          }}
        />
      ) : activeView === "stage" ? (
        <StageDetailPage
          stageId={selectedStageId}
          onBack={() => setActiveView("frontpage")}
          onSelectStage={(stageId) => setSelectedStageId(stageId)}
          onTryPrompt={(prompt) => {
            setActiveView("chat");
            handleSend(prompt);
          }}
        />
      ) : (
        <div className="flex-1 flex min-h-0">
          <main className="flex-1 min-w-0">
            <ChatWindow
              messages={messages}
              isStreaming={isStreaming}
              documents={documents}
              selectedSources={selectedSources}
              onToggleSource={handleToggleSource}
              onClearSources={() => setSelectedSources([])}
              onRefreshDocuments={fetchDocuments}
              onViewDocument={(src) => setViewingSource(src)}
              onSend={handleSend}
              onSelectTrace={(msg) => {
                setActiveTrace(msg.trace || []);
                setActiveRewrites(msg.rewrittenQueries || []);
                setTraceOpen(true);
              }}
            />
          </main>

          <TraceInspector
            isOpen={traceOpen}
            onToggle={() => setTraceOpen((o) => !o)}
            trace={activeTrace}
            rewrittenQueries={activeRewrites}
          />
        </div>
      )}

      <IngestModal
        isOpen={ingestOpen}
        onClose={() => {
          setIngestOpen(false);
          fetchDocuments();
        }}
        apiBaseUrl={API_BASE}
      />
      <DocumentViewerModal
        source={viewingSource}
        apiBaseUrl={API_BASE}
        isSelected={viewingSource ? selectedSources.includes(viewingSource) : false}
        onToggleSelect={handleToggleSource}
        onClose={() => setViewingSource(null)}
      />
    </div>
  );
};

export default App;
