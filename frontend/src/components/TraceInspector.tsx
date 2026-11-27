import React from "react";
import {
  Activity,
  CheckCircle2,
  ChevronRight,
  Clock,
  RefreshCw,
  XCircle,
} from "lucide-react";
import { TraceStep } from "../types";

interface TraceInspectorProps {
  isOpen: boolean;
  onToggle: () => void;
  trace: TraceStep[];
  rewrittenQueries: string[];
}

export const TraceInspector: React.FC<TraceInspectorProps> = ({
  isOpen,
  onToggle,
  trace,
  rewrittenQueries,
}) => {
  if (!isOpen) {
    return null;
  }

  return (
    <aside className="w-80 lg:w-96 border-l border-neutral-800 bg-neutral-950 flex flex-col h-full shrink-0">
      <div className="px-4 py-3.5 border-b border-neutral-800 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Activity className="w-4 h-4 text-white" />
          <h3 className="text-sm font-semibold text-white">Execution Pipeline</h3>
        </div>
        <button
          onClick={onToggle}
          className="p-1 rounded-lg text-neutral-400 hover:text-white hover:bg-neutral-900 transition"
          title="Collapse Pipeline Panel"
        >
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {rewrittenQueries.length > 0 && (
          <div className="p-3 rounded-xl bg-black border border-neutral-700 space-y-1.5">
            <div className="flex items-center gap-1.5 text-xs font-medium text-white">
              <RefreshCw className="w-3.5 h-3.5" />
              Rewritten Web Queries
            </div>
            <ul className="space-y-1 text-xs text-neutral-300">
              {rewrittenQueries.map((q, idx) => (
                <li
                  key={idx}
                  className="font-mono text-[11px] bg-neutral-950 border border-neutral-800 px-2 py-1 rounded"
                >
                  {idx + 1}. {q}
                </li>
              ))}
            </ul>
          </div>
        )}

        {trace.length === 0 ? (
          <div className="text-xs text-neutral-500 text-center py-10">
            Send a query to inspect live LangGraph node transitions, evidence grades, and latencies.
          </div>
        ) : (
          <div className="space-y-2.5">
            {trace.map((step, idx) => {
              const sufficient = step.details?.sufficient;
              return (
                <div
                  key={`${step.node}-${idx}`}
                  className="p-3 rounded-xl bg-black border border-neutral-800 space-y-2"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      {sufficient === false ? (
                        <XCircle className="w-4 h-4 text-neutral-500" />
                      ) : (
                        <CheckCircle2 className="w-4 h-4 text-white" />
                      )}
                      <span className="text-xs font-semibold font-mono text-white">
                        {step.node}
                      </span>
                    </div>
                    <span className="inline-flex items-center gap-1 text-[11px] text-neutral-400 font-mono">
                      <Clock className="w-3 h-3" />
                      {step.latency_ms.toFixed(1)} ms
                    </span>
                  </div>

                  {Object.keys(step.details || {}).length > 0 && (
                    <pre className="text-[11px] text-neutral-400 bg-neutral-950 border border-neutral-900 p-2 rounded-lg overflow-x-auto whitespace-pre-wrap break-words">
                      {JSON.stringify(step.details, null, 2)}
                    </pre>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </aside>
  );
};
