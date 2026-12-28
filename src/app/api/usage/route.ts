import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  getMonthlySpendUsd,
  getPreferences,
  listDebates,
  listUsageLogs,
  updatePreferences,
} from "@/lib/store";

export const runtime = "nodejs";

export async function GET() {
  const logs = listUsageLogs();
  const debates = listDebates();
  const totalTokens = logs.reduce((s, l) => s + l.inputTokens + l.outputTokens, 0);
  const totalCostUsd = logs.reduce((s, l) => s + l.estimatedCostUsd, 0);
  const monthlySpendUsd = getMonthlySpendUsd();

  // Group by provider
  const byProvider: Record<string, { tokens: number; cost: number; calls: number }> = {};
  for (const log of logs) {
    const cur = byProvider[log.provider] ?? { tokens: 0, cost: 0, calls: 0 };
    cur.tokens += log.inputTokens + log.outputTokens;
    cur.cost += log.estimatedCostUsd;
    cur.calls += 1;
    byProvider[log.provider] = cur;
  }

  return NextResponse.json({
    summary: {
      totalDebates: debates.length,
      totalTokens,
      totalCostUsd,
      monthlySpendUsd,
    },
    byProvider,
    logs: logs.slice(0, 100),
    preferences: getPreferences(),
  });
}

const prefsSchema = z.object({
  theme: z.enum(["dark", "light"]).optional(),
  monthlyBudgetUsd: z.number().min(1).max(10000).optional(),
  defaultMaxBudgetUsd: z.number().min(0.05).max(100).optional(),
  defaultMode: z.string().optional(),
});

export async function PATCH(req: NextRequest) {
  const body = await req.json();
  const parsed = prefsSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid preferences" }, { status: 400 });
  }
  const updated = updatePreferences(parsed.data);
  return NextResponse.json({ preferences: updated });
}
