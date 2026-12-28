"use client";

import { useState } from "react";
import { motion } from "framer-motion";
import {
  CheckCircle2,
  FileText,
  FastForward,
  GitBranch,
  Layers,
  MessageSquare,
  Pause,
  Play,
  Plus,
  Scale,
  Send,
  ShieldAlert,
  Square,
  Sparkles,
  User,
} from "lucide-react";
import { DEBATE_PHASES, RUBRIC_WEIGHTS } from "@/lib/constants";
import type { DebateMessage, DebateSession, MessageStance } from "@/lib/types";
import { formatCurrency, formatTokens } from "@/lib/utils";
import { AgentNetwork } from "./agent-network";
import { FinalReport } from "./final-report";
import { SafeMarkdown } from "./ui/markdown";

type TabId =
  | "discussion"
  | "network"
  | "individual"
  | "evidence"
  | "evaluation"
  | "final";

const STANCE_BADGES: Record<MessageStance, { label: string; className: string }> = {
  agree: { label: "Agrees", className: "bg-[#10B981]/15 text-[#10B981]" },
  disagree: { label: "Disagrees", className: "bg-[#F43F5E]/15 text-[#F43F5E]" },
  info: { label: "Insight", className: "bg-[#38BDF8]/15 text-[#38BDF8]" },
  improve: { label: "Improvement", className: "bg-[#8B5CF6]/15 text-[#8B5CF6]" },
  verify: { label: "Verification", className: "bg-[#F59E0B]/15 text-[#F59E0B]" },
  neutral: { label: "Note", className: "bg-white/10 text-[#94A3B8]" },
};

