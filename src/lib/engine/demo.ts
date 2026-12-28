import type {
  AgentConfig,
  AgentEvaluation,
  DebatePhase,
  FinalAnswer,
  MessageStance,
} from "../types";
import { RUBRIC_WEIGHTS } from "../constants";

export function buildDemoAgentResponse(params: {
  agent: AgentConfig;
  taskPrompt: string;
  phase: DebatePhase;
  roundNumber: number;
  peerName?: string;
}): { text: string; stance: MessageStance; reasoningSummary: string } {
  const { agent, taskPrompt, phase, roundNumber, peerName } = params;
  const topic = taskPrompt.slice(0, 120);

  if (phase === "understanding") {
    return {
      stance: "info",
      reasoningSummary: "Decomposed task into objectives, constraints, and agent assignments.",
      text: `### Execution Plan (Demo Mode)\n\nI have analyzed the request: *"${topic}${taskPrompt.length > 120 ? "…" : ""}"*\n\n**Core Objectives**\n1. Clarify scope, success criteria, and key constraints.\n2. Evaluate the strongest viable approaches with explicit tradeoffs.\n3. Surface hidden risks, unsupported assumptions, and failure modes.\n4. Synthesize a concrete, prioritized recommendation.\n\n**Council Assignments**\n- **Research & Analysis**: Ground claims in evidence and structured comparisons.\n- **Critique & Verification**: Stress-test assumptions and flag anything unverifiable.\n- **Innovation & Synthesis**: Explore higher-leverage alternatives before final scoring.\n\n> *Note: Running in clearly labeled Demo Mode because no live AI provider API keys are configured. Add keys in API Connections to run real multi-provider models.*`,
    };
  }

  if (phase === "independent_analysis") {
    return {
      stance: "info",
      reasoningSummary: `Drafted independent ${agent.role.toLowerCase()} proposal without viewing peer outputs.`,
      text: `### Initial Proposal — ${agent.name}\n\nFrom a **${agent.role}** standpoint, here is my independent assessment of *"${topic}"*:\n\n- **Primary Hypothesis**: Start with the smallest reversible architecture or experiment that validates the riskiest assumption within 2 weeks.\n- **Key Tradeoff**: Optimize for clarity, observability, and measurable outcomes rather than premature complexity.\n- **Concrete Next Steps**:\n  1. Define baseline metrics and hard stop criteria.\n  2. Execute a narrow vertical slice and inspect real feedback.\n  3. Expand only after core assumptions hold under load.\n\n*Confidence note: Qualitative synthesis in Demo Mode; verify domain-specific figures with live provider keys or uploaded documents.*`,
    };
  }

  if (phase === "discussion") {
    const isCritic = agent.slug.includes("critic") || agent.slug.includes("security");
    const isInnovator = agent.slug.includes("innovator");
    const stance: MessageStance = isCritic
      ? "disagree"
      : isInnovator
      ? "improve"
      : roundNumber % 2 === 0
      ? "agree"
      : "verify";
    const peer = peerName ?? "The Analyst";
    return {
      stance,
      reasoningSummary: isCritic
        ? `Challenged ${peer}'s assumptions and highlighted edge-case risks.`
        : isInnovator
        ? `Proposed a creative upgrade building on ${peer}'s direction.`
        : `Responded to ${peer} with verification questions and alignment points.`,
      text: isCritic
        ? `**Challenging ${peer} (Round ${roundNumber})**\n\nI disagree with assuming the simplest vertical slice automatically de-risks long-term bottlenecks. Two blind spots remain:\n1. **Failure Mode**: Under real-world variance (cost spikes, edge cases, or user adoption friction), the baseline design can degrade silently.\n2. **Missing Evidence**: We have not specified the exact threshold that triggers a rollback or redesign.\n\nBefore finalizing, we should require explicit guardrails and fallback criteria.`
        : isInnovator
        ? `**Improving on ${peer} (Round ${roundNumber})**\n\nBuilding on ${peer}'s foundation, consider an asymmetric upgrade: decouple the core workflow from the interface using an event-driven contract. That lets us iterate quickly today while preserving the option to swap underlying engines later with minimal migration cost.`
        : `**Reviewing ${peer} (Round ${roundNumber})**\n\nI largely agree with the phased rollout framing, provided we pair every phase with a verifiable checkpoint. Specifically, we should separate **confirmed facts** from **working hypotheses** so the final recommendation stays honest about remaining uncertainty.`,
    };
  }

  if (phase === "cross_examination") {
    return {
      stance: agent.slug.includes("fact") ? "verify" : "disagree",
      reasoningSummary: "Cross-examined disputed claims and flagged evidence gaps.",
      text: `### Cross-Examination Note\n\nI audited the strongest disputed claims raised during discussion:\n- **Verified by consensus**: Phased validation with measurable stop/go criteria reduces downside risk.\n- **Unverifiable without live data**: Exact ROI percentages, vendor benchmarks, and timeline estimates depend on team context.\n- **Recommended mitigation**: Flag estimates as provisional ranges and verify with a small benchmark before full commitment.`,
    };
  }

  return {
    stance: "improve",
    reasoningSummary: "Refined proposal incorporating peer critiques and verification notes.",
    text: `### Refined Proposal — ${agent.name}\n\nIncorporating the critique and verification feedback:\n1. Keep the initial scope intentionally narrow and reversible.\n2. Add explicit monitoring, budget caps, and rollback triggers from day one.\n3. Document provisional assumptions separately from verified facts.\n4. Schedule a 14-day review gate to decide whether to scale, pivot, or stop.`,
  };
}

