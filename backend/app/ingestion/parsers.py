import ast
import io
import re
from dataclasses import dataclass, field
from pathlib import Path
from typing import Dict, List

from pypdf import PdfReader


@dataclass
class ParsedSection:
    """Logical section extracted from a document or source file."""

    title: str
    content: str
    metadata: Dict[str, str] = field(default_factory=dict)


def parse_document(filename: str, content_bytes: bytes) -> List[ParsedSection]:
    """Dispatch document parsing by file extension."""
    ext = Path(filename).suffix.lower()
    if ext == ".pdf":
        return _parse_pdf(filename, content_bytes)
    text = content_bytes.decode("utf-8", errors="replace")
    if ext in {".md", ".markdown"}:
        return _parse_markdown(filename, text)
    if ext == ".py":
        return _parse_python_ast(filename, text)
    if ext in {".js", ".jsx", ".ts", ".tsx"}:
        return _parse_js_ts(filename, text)
    return [ParsedSection(title=filename, content=text.strip(), metadata={"type": "text"})]


def _parse_pdf(filename: str, content_bytes: bytes) -> List[ParsedSection]:
    reader = PdfReader(io.BytesIO(content_bytes))
    sections: List[ParsedSection] = []
    for page_num, page in enumerate(reader.pages, start=1):
        extracted = (page.extract_text() or "").strip()
        if extracted:
            sections.append(
                ParsedSection(
                    title=f"{filename} (Page {page_num})",
                    content=extracted,
                    metadata={"type": "pdf", "page": str(page_num)},
                )
            )
    return sections


def _parse_markdown(filename: str, text: str) -> List[ParsedSection]:
    """Split Markdown by H1/H2/H3 headers while preserving hierarchy in titles."""
    header_pattern = re.compile(r"^(#{1,3})\s+(.+)$", re.MULTILINE)
    matches = list(header_pattern.finditer(text))
    if not matches:
        return [ParsedSection(title=filename, content=text.strip(), metadata={"type": "markdown"})]

    sections: List[ParsedSection] = []
    if matches[0].start() > 0:
        preamble = text[: matches[0].start()].strip()
        if preamble:
            sections.append(
                ParsedSection(title=f"{filename} :: Intro", content=preamble, metadata={"type": "markdown"})
            )

    for idx, match in enumerate(matches):
        start = match.start()
        end = matches[idx + 1].start() if idx + 1 < len(matches) else len(text)
        heading = match.group(2).strip()
        body = text[start:end].strip()
        if body:
            sections.append(
                ParsedSection(
                    title=f"{filename} :: {heading}",
                    content=body,
                    metadata={"type": "markdown", "heading": heading},
                )
            )
    return sections


def _parse_python_ast(filename: str, text: str) -> List[ParsedSection]:
    """Extract Python classes and top-level functions using AST line spans."""
    try:
        tree = ast.parse(text)
    except SyntaxError:
        return [ParsedSection(title=filename, content=text.strip(), metadata={"type": "python"})]

    lines = text.splitlines()
    sections: List[ParsedSection] = []
    covered_lines: set[int] = set()

    for node in tree.body:
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
            start = node.lineno - 1
            end = node.end_lineno or node.lineno
            snippet = "\n".join(lines[start:end]).strip()
            covered_lines.update(range(start, end))
            kind = "class" if isinstance(node, ast.ClassDef) else "function"
            sections.append(
                ParsedSection(
                    title=f"{filename} :: {kind} {node.name}",
                    content=snippet,
                    metadata={"type": "python", "symbol": node.name, "kind": kind},
                )
            )

    module_lines = [line for idx, line in enumerate(lines) if idx not in covered_lines]
    module_text = "\n".join(module_lines).strip()
    if module_text:
        sections.insert(
            0,
            ParsedSection(
                title=f"{filename} :: module",
                content=module_text,
                metadata={"type": "python", "kind": "module"},
            ),
        )
    return sections


def _parse_js_ts(filename: str, text: str) -> List[ParsedSection]:
    """Structure-aware splitter for JS/TS functions, classes, and exported blocks."""
    boundary = re.compile(
        r"^(?:export\s+)?(?:async\s+)?(?:function|class|interface|type|const\s+\w+\s*=\s*(?:async\s+)?\()",
        re.MULTILINE,
    )
    matches = list(boundary.finditer(text))
    if not matches:
        return [ParsedSection(title=filename, content=text.strip(), metadata={"type": "js_ts"})]

    sections: List[ParsedSection] = []
    if matches[0].start() > 0:
        header = text[: matches[0].start()].strip()
        if header:
            sections.append(
                ParsedSection(title=f"{filename} :: imports", content=header, metadata={"type": "js_ts"})
            )

    for idx, match in enumerate(matches):
        start = match.start()
        end = matches[idx + 1].start() if idx + 1 < len(matches) else len(text)
        block = text[start:end].strip()
        first_line = block.splitlines()[0][:60]
        if block:
            sections.append(
                ParsedSection(
                    title=f"{filename} :: {first_line}",
                    content=block,
                    metadata={"type": "js_ts"},
                )
            )
    return sections

