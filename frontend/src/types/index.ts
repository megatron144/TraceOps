export type SourceMode = "KB" | "WEB" | "HYBRID" | "DIRECT" | "ABSTAIN";

export interface Citation {
  id: string;
  title: string;
  source: string;
  origin: "kb" | "web";
  url?: string | null;
  score?: number | null;
  snippet: string;
}

export interface TraceStep {
  node: string;
  status: "started" | "completed" | "skipped" | "error";
  latency_ms: number;
  details: Record<string, unknown>;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  sourceMode?: SourceMode;
  citations?: Citation[];
  trace?: TraceStep[];
  rewrittenQueries?: string[];
  cached?: boolean;
  latencyMs?: number;
  isStreaming?: boolean;
}

export interface JobStatus {
  job_id: string;
  filename: string;
  status: "queued" | "processing" | "completed" | "failed";
  chunks_total: number;
  chunks_inserted: number;
  chunks_skipped_dedup: number;
  error?: string | null;
  updated_at?: string | null;
}

export interface HealthStatus {
  status: "healthy" | "degraded";
  mongodb: "connected" | "disconnected";
  redis: "connected" | "disconnected";
  groq_configured: boolean;
  tavily_configured: boolean;
  embedding_provider: string;
}

export interface DocumentSummary {
  source: string;
  title: string;
  chunk_count: number;
  updated_at?: string | null;
}

export interface DocumentChunkItem {
  chunk_index: number;
  text: string;
  metadata: Record<string, unknown>;
}

export interface DocumentContent {
  source: string;
  title: string;
  chunk_count: number;
  has_raw?: boolean;
  content_type?: string | null;
  chunks: DocumentChunkItem[];
  full_text: string;
}

export interface UserProfile {
  id: string;
  email: string;
  name: string;
}

export interface AuthResponse {
  access_token: string;
  token_type: string;
  user: UserProfile;
}


