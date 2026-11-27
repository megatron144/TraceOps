import hashlib
from dataclasses import dataclass
from typing import Any, Dict, List

from app.core.config import get_settings
from app.ingestion.parsers import ParsedSection


@dataclass
class DocumentChunk:
    """Chunk ready for deduplication, embedding, and MongoDB storage."""

    text: str
    title: str
    source: str
    chunk_index: int
    content_hash: str
    metadata: Dict[str, Any]


def compute_sha256(text: str, source: str) -> str:
    """Compute deterministic SHA-256 hash of normalized chunk content and source."""
    normalized = " ".join(text.split())
    payload = f"{source}::{normalized}".encode("utf-8")
    return hashlib.sha256(payload).hexdigest()


def chunk_sections(
    sections: List[ParsedSection],
    source: str,
    chunk_size: int | None = None,
    chunk_overlap: int | None = None,
) -> List[DocumentChunk]:
    """Split parsed sections into bounded, overlapping chunks with SHA-256 hashes."""
    settings = get_settings()
    max_chars = chunk_size or settings.chunk_size
    overlap = chunk_overlap if chunk_overlap is not None else settings.chunk_overlap

    chunks: List[DocumentChunk] = []
    global_idx = 0

    for section in sections:
        text = section.content.strip()
        if not text:
            continue

        if len(text) <= max_chars:
            chunks.append(
                DocumentChunk(
                    text=text,
                    title=section.title,
                    source=source,
                    chunk_index=global_idx,
                    content_hash=compute_sha256(text, source),
                    metadata=section.metadata,
                )
            )
            global_idx += 1
            continue

        start = 0
        while start < len(text):
            end = min(start + max_chars, len(text))
            if end < len(text):
                newline_pos = text.rfind("\n", start + max_chars // 2, end)
                space_pos = text.rfind(" ", start + max_chars // 2, end)
                split_pos = max(newline_pos, space_pos)
                if split_pos > start:
                    end = split_pos

            slice_text = text[start:end].strip()
            if slice_text:
                chunks.append(
                    DocumentChunk(
                        text=slice_text,
                        title=section.title,
                        source=source,
                        chunk_index=global_idx,
                        content_hash=compute_sha256(slice_text, source),
                        metadata=section.metadata,
                    )
                )
                global_idx += 1

            if end >= len(text):
                break
            start = max(end - overlap, start + 1)

    return chunks

