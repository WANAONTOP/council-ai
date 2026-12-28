"use client";

import { useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  FileJson,
  FileText,
  History,
  Printer,
  RefreshCw,
  Share2,
  ShieldAlert,
  XCircle,
} from "lucide-react";
import type { DebateSession } from "@/lib/types";
import { formatCurrency, formatDuration, formatTokens } from "@/lib/utils";
import { SafeMarkdown } from "./ui/markdown";

function buildMarkdownReport(debate: DebateSession): string {
  const fa = debate.finalAnswer;
  if (!fa) return "";
  return [
    `# Council AI — Final Consensus Report`,
    ``,
    `**Task:** ${debate.taskPrompt}`,
    `**Mode:** ${debate.mode} | **Tokens:** ${debate.totalTokens} | **Est. Cost:** ${formatCurrency(debate.estimatedCostUsd)} | **Version:** v${fa.version}`,
    ``,
    `## Executive Summary`,
    fa.executiveSummary,
    ``,
    `## Best Solution`,
    fa.bestSolution,
    ``,
    `## Detailed Explanation`,
    fa.detailedExplanation,
    ``,
    `## Implementation Steps`,
    ...fa.implementationSteps.map((s, i) => `${i + 1}. ${s}`),
    ``,
    `## Supporting Evidence`,
    ...fa.supportingEvidence.map((s) => `- ${s}`),
    ``,
    `## Risks & Limitations`,
    ...fa.risksAndLimitations.map((s) => `- ${s}`),
    ``,
    `## Alternative Solutions`,
    ...fa.alternativeSolutions.map((s) => `- ${s}`),
    ``,
    `## Unresolved Disagreements`,
    ...fa.unresolvedDisagreements.map((s) => `- ${s}`),
    ``,
    `## Final Recommendation`,
    fa.finalRecommendation,
  ].join("\n");
}

