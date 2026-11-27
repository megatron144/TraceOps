# OpsGraph — Incident Response & Operational Runbook

**Owner:** Platform Reliability Engineering (SRE)  
**Last Updated:** 2026-10-14  
**Severity SLA:** SEV-1 (15m ack / 1h mitigation), SEV-2 (30m ack / 4h mitigation)

---

## 1. Redis Connection Exhaustion & Eviction Storms

### Symptoms
- `READONLY You can't write against a read only replica` or `ERR max number of clients reached`.
- API p99 latency spikes > 2,500ms on session lookup and rate-limiter middleware.
- `redis_connected_clients` exceeds `8,500` (soft limit `10,000`).

### Triage & Immediate Mitigation
1. Check active client list and idle connections:
   ```bash
   redis-cli -h $REDIS_HOST INFO clients
   redis-cli -h $REDIS_HOST CLIENT LIST | awk '{print $2}' | cut -d= -f2 | cut -d: -f1 | sort | uniq -c | sort -rn | head -n 10
   ```
2. If a single pod deployment is leaking connections, scale down the offending canary or restart the deployment:
   ```bash
   kubectl rollout restart deployment/opsgraph-api -n prod-core
   ```
3. Temporarily raise `tcp-keepalive` to `60` and enforce `timeout 300` for idle clients if connection churn persists.
4. **Never** run `FLUSHALL` or `FLUSHDB` in production; if cache pressure triggers OOM (`used_memory > maxmemory`), verify `maxmemory-policy` is set to `allkeys-lru` for cache clusters and `noeviction` for BullMQ/queue clusters.

---

## 2. BullMQ / Async Worker Queue Backlogs

### Symptoms
- Ingestion jobs stuck in `queued` or `active` state for > 5 minutes.
- `bullmq:ingest:wait` list length exceeds `5,000`.
- Worker pods logging `Lock renewal failed for job` or `SIGTERM` during large PDF parsing.

### Root Cause & Resolution
- **Stalled Jobs:** Usually caused by OOMKills when parsing > 50MB PDFs or unchunked AST trees.
- **Mitigation:**
  1. Inspect worker memory usage: `kubectl top pods -n prod-workers -l app=opsgraph-worker`.
  2. Scale worker replicas horizontally:
     ```bash
     kubectl scale deployment/opsgraph-worker --replicas=8 -n prod-workers
     ```
  3. Drain dead-letter jobs (`failed` set) after fixing payload limits:
     ```bash
     python -m app.ingestion.cli --retry-failed --limit 100
     ```
  4. Ensure `ARQ_MAX_JOBS=10` and `ARQ_JOB_TIMEOUT=300` so heavy embedding batches do not block health checks.

---

## 3. Upstream API Timeouts & Gateway 504s

### Symptoms
- Ingress NGINX returning `504 Gateway Time-out` on `/api/chat/stream` or `/api/v1/triage`.
- Groq LLM or Tavily upstream calls hanging past `30s`.

### Mitigation Steps
1. Verify circuit breaker state in `/api/health` (`llm_circuit`, `tavily_circuit`).
2. Confirm NGINX ingress annotations for SSE streaming are intact:
   - `nginx.ingress.kubernetes.io/proxy-read-timeout: "180"`
   - `nginx.ingress.kubernetes.io/proxy-buffering: "off"`
3. If Groq latency degrades (> 10s TTFT), toggle fallback model via ConfigMap:
   ```bash
   kubectl set env deployment/opsgraph-api GROQ_MODEL=llama-3.1-8b-instant -n prod-core
   ```
4. If MongoDB Atlas hybrid search `$rankFusion` / `$vectorSearch` exceeds `1500ms`, check Atlas M30+ CPU utilization and ensure `numCandidates` is capped at `100` (`limit * 10`).

---

## 4. Production Rollback Procedures

### Fast Rollback (Kubernetes)
1. Identify the last healthy revision:
   ```bash
   kubectl rollout history deployment/opsgraph-api -n prod-core
   ```
2. Execute immediate rollback:
   ```bash
   kubectl rollout undo deployment/opsgraph-api -n prod-core
   kubectl rollout status deployment/opsgraph-api -n prod-core --timeout=120s
   ```
3. Verify `/api/health` returns `200 OK` with `"status": "healthy"` and run synthetic smoke check:
   ```bash
   curl -sS https://opsgraph.internal/api/health | jq .
   ```

### Database Index Rollback
- Vector and Atlas Search indexes are versioned in `infra/atlas/indexes/`. Never drop `vector_index` in-place during peak traffic; create `vector_index_v2`, wait for `READY`, swap `MONGODB_VECTOR_INDEX`, then delete the old index.

