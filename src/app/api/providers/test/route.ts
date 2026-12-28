import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { testProviderConnection } from "@/lib/providers";
import { checkRateLimit } from "@/lib/rate-limit";
import { providerIdSchema, redactErrorMessage } from "@/lib/security";
import { listApiConnectionStatuses, recordConnectionTestResult } from "@/lib/store";

export const runtime = "nodejs";

const testSchema = z.object({
  provider: providerIdSchema,
  apiKey: z.string().trim().max(500).optional(),
  baseUrl: z.string().trim().max(500).optional(),
  model: z.string().trim().max(200).optional(),
});

export async function POST(req: NextRequest) {
  const rl = checkRateLimit(
    `providers-test:${req.headers.get("x-forwarded-for") || "local"}`,
    20
  );
  if (!rl.allowed) {
    return NextResponse.json({ error: "Too many connection tests" }, { status: 429 });
  }

  try {
    const body = await req.json();
    const parsed = testSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    }

    const saved = listApiConnectionStatuses().find(
      (c) => c.provider === parsed.data.provider
    );
    if (
      parsed.data.apiKey ||
      (parsed.data.baseUrl && saved?.baseUrl && parsed.data.baseUrl !== saved.baseUrl)
    ) {
      return NextResponse.json(
        { ok: false, message: "Please save your changes before testing the connection." },
        { status: 400 }
      );
    }

    const result = await testProviderConnection(parsed.data.provider, {
      model: parsed.data.model || undefined,
    });
    recordConnectionTestResult(
      parsed.data.provider,
      result.ok,
      result.message,
      result.discoveredModels
    );
    return NextResponse.json({
      ...result,
      connections: listApiConnectionStatuses(),
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, message: redactErrorMessage(err) },
      { status: 500 }
    );
  }
}