function triggerDownload(content: string, filename: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function FinalReport({
  debate,
  onReviewAgain,
  reviewing,
}: {
  debate: DebateSession;
  onReviewAgain: () => void;
  reviewing: boolean;
}) {
  const [copied, setCopied] = useState(false);
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [shareToken, setShareToken] = useState<string | null>(null);
  const [selectedVersion, setSelectedVersion] = useState<number>(
    debate.finalAnswer?.version ?? 1
  );

  const versionObj =
    debate.answerVersions.find((v) => v.versionNumber === selectedVersion) ??
    debate.answerVersions[debate.answerVersions.length - 1];
  const fa = versionObj?.answer ?? debate.finalAnswer;

  if (!fa) {
    return (
      <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-8 text-center text-sm text-[var(--muted)]">
        Final consensus will appear here once The Judge finishes synthesizing all rounds.
      </div>
    );
  }

  const handleCopy = async () => {
    await navigator.clipboard.writeText(buildMarkdownReport(debate));
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleShare = async () => {
    const res = await fetch(`/api/debates/${debate.id}/share`, { method: "POST" });
    if (res.ok) {
      const data = await res.json();
      setShareToken(data.share.token);
      setShareUrl(`${window.location.origin}${data.url}`);
    }
  };

  const handleRevokeShare = async () => {
    if (!shareToken) return;
    await fetch(`/api/debates/${debate.id}/share?token=${encodeURIComponent(shareToken)}`, {
      method: "DELETE",
    });
    setShareUrl(null);
    setShareToken(null);
  };

  return (
    <div className="space-y-5">
      {/* Header & Metrics */}
      <div className="rounded-xl border border-[#8B5CF6]/30 bg-gradient-to-br from-[#8B5CF6]/10 via-[var(--card)] to-[#22D3EE]/5 p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 mb-1.5">
              <span className="inline-flex items-center gap-1 rounded-full bg-[#10B981]/15 px-2.5 py-0.5 text-[11px] font-medium text-[#10B981]">
                <CheckCircle2 className="h-3 w-3" /> Final Consensus · v{fa.version}
              </span>
              {debate.isDemoMode && (
                <span className="rounded-full bg-[#F59E0B]/15 px-2.5 py-0.5 text-[11px] font-medium text-[#F59E0B]">
                  Demo Mode
                </span>
              )}
            </div>
            <h2 className="text-lg font-semibold text-[var(--text)]">
              {debate.title}
            </h2>
          </div>

          <div className="flex flex-wrap gap-2 text-xs">
            <div className="rounded-lg border border-[var(--border)] bg-[var(--bg)]/60 px-3 py-1.5">
              <span className="text-[var(--muted)]">Tokens </span>
              <strong className="font-mono">{formatTokens(debate.totalTokens)}</strong>
            </div>
            <div className="rounded-lg border border-[var(--border)] bg-[var(--bg)]/60 px-3 py-1.5">
              <span className="text-[var(--muted)]">Cost </span>
              <strong className="font-mono">{formatCurrency(debate.estimatedCostUsd)}</strong>
            </div>
            {debate.durationMs ? (
              <div className="rounded-lg border border-[var(--border)] bg-[var(--bg)]/60 px-3 py-1.5">
                <span className="text-[var(--muted)]">Time </span>
                <strong className="font-mono">{formatDuration(debate.durationMs)}</strong>
              </div>
            ) : null}
          </div>
        </div>

        {/* Action Toolbar */}
        <div className="no-print mt-4 flex flex-wrap gap-2 pt-4 border-t border-[var(--border)]">
          <button
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--card)] hover:bg-[var(--card-hover)] px-3 py-1.5 text-xs font-medium"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-[#10B981]" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? "Copied" : "Copy Answer"}
          </button>
          <a
            href={`/api/debates/${debate.id}/export/docx`}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--card)] hover:bg-[var(--card-hover)] px-3 py-1.5 text-xs font-medium"
          >
            <Download className="h-3.5 w-3.5" /> DOCX
          </a>
          <button
            onClick={() =>
              triggerDownload(
                buildMarkdownReport(debate),
                `council-ai-${debate.id}.md`,
                "text/markdown"
              )
            }
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--card)] hover:bg-[var(--card-hover)] px-3 py-1.5 text-xs font-medium"
          >
            <FileText className="h-3.5 w-3.5" /> Markdown
          </button>
          <button
            onClick={() =>
              triggerDownload(
                JSON.stringify(debate, null, 2),
                `council-ai-${debate.id}.json`,
                "application/json"
              )
            }
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--card)] hover:bg-[var(--card-hover)] px-3 py-1.5 text-xs font-medium"
          >
            <FileJson className="h-3.5 w-3.5" /> JSON
          </button>
          <button
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--card)] hover:bg-[var(--card-hover)] px-3 py-1.5 text-xs font-medium"
          >
            <Printer className="h-3.5 w-3.5" /> Print / PDF
          </button>
          <button
            onClick={handleShare}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--card)] hover:bg-[var(--card-hover)] px-3 py-1.5 text-xs font-medium"
          >
            <Share2 className="h-3.5 w-3.5" /> Share Link
          </button>
          <button
            onClick={onReviewAgain}
            disabled={reviewing}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] disabled:opacity-60 px-3 py-1.5 text-xs font-medium text-white ml-auto"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${reviewing ? "animate-spin" : ""}`} />
            {reviewing ? "Reviewing…" : "Review Again"}
          </button>
        </div>

        {shareUrl && (
          <div className="no-print mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#22D3EE]/30 bg-[#22D3EE]/10 px-3 py-2 text-xs">
            <span className="truncate font-mono text-[#22D3EE]">{shareUrl}</span>
            <button
              onClick={handleRevokeShare}
              className="text-[#F43F5E] hover:underline font-medium shrink-0"
            >
              Revoke link
            </button>
          </div>
        )}

        {debate.answerVersions.length > 1 && (
          <div className="no-print mt-3 flex items-center gap-2 text-xs">
            <History className="h-3.5 w-3.5 text-[var(--muted)]" />
            <span className="text-[var(--muted)]">Versions:</span>
            {debate.answerVersions.map((v) => (
              <button
                key={v.versionNumber}
                onClick={() => setSelectedVersion(v.versionNumber)}
                className={`rounded-md px-2 py-0.5 border ${
                  v.versionNumber === fa.version
                    ? "border-[#8B5CF6] bg-[#8B5CF6]/20 text-[#F8FAFC]"
                    : "border-[var(--border)] text-[var(--muted)] hover:text-[var(--text)]"
                }`}
              >
                v{v.versionNumber}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Report Sections */}
      <ReportSection title="Executive Summary">
        <SafeMarkdown content={fa.executiveSummary} />
      </ReportSection>

      <ReportSection title="Best Solution">
        <SafeMarkdown content={fa.bestSolution} />
      </ReportSection>

      <ReportSection title="Detailed Explanation">
        <SafeMarkdown content={fa.detailedExplanation} />
      </ReportSection>

      {fa.implementationSteps.length > 0 && (
        <ReportSection title="Implementation Steps">
          <ol className="list-decimal pl-5 space-y-1.5 text-sm">
            {fa.implementationSteps.map((step, i) => (
              <li key={i}>{step}</li>
            ))}
          </ol>
        </ReportSection>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <ReportSection title="Accepted Suggestions" icon={<CheckCircle2 className="h-4 w-4 text-[#10B981]" />}>
          <ul className="space-y-1.5 text-sm">
            {(fa.acceptedSuggestions.length ? fa.acceptedSuggestions : ["No explicit items listed."]).map(
              (item, i) => (
                <li key={i} className="flex gap-2">
                  <span className="text-[#10B981]">•</span>
                  <span>{item}</span>
                </li>
              )
            )}
          </ul>
        </ReportSection>

        <ReportSection title="Rejected Suggestions" icon={<XCircle className="h-4 w-4 text-[#F43F5E]" />}>
          <ul className="space-y-2 text-sm">
            {(fa.rejectedSuggestions.length
              ? fa.rejectedSuggestions
              : [{ suggestion: "None explicitly rejected.", reason: "" }]
            ).map((item, i) => (
              <li key={i} className="rounded-lg bg-[var(--bg)]/50 p-2.5 border border-[var(--border)]">
                <div className="font-medium">{item.suggestion}</div>
                {item.reason && (
                  <div className="text-xs text-[var(--muted)] mt-0.5">{item.reason}</div>
                )}
              </li>
            ))}
          </ul>
        </ReportSection>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <ReportSection title="Risks & Limitations" icon={<AlertTriangle className="h-4 w-4 text-[#F59E0B]" />}>
          <ul className="space-y-1.5 text-sm">
            {fa.risksAndLimitations.map((item, i) => (
              <li key={i} className="flex gap-2">
                <span className="text-[#F59E0B]">•</span>
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </ReportSection>

        <ReportSection title="Unresolved Disagreements" icon={<ShieldAlert className="h-4 w-4 text-[#22D3EE]" />}>
          <ul className="space-y-1.5 text-sm">
            {(fa.unresolvedDisagreements.length
              ? fa.unresolvedDisagreements
              : ["No major unresolved disagreements recorded."]
            ).map((item, i) => (
              <li key={i} className="flex gap-2">
                <span className="text-[#22D3EE]">•</span>
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </ReportSection>
      </div>

      {fa.alternativeSolutions.length > 0 && (
        <ReportSection title="Alternative Solutions">
          <ul className="list-disc pl-5 space-y-1 text-sm">
            {fa.alternativeSolutions.map((alt, i) => (
              <li key={i}>{alt}</li>
            ))}
          </ul>
        </ReportSection>
      )}

      <ReportSection title="Final Recommendation">
        <SafeMarkdown content={fa.finalRecommendation} />
      </ReportSection>

      {fa.sources.length > 0 && (
        <ReportSection title="Sources & Evidence">
          <div className="space-y-2">
            {fa.sources.map((src) => (
              <div
                key={src.id}
                className="flex items-start justify-between gap-3 rounded-lg border border-[var(--border)] bg-[var(--bg)]/50 p-3 text-xs"
              >
                <div>
                  <div className="font-medium text-[var(--text)]">
                    {src.url ? (
                      <a
                        href={src.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[#22D3EE] hover:underline"
                      >
                        {src.title}
                      </a>
                    ) : (
                      src.title
                    )}
                  </div>
                  {src.snippet && (
                    <p className="text-[var(--muted)] mt-1 line-clamp-2">{src.snippet}</p>
                  )}
                </div>
                <span className="shrink-0 rounded-full bg-white/5 px-2 py-0.5 text-[10px] capitalize text-[var(--muted)]">
                  {src.sourceType}
                </span>
              </div>
            ))}
          </div>
        </ReportSection>
      )}
    </div>
  );
}

function ReportSection({
  title,
  icon,
  children,
}: {
  title: string;
  icon?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-5">
      <h3 className="flex items-center gap-2 text-sm font-semibold text-[var(--text)] mb-2.5">
        {icon}
        {title}
      </h3>
      {children}
    </section>
  );
}
