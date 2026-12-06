# TraceOps — Hybrid Agentic RAG & Incident Triage Copilot

TraceOps is a production-ready engineering and incident-response assistant that queries private technical documents and codebases first using **Hybrid Search (MongoDB Atlas Vector + BM25 via Reciprocal Rank Fusion)** and **Cross-Encoder reranking**, verifies evidence sufficiency with an LLM grader, and automatically falls back to **Tavily live web search** with query rewriting when internal docs are insufficient.

---

## Key Capabilities

- **Private User Accounts & JWT Isolation**: Built-in email/password registration and login (`HS256` JWT + `scrypt` hashing). Every uploaded document, chunk, raw file, and Redis cache entry is scoped to `user_id` so users only view and query their own docs (guests can still use live Web Search).
- **Multi-Document Scope & Native "As-Is" Viewer**: Target specific files or all docs in the `Docs` selector, and inspect original PDFs (native `<iframe>`), rendered Markdown, or code/text files directly in the viewer modal without losing chat state.
- **3-Day Auto-Cleanup & Manual Deletion**: MongoDB TTL indexes on `last_accessed_at` automatically remove unused documents after 3 days of inactivity (`DOCUMENT_TTL_DAYS=3`, refreshed on query or view), and users can delete any document at will (`DELETE /api/documents/{source}`).
- **Self-Correcting Hybrid RAG**: Combines dense Vector Search + Atlas BM25 via Reciprocal Rank Fusion (RRF), Cross-Encoder reranking, LLM evidence grading, and automatic query rewriting + Tavily web fallback.
- **Render Free Tier (512 MB RAM) Ready**: Supports disabling local PyTorch models (`ENABLE_LOCAL_MODELS=false` + `EMBEDDING_PROVIDER=openai`), split `requirements.txt` / `requirements-dev.txt`, and single-service `backend/start.sh` (`arq` + `uvicorn`).

---

## Architecture

```text
┌────────────────────┐      SSE (/api/chat/stream)      ┌──────────────────────────────┐
│  React 18 + Vite   │ ◄──────────────────────────────► │       FastAPI + Uvicorn      │
│  Auth + Docs + UI  │      JWT Bearer Auth             │  /api/auth, /api/documents   │
└────────────────────┘                                  └──────────────┬───────────────┘
                                                                       │
                                                                       ▼
┌────────────────────┐      arq Worker                  ┌──────────────────────────────┐
│  Ingest Pipeline   │ ◄────(Redis Queue)─────────────► │     LangGraph StateGraph     │
│  AST / MD / PDF    │                                  │  Router -> Retrieve -> Grade │
│  SHA-256 + Raw DB  │                                  │  -> Rewrite -> Tavily -> Gen │
└─────────┬──────────┘                                  └──────┬───────────────┬───────┘
          │                                                    │               │
          ▼                                                    ▼               ▼
┌──────────────────────────────────────────┐          ┌──────────────┐  ┌─────────────┐
│   MongoDB Atlas (Vector + BM25 + RRF)    │          │  Groq LLM    │  │   Tavily    │
│   + 3-Day TTL + Cross-Encoder Reranker   │          │  gpt-oss-20b │  │ Web Search  │
└──────────────────────────────────────────┘          └──────────────┘  └─────────────┘
```

---

## Quick Start

### 1. Environment Setup
```bash
cp .env.example .env
# Fill in GROQ_API_KEY, TAVILY_API_KEY, MONGODB_URI, and JWT_SECRET_KEY
```

### 2. Run Full Stack with Docker Compose
```bash
docker compose up --build
```
- **Frontend (TraceOps UI):** `http://localhost:3000`
- **API:** `http://localhost:8000` (Swagger docs at `http://localhost:8000/docs`)

### 3. Local Development (Without Docker)
**Backend:**
```bash
cd backend
python -m venv .venv && source .venv/bin/activate
pip install -r requirements-dev.txt
uvicorn app.main:app --reload --port 8000
```
**Worker (separate terminal):**
```bash
cd backend && source .venv/bin/activate
arq app.ingestion.worker.WorkerSettings
```
**Frontend:**
```bash
cd frontend
npm install
npm run dev
```

---

## MongoDB Atlas Index Setup

Create these two indexes on your `opsgraph.knowledge_chunks` collection in MongoDB Atlas:

1. **Vector Search Index (`vector_index`):**
*(Use `numDimensions: 1536` if using OpenAI `text-embedding-3-small`, or `384` for `all-MiniLM-L6-v2`.)*
```json
{
  "fields": [
    {
      "type": "vector",
      "path": "embedding",
      "numDimensions": 384,
      "similarity": "cosine"
    },
    {
      "type": "filter",
      "path": "user_id"
    },
    {
      "type": "filter",
      "path": "source"
    }
  ]
}
```

2. **Atlas Search Text Index (`text_index`):**
```json
{
  "mappings": {
    "dynamic": false,
    "fields": {
      "text": { "type": "string" },
      "title": { "type": "string" },
      "source": { "type": "string" }
    }
  }
}
```

---

## Testing & Evaluation

### Unit Tests (Pytest)
```bash
cd backend
.venv/bin/python3 -m pytest tests/ -v
```

### RAGAS Benchmark
```bash
cd backend
python eval/benchmark.py --dataset eval/sample_dataset.json
```

---

## CI/CD & Self-Hosted Deployment

TraceOps uses separate GitHub Actions workflows for continuous integration and continuous deployment:

1. **CI (`.github/workflows/ci.yml`)** — runs on `push` and `pull_request` to `main`:
   - **`backend-test`** (`ubuntu-latest`): Sets up Python 3.12, lints with `ruff check .`, and runs `pytest tests`.
   - **`frontend-test`** (`ubuntu-latest`): Sets up Node.js 20, runs `npm ci`, optional lint, and `npm run build`.
   - **`build-and-push`** (`ubuntu-24.04-arm`, `main` pushes only): Builds native `linux/arm64` images for `backend` and `frontend` (no QEMU emulation) and pushes `:latest` and `:<commit-sha>` tags to Docker Hub.

2. **CD (`.github/workflows/cd.yml`)** — runs on `self-hosted` after `TraceOps CI` completes successfully on `main` (or manually via `workflow_dispatch`):
   - Ensures `.env` exists (falls back to `.env.example` if missing).
   - Pulls the latest images and restarts the stack with `docker compose pull && docker compose up -d`.

### Required GitHub Repository Configuration
- **Variables:** `DOCKERHUB_USERNAME`
- **Secrets:** `DOCKERHUB_TOKEN`

### Verification
Verify that `traceops-redis`, `traceops-api`, `traceops-worker`, and `traceops-frontend` are running (`docker compose ps`), then open `http://<HOST_IP>:3000` in your browser.