export function buildDemoEvaluations(agents: AgentConfig[]): AgentEvaluation[] {
  return agents
    .filter((a) => a.slug !== "judge")
    .map((agent, idx) => {
      const accuracy = 80 + ((idx * 3) % 13);
      const relevance = 84 + ((idx * 5) % 11);
      const completeness = 79 + ((idx * 7) % 14);
      const feasibility = 82 + ((idx * 2) % 12);
      const evidenceQuality = agent.slug.includes("research") || agent.slug.includes("fact") ? 88 : 76 + ((idx * 4) % 10);
      const creativity = agent.slug.includes("innovator") ? 92 : 74 + ((idx * 6) % 12);
      const weightedTotal = Number(
        (
          accuracy * RUBRIC_WEIGHTS.accuracy +
          relevance * RUBRIC_WEIGHTS.relevance +
          completeness * RUBRIC_WEIGHTS.completeness +
          feasibility * RUBRIC_WEIGHTS.feasibility +
          evidenceQuality * RUBRIC_WEIGHTS.evidenceQuality +
          creativity * RUBRIC_WEIGHTS.creativity
        ).toFixed(1)
      );
      return {
        targetAgentKey: agent.slug,
        agentName: agent.name,
        agentRole: agent.role,
        agentColor: agent.color,
        accuracy,
        relevance,
        completeness,
        feasibility,
        evidenceQuality,
        creativity,
        weightedTotal,
        strengths: [
          `Clear ${agent.role.toLowerCase()} framing aligned with task objectives.`,
          "Explicitly separates assumptions from verified findings.",
        ],
        weaknesses: [
          "Demo Mode evaluation — connect live API keys for domain-specific scoring.",
        ],
        verdict:
          weightedTotal >= 85
            ? "Strong contributor; core recommendations retained in final synthesis."
            : "Useful perspective; selected points integrated with caveats.",
      };
    });
}

export function buildDemoFinalAnswer(
  taskPrompt: string,
  version = 1
): FinalAnswer {
  return {
    executiveSummary: `This is a **Demo Mode** synthesis for: *"${taskPrompt.slice(0, 180)}"*. No live AI provider keys were configured, so the council executed the complete 7-phase orchestration pipeline locally to demonstrate streaming, debate rounds, agent networking, rubric evaluation, and report exports. Connect any provider key in **API Connections** for real multi-model debates.`,
    bestSolution:
      "Adopt a phased, reversible execution strategy: define measurable success thresholds first, validate the riskiest assumption with a narrow vertical slice, enforce hard cost/safety guardrails, and scale only after passing an explicit review gate.",
    detailedExplanation:
      "Across all participating agents, the strongest consensus favored **evidence-gated iteration** over big-bang delivery. The Coordinator framed objectives, the Analyst structured tradeoffs, the Critic exposed silent failure modes and unverified estimates, the Innovator recommended decoupled contracts for optionality, and the Fact Checker separated confirmed facts from provisional hypotheses.",
    implementationSteps: [
      "Document target outcomes, hard constraints, and non-goals in a single-page brief.",
      "Configure real AI provider keys in API Connections (OpenAI, Anthropic, Gemini, DeepSeek, xAI, Mistral, OpenRouter, Ollama, or Custom).",
      "Re-run this task with live providers to obtain domain-specific citations, code, and quantitative comparisons.",
      "Launch a small pilot with observability, error budgets, and rollback triggers enabled.",
      "Review results against baseline metrics before scaling investment.",
    ],
    supportingEvidence: [
      "All participating agents converged on staged validation and explicit risk mitigation.",
      "Demo Mode intentionally avoids fabricating statistics or external URLs.",
    ],
    risksAndLimitations: [
      "Demo Mode output is structural and illustrative rather than live domain reasoning.",
      "Real-world decisions require connecting live AI models and reviewing verified primary sources.",
    ],
    alternativeSolutions: [
      "Single-provider multi-role council: run multiple specialized agents using one API key (e.g., OpenAI or Gemini) to reduce setup complexity.",
      "Local-first private council: connect Ollama on localhost for zero-cost, offline multi-agent debates.",
    ],
    unresolvedDisagreements: [
      "Optimal balance between delivery speed and upfront defensive engineering depends on your risk tolerance and deadline.",
    ],
    acceptedSuggestions: [
      "Phased rollout with explicit go/no-go checkpoints.",
      "Strict separation between verified evidence and working assumptions.",
      "Built-in cost caps and rollback triggers before scaling.",
    ],
    rejectedSuggestions: [
      {
        suggestion: "Commit to a full-scale build without an initial validation gate.",
        reason: "Unanimously flagged by The Critic as high downside risk with insufficient supporting evidence.",
      },
    ],
    finalRecommendation:
      "Connect one or more AI providers in **API Connections**, then run **Balanced** or **Deep Think** mode on your task for a live, multi-model consensus report.",
    sources: [],
    version,
    generatedAt: new Date().toISOString(),
    reviewerProvider: "demo",
    reviewerModel: "council-demo-simulator",
  };
}
