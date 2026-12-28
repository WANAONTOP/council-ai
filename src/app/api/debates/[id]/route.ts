import { NextRequest, NextResponse } from "next/server";
import { deleteDebate, getDebate } from "@/lib/store";

export const runtime = "nodejs";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const debate = getDebate(id);
  if (!debate) {
    return NextResponse.json({ error: "Debate not found" }, { status: 404 });
  }
  return NextResponse.json({ debate });
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const ok = deleteDebate(id);
  if (!ok) {
    return NextResponse.json({ error: "Debate not found" }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}
