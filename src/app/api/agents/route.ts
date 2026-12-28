import { NextRequest, NextResponse } from "next/server";
import { v4 as uuidv4 } from "uuid";
import { agentConfigSchema, redactErrorMessage } from "@/lib/security";
import { deleteCustomAgent, listAgents, upsertCustomAgent } from "@/lib/store";

export const runtime = "nodejs";

export async function GET() {
  return NextResponse.json({ agents: listAgents() });
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = agentConfigSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid agent configuration", details: parsed.error.flatten() },
        { status: 400 }
      );
    }
    const agent = upsertCustomAgent({
      ...parsed.data,
      id: parsed.data.id || `custom-${uuidv4().slice(0, 8)}`,
      isDefault: false,
    });
    return NextResponse.json({ agent, agents: listAgents() });
  } catch (err) {
    return NextResponse.json({ error: redactErrorMessage(err) }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  const id = req.nextUrl.searchParams.get("id");
  if (!id) {
    return NextResponse.json({ error: "Missing agent id" }, { status: 400 });
  }
  const ok = deleteCustomAgent(id);
  return NextResponse.json({ ok, agents: listAgents() });
}
