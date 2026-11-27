"""
Standalone RAGAS evaluation benchmark for OpsGraph.
Computes faithfulness, context_precision, and p95 latency over eval/sample_dataset.json.

Usage:
    cd backend
    python eval/benchmark.py --dataset eval/sample_dataset.json
"""

import argparse
import asyncio
import json
import math
import time
from pathlib import Path
from typing import Any, Dict, List

from datasets import Dataset
from ragas import evaluate
from ragas.metrics import context_precision, faithfulness

from app.core.config import get_settings
from app.db.mongo import mongo_manager
from app.rag.graph import run_rag_pipeline
from app.rag.nodes import get_llm


def percentile(values: List[float], pct: float) -> float:
    if not values:
        return 0.0
    sorted_vals = sorted(values)
    idx = math.ceil((pct / 100.0) * len(sorted_vals)) - 1
    return sorted_vals[max(0, min(idx, len(sorted_vals) - 1))]


async def run_benchmark(dataset_path: Path) -> Dict[str, Any]:
    with dataset_path.open("r", encoding="utf-8") as f:
        samples = json.load(f)

    await mongo_manager.connect()

    questions: List[str] = []
    answers: List[str] = []
    contexts: List[List[str]] = []
    ground_truths: List[str] = []
    latencies_ms: List[float] = []
    mode_matches = 0

    for item in samples:
        q = item["question"]
        start = time.perf_counter()
        state = await run_rag_pipeline(q)
        elapsed_ms = (time.perf_counter() - start) * 1000
        latencies_ms.append(elapsed_ms)

        questions.append(q)
        answers.append(state.get("answer", ""))
        ctx = [c.get("snippet", "") for c in state.get("citations", [])] or [""]
        contexts.append(ctx)
        ground_truths.append(item["ground_truth"])

        if state.get("source_mode") == item.get("expected_source_mode"):
            mode_matches += 1

        print(
            f"[{item['id']}] mode={state.get('source_mode')} "
            f"(expected={item.get('expected_source_mode')}) latency={elapsed_ms:.1f}ms"
        )

    await mongo_manager.close()

    ragas_dataset = Dataset.from_dict(
        {
            "question": questions,
            "answer": answers,
            "contexts": contexts,
            "ground_truth": ground_truths,
        }
    )

    settings = get_settings()
    eval_result = evaluate(
        dataset=ragas_dataset,
        metrics=[faithfulness, context_precision],
        llm=get_llm(temperature=0.0) if settings.groq_api_key else None,
    )

    summary = {
        "total_samples": len(samples),
        "routing_accuracy": round(mode_matches / max(len(samples), 1), 3),
        "p50_latency_ms": round(percentile(latencies_ms, 50), 2),
        "p95_latency_ms": round(percentile(latencies_ms, 95), 2),
        "ragas_scores": eval_result.to_pandas().mean(numeric_only=True).to_dict(),
    }
    print("\n=== OpsGraph Benchmark Summary ===")
    print(json.dumps(summary, indent=2))
    return summary


def main() -> None:
    parser = argparse.ArgumentParser(description="Run OpsGraph RAGAS benchmark")
    parser.add_argument(
        "--dataset",
        type=Path,
        default=Path(__file__).parent / "sample_dataset.json",
        help="Path to evaluation JSON dataset",
    )
    args = parser.parse_args()
    asyncio.run(run_benchmark(args.dataset))


if __name__ == "__main__":
    main()

