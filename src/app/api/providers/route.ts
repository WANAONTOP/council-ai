import { NextRequest, NextResponse } from "next/server";
import { freeOnly } from "@/lib/providers/free";
import { checkRateLimit } from "@/lib/rate-limit";
import { providerIdSchema, redactErrorMessage, saveConnectionSchema } from "@/lib/security";
import {
  listApiConnectionStatuses,
  removeApiConnection,
  saveApiConnection,
} from "@/lib/store";

export const runtime = "nodejs";

export async function GET() {
  return NextResponse.json({
    freeOnly,
    connections: listApiConnectionStatuses(),
  });
}

export async function POST(req: NextRequest) {
  const rl = checkRateLimit(`providers:${req.headers.get("x-forwarded-for") || "local"}`);
  if (!rl.allowed) {
    return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429 });
  }

  try {
    const body = await req.json();
    const parsed = saveConnectionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid connection payload", details: parsed.error.flatten() },
        { status: 400 }
      );
    }
    if (
      parsed.data.provider === "gemini" &&
      parsed.data.apiKey &&
      parsed.data.freeConfirmed !== true
    ) {
      return NextResponse.json(
        {
          error:
            "Confirm that your Google AI Studio project is Free Tier with billing disabled before saving.",
        },
        { status: 400 }
      );
    }
    const status = saveApiConnection(parsed.data);
    return NextResponse.json({ connection: status, freeOnly });
  } catch (err) {
    return NextResponse.json({ error: redactErrorMessage(err) }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  const providerParam = req.nextUrl.searchParams.get("provider");
  const parsed = providerIdSchema.safeParse(providerParam);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid provider id" }, { status: 400 });
  }
  removeApiConnection(parsed.data);
  return NextResponse.json({
    ok: true,
    freeOnly,
    connections: listApiConnectionStatuses(),
  });
}
