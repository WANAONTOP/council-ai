import { NextRequest, NextResponse } from "next/server";
import { v4 as uuidv4 } from "uuid";
import { DEBATE_MODES } from "@/lib/constants";
import { checkRateLimit } from "@/lib/rate-limit";
import { createDebateSchema, redactErrorMessage } from "@/lib/security";
import {
  getAvailableLiveProviders,
  getDocumentsByIds,
  listAgents,
  listDebates,
  saveDebate,
} from "@/lib/store";
import type { DebateSession } from "@/lib/types";
import { truncate } from "@/lib/utils";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  const q = (req.nextUrl.searchParams.get("q") || "").toLowerCase().trim();
  const debates = listDebates().filter((d) =>
    q
      ? d.title.toLowerCase().includes(q) ||
        d.taskPrompt.toLowerCase().includes(q)
      : true
  );
  return NextResponse.json({
    debates,
    liveProviders: getAvailableLiveProviders(),
  });
}

export async function POST(req: NextRequest) {
  const rl = checkRateLimit(`debates:${req.headers.get("x-forwarded-for") || "local"}`, 30);
  if (!rl.allowed) {
    return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429 });
  }

  try {
    const body = await req.json();
    const parsed = createDebateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid debate request", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const input = parsed.data;
    const modeConfig =
      DEBATE_MODES.find((m) => m.id === input.mode) ?? DEBATE_MODES[1];
    const allAgents = listAgents();
    const requestedSlugs =
      input.agentSlugs && input.agentSlugs.length > 0
        ? input.agentSlugs
        : modeConfig.agentSlugs;

    const selectedAgents = requestedSlugs
      .map((slug) => allAgents.find((a) => a.slug === slug))
      .filter((a): a is NonNullable<typeof a> => Boolean(a))
      .map((agent) => {
        const ov = input.providerOverrides?.[agent.slug];
        return ov ? { ...agent, provider: ov.provider, model: ov.model } : agent;
      });

    if (selectedAgents.length === 0) {
      return NextResponse.json({ error: "No valid agents selected." }, { status: 400 });
    }

    const liveProviders = getAvailableLiveProviders();
    const isDemoMode = Boolean(input.forceDemoMode) || liveProviders.length === 0;
    const docs = getDocumentsByIds(input.documentIds);

    const debate: DebateSession = {
      id: `deb-${uuidv4().slice(0, 10)}`,
      title: truncate(input.taskPrompt.replace(/\s+/g, " "), 72),
      taskPrompt: input.taskPrompt,
      mode: input.mode,
      status: "pending",
      currentPhase: "understanding",
      maxRounds: input.rounds,
      currentRound: 0,
      webSearchEnabled: input.webSearchEnabled,
      maxBudgetUsd: input.maxBudgetUsd,
      maxDurationSeconds: input.maxDurationSeconds,
      isDemoMode,
      projectId: input.projectId,
      totalTokens: 0,
      estimatedCostUsd: 0,
      agents: selectedAgents.map((agent) => ({
        agent,
        status: "waiting",
        tokensUsed: 0,
        estimatedCostUsd: 0,
      })),
      messages: [],
      evaluations: [],
      networkEvents: [],
      citations: [],
      answerVersions: [],
      documents: docs,
      startedAt: new Date().toISOString(),
    };

    saveDebate(debate);
    return NextResponse.json({ debate, liveProviders }, { status: 201 });
  } catch (err) {
    return NextResponse.json({ error: redactErrorMessage(err) }, { status: 500 });
  }
}
