from fastapi.testclient import TestClient

from app.db.mongo import _build_source_clause, mongo_manager
from app.db.redis_client import RedisManager
from app.main import app


def test_build_source_clause_handles_single_list_and_empty():
    assert _build_source_clause(None) is None
    assert _build_source_clause("") is None
    assert _build_source_clause([]) is None
    assert _build_source_clause("report.pdf") == {"source": "report.pdf"}
    assert _build_source_clause(["report.pdf"]) == {"source": "report.pdf"}
    assert _build_source_clause(["a.pdf", "b.pdf"]) == {"source": {"$in": ["a.pdf", "b.pdf"]}}


def test_redis_cache_key_normalizes_source_filter_lists():
    k_all = RedisManager.build_cache_key("hello", None)
    k_empty = RedisManager.build_cache_key("hello", [])
    k_ab = RedisManager.build_cache_key("hello", ["a.pdf", "b.pdf"])
    k_ba = RedisManager.build_cache_key("hello", ["b.pdf", "a.pdf"])
    k_single = RedisManager.build_cache_key("hello", ["a.pdf"])
    k_single_str = RedisManager.build_cache_key("hello", "a.pdf")

    assert k_all == k_empty
    assert k_ab == k_ba
    assert k_single == k_single_str
    assert k_ab != k_all
    assert k_ab != k_single


def test_documents_endpoints(monkeypatch):
    async def fake_list_documents():
        return [
            {
                "source": "internship_report.pdf",
                "title": "Internship Report",
                "chunk_count": 3,
                "updated_at": None,
            }
        ]

    async def fake_get_document_content(source: str):
        if source != "internship_report.pdf":
            return None
        return {
            "source": "internship_report.pdf",
            "title": "Internship Report",
            "chunk_count": 2,
            "chunks": [
                {"chunk_index": 0, "text": "Page 1 content.", "metadata": {"page": 1}},
                {"chunk_index": 1, "text": "Page 2 content.", "metadata": {"page": 2}},
            ],
            "full_text": "Page 1 content.\n\nPage 2 content.",
        }

    async def fake_get_raw_document(source: str):
        if source != "internship_report.pdf":
            return None
        return {
            "source": "internship_report.pdf",
            "content_type": "application/pdf",
            "data": b"%PDF-1.4 fake",
        }

    monkeypatch.setattr(mongo_manager, "list_documents", fake_list_documents)
    monkeypatch.setattr(mongo_manager, "get_document_content", fake_get_document_content)
    monkeypatch.setattr(mongo_manager, "get_raw_document", fake_get_raw_document)

    client = TestClient(app)

    list_res = client.get("/api/documents")
    assert list_res.status_code == 200
    assert list_res.json()[0]["source"] == "internship_report.pdf"

    doc_res = client.get("/api/documents/internship_report.pdf/content")
    assert doc_res.status_code == 200
    body = doc_res.json()
    assert body["chunk_count"] == 2
    assert "Page 2 content." in body["full_text"]

    raw_res = client.get("/api/documents/internship_report.pdf/raw")
    assert raw_res.status_code == 200
    assert raw_res.headers["content-type"] == "application/pdf"
    assert raw_res.content == b"%PDF-1.4 fake"

    missing_res = client.get("/api/documents/missing.pdf/content")
    assert missing_res.status_code == 404
