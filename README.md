# TraceOps — Hybrid Agentic RAG & Incident Triage Copilot

TraceOps is a production-ready engineering and incident-response assistant that queries private technical documents and codebases first using **Hybrid Search (MongoDB Atlas Vector + BM25 via Reciprocal Rank Fusion)** and **Cross-Encoder reranking**, verifies evidence sufficiency with an LLM grader, and automatically falls back to **Tavily live web search** with query rewriting when internal docs are insufficient.

---

## Architecture

```text
┌────────────────────┐      SSE (/api/chat/stream)      ┌──────────────────────────────┐
│  React 18 + Vite   │ ◄──────────────────────────────► │       FastAPI + Uvicorn      │
│  Chat + Trace UI   │                                  └──────────────┬───────────────┘
└────────────────────┘                                                 │
                                                                       ▼
┌────────────────────┐      arq Worker                  ┌──────────────────────────────┐
│  Ingest Pipeline   │ ◄────(Redis Queue)─────────────► │     LangGraph StateGraph     │
│  AST / MD / PDF    │                                  │  Router -> Retrieve -> Grade │
│  SHA-256 Dedup     │                                  │  -> Rewrite -> Tavily -> Gen │
└─────────┬──────────┘                                  └──────┬───────────────┬───────┘
          │                                                    │               │
          ▼                                                    ▼               ▼
┌──────────────────────────────────────────┐          ┌──────────────┐  ┌─────────────┐
│   MongoDB Atlas (Vector + BM25 + RRF)    │          │  Groq LLM    │  │   Tavily    │
│   + Cross-Encoder (ms-marco-MiniLM-L-6)  │          │  gpt-oss-20b │  │ Web Search  │
└──────────────────────────────────────────┘          └──────────────┘  └─────────────┘
```

---

## Quick Start

### 1. Environment Setup
```bash
cp .env.example .env
# Fill in GROQ_API_KEY, TAVILY_API_KEY, and MONGODB_URI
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
pip install -r requirements.txt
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
pytest -v
```

### RAGAS Benchmark
```bash
cd backend
python eval/benchmark.py --dataset eval/sample_dataset.json
```

