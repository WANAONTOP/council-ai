import Link from "next/link";
import { getDebate, getSharedReport } from "@/lib/store";
import { formatCurrency, formatTokens } from "@/lib/utils";

export const dynamic = "force-dynamic";

export default async function SharedReportPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const record = getSharedReport(token);

  if (!record || record.isRevoked) {
    return (
      <main className="min-h-screen flex items-center justify-center bg-[#090B10] text-[#F8FAFC] p-6">
        <div className="max-w-md w-full rounded-2xl border border-white/10 bg-[#151922] p-8 text-center space-y-3">
          <h1 className="text-lg font-semibold">Link Unavailable</h1>
          <p className="text-sm text-[#94A3B8]">
            This shared Council AI report does not exist or has been revoked by its owner.
          </p>
          <Link
            href="/"
            className="inline-block rounded-lg bg-[#8B5CF6] px-4 py-2 text-xs font-medium text-white"
          >
            Open Council AI
          </Link>
        </div>
      </main>
    );
  }

  const debate = getDebate(record.debateId);
  const fa = debate?.finalAnswer;
  if (!debate || !fa) {
    return (
      <main className="min-h-screen flex items-center justify-center bg-[#090B10] text-[#F8FAFC] p-6">
        <p className="text-sm text-[#94A3B8]">Report content is no longer available.</p>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-[#090B10] text-[#F8FAFC] p-6 sm:p-10">
      <div className="max-w-3xl mx-auto space-y-6">
        <header className="flex items-center justify-between border-b border-white/10 pb-4">
          <div>
            <div className="text-xs text-[#22D3EE] font-semibold uppercase tracking-wider">
              Shared Council AI Report
            </div>
            <h1 className="text-2xl font-semibold mt-1">{debate.title}</h1>
            <p className="text-xs text-[#94A3B8] mt-1 font-mono">
              Mode: {debate.mode} · {formatTokens(debate.totalTokens)} tokens ·{" "}
              {formatCurrency(debate.estimatedCostUsd)} · v{fa.version}
            </p>
          </div>
          <Link
            href="/"
            className="rounded-lg border border-white/15 px-3 py-1.5 text-xs hover:bg-white/5"
          >
            Launch Council AI
          </Link>
        </header>

        {[
          ["Executive Summary", fa.executiveSummary],
          ["Best Solution", fa.bestSolution],
          ["Detailed Explanation", fa.detailedExplanation],
          ["Final Recommendation", fa.finalRecommendation],
        ].map(([title, body]) => (
          <section
            key={title}
            className="rounded-xl border border-white/10 bg-[#151922] p-5 space-y-2"
          >
            <h2 className="text-sm font-semibold text-[#A78BFA]">{title}</h2>
            <p className="text-sm leading-relaxed text-[#E2E8F0] whitespace-pre-line">
              {body}
            </p>
          </section>
        ))}

        {fa.implementationSteps.length > 0 && (
          <section className="rounded-xl border border-white/10 bg-[#151922] p-5 space-y-2">
            <h2 className="text-sm font-semibold text-[#A78BFA]">
              Implementation Steps
            </h2>
            <ol className="list-decimal pl-5 space-y-1 text-sm text-[#E2E8F0]">
              {fa.implementationSteps.map((s, i) => (
                <li key={i}>{s}</li>
              ))}
            </ol>
          </section>
        )}
      </div>
    </main>
  );
}