export function DebateRoom({
  debate,
  onControl,
  onReviewAgain,
  reviewing,
}: {
  debate: DebateSession;
  onControl: (
    action: string,
    extra?: { instruction?: string; agentSlug?: string }
  ) => Promise<void>;
  onReviewAgain: () => void;
  reviewing: boolean;
}) {
  const [tab, setTab] = useState<TabId>("discussion");
  const [instruction, setInstruction] = useState("");
  const [targetAgent, setTargetAgent] = useState<string>("");
  const [sending, setSending] = useState(false);

  const currentPhaseIdx = DEBATE_PHASES.findIndex((p) => p.id === debate.currentPhase);
  const isRunning = debate.status === "running" || debate.status === "pending";
  const isPaused = debate.status === "paused";

  const handleSendInstruction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!instruction.trim()) return;
    setSending(true);
    try {
      if (targetAgent) {
        await onControl("ask_agent", {
          agentSlug: targetAgent,
          instruction: instruction.trim(),
        });
      } else {
        await onControl("add_instruction", { instruction: instruction.trim() });
      }
      setInstruction("");
    } finally {
      setSending(false);
    }
  };

  const tabs: Array<{ id: TabId; label: string; icon: React.ReactNode; badge?: number }> = [
    {
      id: "discussion",
      label: "Live Discussion",
      icon: <MessageSquare className="h-3.5 w-3.5" />,
      badge: debate.messages.length,
    },
    { id: "network", label: "Agent Network", icon: <GitBranch className="h-3.5 w-3.5" /> },
    { id: "individual", label: "Individual Answers", icon: <Layers className="h-3.5 w-3.5" /> },
    {
      id: "evidence",
      label: "Evidence",
      icon: <FileText className="h-3.5 w-3.5" />,
      badge: debate.citations.length,
    },
    {
      id: "evaluation",
      label: "Evaluation",
      icon: <Scale className="h-3.5 w-3.5" />,
      badge: debate.evaluations.length,
    },
    {
      id: "final",
      label: "Final Answer",
      icon: <Sparkles className="h-3.5 w-3.5" />,
    },
  ];

  // Auto-group messages by agent for Individual Answers tab
  const byAgent = debate.agents.map((entry) => ({
    entry,
    messages: debate.messages.filter((m) => m.agentKey === entry.agent.slug),
  }));

  return (
    <div className="space-y-4">
      {/* Task Header & Demo Banner */}
      <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-[#8B5CF6]/15 px-2.5 py-0.5 text-[11px] font-medium text-[#A78BFA] uppercase tracking-wide">
                {debate.mode} mode
              </span>
              <span
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium capitalize ${
                  debate.status === "completed"
                    ? "bg-[#10B981]/15 text-[#10B981]"
                    : debate.status === "running"
                    ? "bg-[#22D3EE]/15 text-[#22D3EE]"
                    : debate.status === "paused"
                    ? "bg-[#F59E0B]/15 text-[#F59E0B]"
                    : debate.status === "failed" || debate.status === "stopped"
                    ? "bg-[#F43F5E]/15 text-[#F43F5E]"
                    : "bg-white/10 text-[var(--muted)]"
                }`}
              >
                {debate.status}
              </span>
              {debate.isDemoMode && (
                <span className="inline-flex items-center gap-1 rounded-full bg-[#F59E0B]/15 border border-[#F59E0B]/30 px-2.5 py-0.5 text-[11px] font-medium text-[#F59E0B]">
                  <ShieldAlert className="h-3 w-3" /> Demo Mode (no live API keys configured)
                </span>
              )}
            </div>
            <h1 className="text-base font-semibold text-[var(--text)]">{debate.taskPrompt}</h1>
          </div>

          {/* Controls */}
          <div className="flex flex-wrap items-center gap-1.5">
            {isRunning && (
              <button
                onClick={() => onControl("pause")}
                className="inline-flex items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--bg)] hover:bg-[var(--card-hover)] px-2.5 py-1.5 text-xs font-medium"
              >
                <Pause className="h-3.5 w-3.5 text-[#F59E0B]" /> Pause
              </button>
            )}
            {isPaused && (
              <button
                onClick={() => onControl("resume")}
                className="inline-flex items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--bg)] hover:bg-[var(--card-hover)] px-2.5 py-1.5 text-xs font-medium"
              >
                <Play className="h-3.5 w-3.5 text-[#10B981]" /> Resume
              </button>
            )}
            {(isRunning || isPaused) && (
              <>
                <button
                  onClick={() => onControl("stop")}
                  className="inline-flex items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--bg)] hover:bg-[var(--card-hover)] px-2.5 py-1.5 text-xs font-medium text-[#F43F5E]"
                >
                  <Square className="h-3 w-3 fill-current" /> Stop
                </button>
                <button
                  onClick={() => onControl("force_final")}
                  className="inline-flex items-center gap-1 rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] px-2.5 py-1.5 text-xs font-medium text-white"
                >
                  <FastForward className="h-3.5 w-3.5" /> Final Answer Now
                </button>
              </>
            )}
            <button
              onClick={() => onControl("extend_round")}
              className="inline-flex items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--bg)] hover:bg-[var(--card-hover)] px-2.5 py-1.5 text-xs font-medium"
            >
              <Plus className="h-3.5 w-3.5" /> Round ({debate.maxRounds})
            </button>
          </div>
        </div>

        {/* 7-Phase Progress Tracker */}
        <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-1.5">
          {DEBATE_PHASES.map((phase, idx) => {
            const done =
              debate.status === "completed" || idx < currentPhaseIdx;
            const active =
              debate.status !== "completed" && idx === currentPhaseIdx;
            return (
              <div
                key={phase.id}
                className={`rounded-lg border px-2 py-1.5 text-center transition-colors ${
                  active
                    ? "border-[#8B5CF6] bg-[#8B5CF6]/15 text-[var(--text)]"
                    : done
                    ? "border-[#10B981]/30 bg-[#10B981]/10 text-[#10B981]"
                    : "border-[var(--border)] bg-[var(--bg)]/40 text-[var(--muted)]"
                }`}
              >
                <div className="flex items-center justify-center gap-1 text-[10px] font-medium">
                  {done ? (
                    <CheckCircle2 className="h-3 w-3 shrink-0" />
                  ) : active ? (
                    <span className="h-1.5 w-1.5 rounded-full bg-[#22D3EE] animate-ping" />
                  ) : null}
                  <span className="truncate">{phase.shortLabel}</span>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-1 overflow-x-auto pb-1 border-b border-[var(--border)]">
        {tabs.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-2 text-xs font-medium transition-colors ${
              tab === t.id
                ? "bg-[#8B5CF6]/15 text-[#F8FAFC] border border-[#8B5CF6]/40"
                : "text-[var(--muted)] hover:text-[var(--text)] hover:bg-white/5 border border-transparent"
            }`}
          >
            {t.icon}
            {t.label}
            {typeof t.badge === "number" && t.badge > 0 && (
              <span className="rounded-full bg-white/10 px-1.5 py-0.2 text-[10px]">
                {t.badge}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* Tab Content */}
      {tab === "discussion" && (
        <div className="space-y-3">
          {debate.messages.length === 0 ? (
            <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-8 text-center text-sm text-[var(--muted)]">
              Convening the AI Council… agents are preparing their initial analysis.
            </div>
          ) : (
            debate.messages.map((msg) => (
              <MessageCard key={msg.id} msg={msg} />
            ))
          )}

          {/* Live Follow-up / Ask Specific Agent Bar */}
          <form
            onSubmit={handleSendInstruction}
            className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-3 flex flex-col sm:flex-row gap-2"
          >
            <select
              value={targetAgent}
              onChange={(e) => setTargetAgent(e.target.value)}
              className="rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 py-2 text-xs text-[var(--text)] sm:w-44"
            >
              <option value="">All Agents (Instruction)</option>
              {debate.agents.map((a) => (
                <option key={a.agent.slug} value={a.agent.slug}>
                  Ask {a.agent.name}
                </option>
              ))}
            </select>
            <input
              value={instruction}
              onChange={(e) => setInstruction(e.target.value)}
              placeholder={
                targetAgent
                  ? "Ask this specific agent a follow-up question…"
                  : "Add new constraints or steering instructions to the council…"
              }
              className="flex-1 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-xs text-[var(--text)] placeholder:text-[var(--muted)] focus:outline-none focus:border-[#8B5CF6]"
            />
            <button
              type="submit"
              disabled={sending || !instruction.trim()}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] disabled:opacity-50 px-4 py-2 text-xs font-medium text-white"
            >
              <Send className="h-3.5 w-3.5" /> Send
            </button>
          </form>
        </div>
      )}

      {tab === "network" && <AgentNetwork debate={debate} />}

      {tab === "individual" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {byAgent.map(({ entry, messages }) => (
            <div
              key={entry.agent.slug}
              className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-4 flex flex-col gap-3"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <span className="text-xl">{entry.agent.avatar}</span>
                  <div>
                    <div className="text-sm font-semibold">{entry.agent.name}</div>
                    <div className="text-[11px] text-[var(--muted)]">
                      {entry.agent.role} · {entry.agent.model}
                    </div>
                  </div>
                </div>
                <span className="text-[11px] font-mono text-[var(--muted)]">
                  {formatTokens(entry.tokensUsed)} tok
                </span>
              </div>
              {messages.length === 0 ? (
                <p className="text-xs text-[var(--muted)]">No response recorded yet.</p>
              ) : (
                <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
                  {messages.map((m) => (
                    <div
                      key={m.id}
                      className="rounded-lg bg-[var(--bg)]/60 border border-[var(--border)] p-3"
                    >
                      <div className="text-[10px] uppercase tracking-wide text-[var(--muted)] mb-1">
                        {m.phase.replace("_", " ")} · Round {m.roundNumber}
                      </div>
                      <SafeMarkdown content={m.content} className="text-xs" />
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {tab === "evidence" && (
        <div className="space-y-3">
          {debate.citations.length === 0 ? (
            <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-8 text-center text-sm text-[var(--muted)]">
              No external citations or uploaded document chunks attached to this debate yet.
            </div>
          ) : (
            debate.citations.map((cit) => (
              <div
                key={cit.id}
                className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-4 flex items-start justify-between gap-4"
              >
                <div>
                  <div className="text-sm font-medium text-[var(--text)]">
                    {cit.url ? (
                      <a
                        href={cit.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[#22D3EE] hover:underline"
                      >
                        {cit.title}
                      </a>
                    ) : (
                      cit.title
                    )}
                  </div>
                  {cit.snippet && (
                    <p className="text-xs text-[var(--muted)] mt-1">{cit.snippet}</p>
                  )}
                </div>
                <div className="flex flex-col items-end gap-1 shrink-0">
                  <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] capitalize">
                    {cit.sourceType}
                  </span>
                  <span className="rounded-full bg-[#10B981]/15 text-[#10B981] px-2 py-0.5 text-[10px] capitalize">
                    {cit.verificationStatus.replace("_", " ")}
                  </span>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {tab === "evaluation" && (
        <div className="space-y-4">
          <div className="rounded-xl border border-[#F59E0B]/30 bg-[#F59E0B]/10 px-4 py-2.5 text-xs text-[#FCD34D] flex items-center justify-between gap-2">
            <span>
              <strong>AI-generated evaluations</strong> — scores are model judgments against the weighted rubric, not guaranteed objective accuracy.
            </span>
            <span className="font-mono text-[10px] hidden md:inline">
              Acc 30% · Rel 20% · Comp 15% · Feas 15% · Evid 15% · Creat 5%
            </span>
          </div>

          {debate.evaluations.length === 0 ? (
            <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-8 text-center text-sm text-[var(--muted)]">
              Evaluation scores will appear once The Judge completes Phase 6.
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {debate.evaluations.map((ev) => (
                <div
                  key={ev.targetAgentKey}
                  className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-4 space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <div>
                      <h4 className="text-sm font-semibold">{ev.agentName}</h4>
                      <p className="text-xs text-[var(--muted)]">{ev.agentRole}</p>
                    </div>
                    <div className="text-right">
                      <div
                        className="text-2xl font-bold font-mono"
                        style={{ color: ev.agentColor }}
                      >
                        {ev.weightedTotal}
                      </div>
                      <div className="text-[10px] text-[var(--muted)]">Weighted Score</div>
                    </div>
                  </div>

                  <div className="space-y-1.5 text-xs">
                    {[
                      ["Accuracy", ev.accuracy, RUBRIC_WEIGHTS.accuracy],
                      ["Relevance", ev.relevance, RUBRIC_WEIGHTS.relevance],
                      ["Completeness", ev.completeness, RUBRIC_WEIGHTS.completeness],
                      ["Feasibility", ev.feasibility, RUBRIC_WEIGHTS.feasibility],
                      ["Evidence Quality", ev.evidenceQuality, RUBRIC_WEIGHTS.evidenceQuality],
                      ["Creativity", ev.creativity, RUBRIC_WEIGHTS.creativity],
                    ].map(([label, val, w]) => (
                      <div key={String(label)} className="flex items-center gap-2">
                        <span className="w-28 text-[var(--muted)] shrink-0">
                          {label} <span className="opacity-60">({Math.round(Number(w) * 100)}%)</span>
                        </span>
                        <div className="flex-1 h-1.5 rounded-full bg-white/10 overflow-hidden">
                          <div
                            className="h-full rounded-full"
                            style={{
                              width: `${Math.min(100, Number(val))}%`,
                              backgroundColor: ev.agentColor,
                            }}
                          />
                        </div>
                        <span className="w-8 text-right font-mono">{val}</span>
                      </div>
                    ))}
                  </div>

                  <p className="text-xs text-[var(--muted)] border-t border-[var(--border)] pt-2.5">
                    {ev.verdict}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === "final" && (
        <FinalReport
          debate={debate}
          onReviewAgain={onReviewAgain}
          reviewing={reviewing}
        />
      )}
    </div>
  );
}

function MessageCard({ msg }: { msg: DebateMessage }) {
  const badge = STANCE_BADGES[msg.stance] ?? STANCE_BADGES.info;
  return (
    <motion.article
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-4 transition-colors hover:border-[var(--border-strong)]"
      style={{ borderLeftWidth: 3, borderLeftColor: msg.agentColor }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
        <div className="flex items-center gap-2.5">
          <div
            className="h-8 w-8 rounded-full flex items-center justify-center text-base border"
            style={{
              backgroundColor: `${msg.agentColor}18`,
              borderColor: `${msg.agentColor}55`,
            }}
          >
            {msg.agentAvatar || <User className="h-4 w-4" />}
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-sm font-semibold text-[var(--text)]">
                {msg.agentName}
              </span>
              <span
                className="rounded-full px-2 py-0.5 text-[10px] font-medium"
                style={{
                  backgroundColor: `${msg.agentColor}1a`,
                  color: msg.agentColor,
                }}
              >
                {msg.agentRole}
              </span>
              <span className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${badge.className}`}>
                {badge.label}
              </span>
            </div>
            <div className="flex items-center gap-2 text-[11px] text-[var(--muted)] font-mono">
              <span>{msg.provider} / {msg.model}</span>
              <span>·</span>
              <span className="capitalize">{msg.phase.replace("_", " ")}</span>
              {msg.replyToAgentKey && (
                <>
                  <span>·</span>
                  <span>replying to @{msg.replyToAgentKey}</span>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="text-[11px] text-[var(--muted)] font-mono">
          {msg.isStreaming ? (
            <span className="text-[#22D3EE] animate-pulse">Streaming…</span>
          ) : (
            <span>
              {formatTokens(msg.inputTokens + msg.outputTokens)} tok ·{" "}
              {formatCurrency(msg.estimatedCostUsd)}
            </span>
          )}
        </div>
      </div>

      <SafeMarkdown content={msg.content || "…"} />
    </motion.article>
  );
}
