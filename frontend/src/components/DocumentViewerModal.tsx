import React, { useEffect, useMemo, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Check, ExternalLink, FileText, Loader2, Search, Trash2, X } from "lucide-react";
import { DocumentContent } from "../types";

interface DocumentViewerModalProps {
  source: string | null;
  apiBaseUrl: string;
  token: string | null;
  isSelected: boolean;
  onToggleSelect: (source: string) => void;
  onDeleteDocument?: (source: string) => Promise<void> | void;
  onClose: () => void;
}

export const DocumentViewerModal: React.FC<DocumentViewerModalProps> = ({
  source,
  apiBaseUrl,
  token,
  isSelected,
  onToggleSelect,
  onDeleteDocument,
  onClose,
}) => {
  const [doc, setDoc] = useState<DocumentContent | null>(null);
  const [rawText, setRawText] = useState<string | null>(null);
  const [rawBlobUrl, setRawBlobUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<"original" | "chunks">("original");
  const [searchTerm, setSearchTerm] = useState("");

  const isPdf = Boolean(source && source.toLowerCase().endsWith(".pdf"));
  const isMarkdown = Boolean(
    source && (source.toLowerCase().endsWith(".md") || source.toLowerCase().endsWith(".markdown"))
  );

  useEffect(() => {
    if (!source) {
      setDoc(null);
      setRawText(null);
      setRawBlobUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
      setError(null);
      setSearchTerm("");
      setViewMode("original");
      return;
    }

    let cancelled = false;
    let createdBlobUrl: string | null = null;
    setLoading(true);
    setError(null);
    setRawText(null);
    setRawBlobUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    setViewMode("original");

    const authHeaders: HeadersInit = token ? { Authorization: `Bearer ${token}` } : {};

    fetch(`${apiBaseUrl}/api/documents/${encodeURIComponent(source)}/content`, {
      headers: authHeaders,
    })
      .then(async (res) => {
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          throw new Error(data.detail || `Failed to load document (${res.status})`);
        }
        return res.json() as Promise<DocumentContent>;
      })
      .then(async (data) => {
        if (cancelled) return;
        setDoc(data);
        if (data.has_raw) {
          const rawRes = await fetch(
            `${apiBaseUrl}/api/documents/${encodeURIComponent(source)}/raw`,
            { headers: authHeaders }
          );
          if (rawRes.ok && !cancelled) {
            if (source.toLowerCase().endsWith(".pdf")) {
              const blob = await rawRes.blob();
              createdBlobUrl = URL.createObjectURL(blob);
              setRawBlobUrl(createdBlobUrl);
            } else {
              setRawText(await rawRes.text());
            }
          }
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Failed to load document");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
      if (createdBlobUrl) URL.revokeObjectURL(createdBlobUrl);
    };
  }, [source, apiBaseUrl, token]);

  useEffect(() => {
    if (!source) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [source, onClose]);

  const filteredChunks = useMemo(() => {
    if (!doc) return [];
    const q = searchTerm.trim().toLowerCase();
    if (!q) return doc.chunks;
    return doc.chunks.filter((c) => c.text.toLowerCase().includes(q));
  }, [doc, searchTerm]);

  if (!source) return null;

  const displayText = rawText ?? doc?.full_text ?? "";

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-5xl h-[88vh] bg-neutral-950 border border-neutral-800 rounded-2xl shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-neutral-800 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <FileText className="w-5 h-5 text-white shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-white truncate">{source}</h2>
              <p className="text-[11px] text-neutral-400">
                {doc ? `${doc.chunk_count} chunks` : "Loading document..."}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {doc?.has_raw && rawBlobUrl && (
              <a
                href={rawBlobUrl}
                target="_blank"
                rel="noreferrer"
                className="px-2.5 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 border border-neutral-800 hover:border-neutral-600 text-neutral-300 hover:text-white transition"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Open raw
              </a>
            )}
            <button
              onClick={() => onToggleSelect(source)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 border transition ${
                isSelected
                  ? "bg-white text-black border-white"
                  : "bg-black text-neutral-300 border-neutral-700 hover:border-white hover:text-white"
              }`}
            >
              {isSelected && <Check className="w-3.5 h-3.5" />}
              {isSelected ? "Selected for Chat" : "Select for Chat"}
            </button>
            {onDeleteDocument && (
              <button
                onClick={() => onDeleteDocument(source)}
                className="px-2.5 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 border border-neutral-800 hover:border-red-800 text-neutral-300 hover:text-red-400 transition"
                title={`Delete ${source}`}
              >
                <Trash2 className="w-3.5 h-3.5" />
                Delete
              </button>
            )}
            <button
              onClick={onClose}
              className="p-1.5 rounded-lg text-neutral-400 hover:text-white hover:bg-neutral-900 transition"
              title="Close viewer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Toolbar */}
        <div className="px-5 py-2.5 border-b border-neutral-900 flex flex-wrap items-center justify-between gap-3 bg-black/50 shrink-0">
          {viewMode === "chunks" ? (
            <div className="relative flex-1 min-w-[200px] max-w-sm">
              <Search className="w-3.5 h-3.5 text-neutral-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search inside chunks..."
                className="w-full bg-neutral-950 border border-neutral-800 focus:border-neutral-600 rounded-lg pl-8 pr-3 py-1.5 text-xs text-white placeholder-neutral-500 focus:outline-none"
              />
            </div>
          ) : (
            <span className="text-[11px] text-neutral-500">
              {isPdf && doc?.has_raw
                ? "Native PDF preview"
                : isMarkdown
                ? "Rendered Markdown"
                : "Original document"}
            </span>
          )}

          <div className="flex items-center bg-black border border-neutral-800 rounded-lg p-0.5">
            <button
              onClick={() => setViewMode("original")}
              className={`px-2.5 py-1 rounded-md text-xs font-medium transition ${
                viewMode === "original" ? "bg-white text-black" : "text-neutral-400 hover:text-white"
              }`}
            >
              Original
            </button>
            <button
              onClick={() => setViewMode("chunks")}
              className={`px-2.5 py-1 rounded-md text-xs font-medium transition ${
                viewMode === "chunks" ? "bg-white text-black" : "text-neutral-400 hover:text-white"
              }`}
            >
              Chunks ({filteredChunks.length})
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5">
          {loading ? (
            <div className="h-full flex items-center justify-center text-neutral-400 gap-2 text-sm">
              <Loader2 className="w-4 h-4 animate-spin" />
              Loading full document...
            </div>
          ) : error ? (
            <div className="p-4 rounded-xl bg-black border border-neutral-800 text-sm text-neutral-300">
              {error}
            </div>
          ) : !doc ? null : viewMode === "original" ? (
            isPdf && doc.has_raw && rawBlobUrl ? (
              <iframe
                src={rawBlobUrl}
                title={source}
                className="w-full h-full min-h-[60vh] rounded-xl border border-neutral-800 bg-white"
              />
            ) : isMarkdown ? (
              <div className="prose prose-invert prose-sm max-w-none">
                <ReactMarkdown remarkPlugins={[remarkGfm]}>{displayText}</ReactMarkdown>
              </div>
            ) : (
              <div className="space-y-3">
                {isPdf && !doc.has_raw && (
                  <p className="text-xs text-neutral-400 px-3 py-2 rounded-lg bg-black border border-neutral-800">
                    Original PDF binary wasn&apos;t stored for this older upload — showing extracted
                    text. Re-ingest this file to view the original PDF layout.
                  </p>
                )}
                <pre className="whitespace-pre-wrap font-mono text-xs sm:text-sm text-neutral-200 leading-relaxed bg-black border border-neutral-800 rounded-xl p-4">
                  {displayText}
                </pre>
              </div>
            )
          ) : filteredChunks.length === 0 ? (
            <p className="text-sm text-neutral-400">No chunks match &quot;{searchTerm}&quot;.</p>
          ) : (
            <div className="space-y-3">
              {filteredChunks.map((chunk) => {
                const page = chunk.metadata?.page;
                return (
                  <div
                    key={chunk.chunk_index}
                    className="p-4 rounded-xl bg-black border border-neutral-800 space-y-2"
                  >
                    <div className="flex items-center justify-between text-[11px] text-neutral-500">
                      <span className="font-mono">Chunk #{chunk.chunk_index + 1}</span>
                      {page !== undefined && <span>Page {String(page)}</span>}
                    </div>
                    <p className="whitespace-pre-wrap text-sm text-neutral-200 leading-relaxed">
                      {chunk.text}
                    </p>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
