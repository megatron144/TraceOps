import React from "react";
import { ArrowLeft, ArrowRight, CheckCircle2, Play, Zap } from "lucide-react";
import { ARCH_ORDER, STAGE_ORDER, STAGES } from "../data/stages";

interface StageDetailPageProps {
  stageId: string;
  onBack: () => void;
  onSelectStage: (id: string) => void;
  onTryPrompt: (prompt: string) => void;
}

export const StageDetailPage: React.FC<StageDetailPageProps> = ({
  stageId,
  onBack,
  onSelectStage,
  onTryPrompt,
}) => {
  const stage = STAGES[stageId] || STAGES.tavily;
  const isArchPage = (ARCH_ORDER as readonly string[]).includes(stage.id);
  const navOrder = isArchPage ? ARCH_ORDER : STAGE_ORDER;

  return (
    <div className="flex-1 overflow-y-auto bg-black text-white">
      <div className="max-w-5xl mx-auto px-4 sm:px-8 py-10 sm:py-14 space-y-12">
        {/* Top Navigation */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-neutral-800 pb-6">
          <button
            onClick={onBack}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-neutral-950 hover:bg-neutral-900 border border-neutral-800 hover:border-white text-xs font-medium text-white transition"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to Overview
          </button>

          <div className="flex flex-wrap items-center gap-1.5">
            {navOrder.map((id) => {
              const item = STAGES[id];
              const active = id === stage.id;
              return (
                <button
                  key={id}
                  onClick={() => onSelectStage(id)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition ${
                    active
                      ? "bg-white text-black border-white"
                      : "bg-neutral-950 text-neutral-400 border-neutral-800 hover:text-white hover:border-neutral-600"
                  }`}
                >
                  {isArchPage ? item.title : `${item.stepNumber}. ${item.title}`}
                </button>
              );
            })}
          </div>
        </div>

        {/* Stage Header */}
        <section className="space-y-4">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-neutral-950 border border-neutral-700 text-xs font-semibold text-white">
            <span>{isArchPage ? stage.stepNumber : `Stage ${stage.stepNumber}`}</span>
            <span className="text-neutral-500">·</span>
            <span className="text-neutral-300 font-normal">{stage.subtitle}</span>
          </div>

          <h2 className="text-3xl sm:text-4xl font-bold tracking-tight text-white">
            {stage.title}
          </h2>
          <p className="text-base text-neutral-300 leading-relaxed max-w-3xl">{stage.summary}</p>
        </section>

        {/* Technical Specs */}
        <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {stage.technicalSpecs.map((spec) => (
            <div
              key={spec.label}
              className="p-4 rounded-xl bg-neutral-950 border border-neutral-800 space-y-1"
            >
              <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">
                {spec.label}
              </p>
              <p className="text-xs font-medium text-white leading-snug">{spec.value}</p>
            </div>
          ))}
        </section>

        {/* How It Works + Trigger Conditions */}
        <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="p-6 rounded-2xl bg-neutral-950 border border-neutral-800 space-y-4">
            <h3 className="text-base font-semibold text-white">How This Stage Works</h3>
            <ul className="space-y-3">
              {stage.howItWorks.map((item, idx) => (
                <li key={idx} className="flex items-start gap-3 text-xs text-neutral-300 leading-relaxed">
                  <span className="w-5 h-5 rounded-md bg-black border border-neutral-700 text-white font-semibold flex items-center justify-center shrink-0 mt-0.5">
                    {idx + 1}
                  </span>
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="p-6 rounded-2xl bg-neutral-950 border border-neutral-800 space-y-4">
            <div className="flex items-center gap-2">
              <Zap className="w-4 h-4 text-white" />
              <h3 className="text-base font-semibold text-white">When It Is Triggered</h3>
            </div>
            <ul className="space-y-3">
              {stage.triggerConditions.map((cond, idx) => (
                <li key={idx} className="flex items-start gap-2.5 text-xs text-neutral-300 leading-relaxed">
                  <CheckCircle2 className="w-4 h-4 text-white shrink-0 mt-0.5" />
                  <span>{cond}</span>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* Trigger Examples */}
        <section className="space-y-4 pb-6">
          <div className="space-y-1">
            <p className="text-xs font-semibold uppercase tracking-wider text-neutral-500">
              Interactive Examples
            </p>
            <h3 className="text-xl font-semibold text-white">
              Queries That Trigger {stage.title}
            </h3>
          </div>

          <div className="grid grid-cols-1 gap-4">
            {stage.examples.map((ex, idx) => (
              <div
                key={idx}
                className="p-5 rounded-2xl bg-neutral-950 border border-neutral-800 hover:border-neutral-600 transition flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="space-y-2 max-w-2xl">
                  <p className="text-sm font-semibold text-white">&ldquo;{ex.prompt}&rdquo;</p>
                  <p className="text-xs text-neutral-400">
                    <span className="text-neutral-200 font-medium">Why it triggers:</span>{" "}
                    {ex.reason}
                  </p>
                  <p className="text-xs text-neutral-400">
                    <span className="text-neutral-200 font-medium">Result:</span> {ex.outcome}
                  </p>
                </div>

                <button
                  onClick={() => onTryPrompt(ex.prompt)}
                  className="px-4 py-2.5 rounded-xl bg-white hover:bg-neutral-200 text-black text-xs font-semibold inline-flex items-center gap-2 shrink-0 self-start sm:self-center transition"
                >
                  <Play className="w-3.5 h-3.5" />
                  Try in Copilot
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
};
