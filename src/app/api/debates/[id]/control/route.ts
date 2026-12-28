import { NextRequest, NextResponse } from "next/server";
import { v4 as uuidv4 } from "uuid";
import { runReviewAgain } from "@/lib/engine/orchestrator";
import { generateCompletion } from "@/lib/providers";
import { debateControlSchema, redactErrorMessage } from "@/lib/security";
import {
  getAvailableLiveProviders,
  getDebate,
  getDebateController,
  listAgents,
  saveDebate,
} from "@/lib/store";

export const runtime = "nodejs";

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const debate = getDebate(id);
  if (!debate) {
    return NextResponse.json({ error: "Debate not found" }, { status: 404 });
  }

  try {
    const body = await req.json();
    const parsed = debateControlSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid control action", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const ctrl = getDebateController(id);
    const { action, instruction, agentSlug, reviewerProvider, reviewerModel } =
      parsed.data;

    switch (action) {
      case "pause":
        ctrl.paused = true;
        debate.status = "paused";
        saveDebate(debate);
        return NextResponse.json({ ok: true, status: debate.status });

      case "resume":
        ctrl.paused = false;
        debate.status = "running";
        saveDebate(debate);
        return NextResponse.json({ ok: true, status: debate.status });

      case "stop":
        ctrl.stopped = true;
        ctrl.paused = false;
        ctrl.abortController.abort();
        debate.status = "stopped";
        saveDebate(debate);
        return NextResponse.json({ ok: true, status: debate.status });

      case "force_final":
        ctrl.forceFinal = true;
        ctrl.paused = false;
        return NextResponse.json({ ok: true, message: "Moving to final answer synthesis." });

      case "add_instruction":
        if (instruction) {
          debate.extraInstructions = debate.extraInstructions
            ? `${debate.extraInstructions}\n\n${instruction}`
            : instruction;
          saveDebate(debate);
        }
        return NextResponse.json({ ok: true, debate });

      case "extend_round":
        debate.maxRounds = Math.min(8, debate.maxRounds + 1);
        saveDebate(debate);
        return NextResponse.json({ ok: true, maxRounds: debate.maxRounds, debate });

      case "add_agent":
        if (agentSlug) {
          const agent = listAgents().find((a) => a.slug === agentSlug);
          if (!agent) {
            return NextResponse.json({ error: "Agent not found" }, { status: 404 });
          }
          if (!debate.agents.some((a) => a.agent.slug === agent.slug)) {
            debate.agents.push({
              agent,
              status: "waiting",
              tokensUsed: 0,
              estimatedCostUsd: 0,
            });
            saveDebate(debate);
          }
        }
        return NextResponse.json({ ok: true, debate });

      case "ask_agent": {
        if (!agentSlug || !instruction) {
          return NextResponse.json(
            { error: "agentSlug and instruction are required" },
            { status: 400 }
          );
        }
        const target = debate.agents.find((a) => a.agent.slug === agentSlug)?.agent;
        if (!target) {
          return NextResponse.json({ error: "Agent not found in this debate" }, { status: 404 });
        }
        const live = debate.isDemoMode ? [] : getAvailableLiveProviders();
        let replyText = "";
        let inTok = 0;
        let outTok = 0;
        let cost = 0;

        if (live.length === 0) {
          replyText = `**Direct Response from ${target.name} (Demo Mode)**\n\nRegarding *"${instruction}"*: From my **${target.role}** lens, the key takeaway is to pair explicit assumptions with a measurable verification step before committing. Connect a live provider API key in API Connections for live model responses.`;
          inTok = 120;
          outTok = 70;
        } else {
          const provider = live.includes(target.provider) ? target.provider : live[0];
          const res = await generateCompletion({
            provider,
            model: target.model,
            systemPrompt: target.systemInstructions,
            userPrompt: `Task: ${debate.taskPrompt}\n\nUser Follow-up Question:\n${instruction}`,
            temperature: target.temperature,
            maxTokens: target.maxTokens,
          });
          replyText = res.text;
          inTok = res.inputTokens;
          outTok = res.outputTokens;
          cost = res.estimatedCostUsd;
        }

        const msg = {
          id: `msg-${uuidv4().slice(0, 10)}`,
          debateId: debate.id,
          roundNumber: debate.currentRound,
          phase: debate.currentPhase,
          agentKey: target.slug,
          agentName: target.name,
          agentRole: target.role,
          agentAvatar: target.avatar,
          agentColor: target.color,
          provider: target.provider,
          model: live.length === 0 ? "demo-simulator" : target.model,
          content: replyText,
          stance: "info" as const,
          inputTokens: inTok,
          outputTokens: outTok,
          estimatedCostUsd: cost,
          sources: [],
          createdAt: new Date().toISOString(),
        };
        debate.messages.push(msg);
        debate.totalTokens += inTok + outTok;
        debate.estimatedCostUsd += cost;
        saveDebate(debate);
        return NextResponse.json({ ok: true, message: msg, debate });
      }

      case "review_again": {
        const updated = await runReviewAgain(id, {
          provider: reviewerProvider,
          model: reviewerModel,
        });
        if (!updated) {
          return NextResponse.json(
            { error: "No completed final answer available to review yet." },
            { status: 400 }
          );
        }
        return NextResponse.json({ ok: true, debate: updated });
      }

      default:
        return NextResponse.json({ error: "Unsupported action" }, { status: 400 });
    }
  } catch (err) {
    return NextResponse.json({ error: redactErrorMessage(err) }, { status: 500 });
  }
}
