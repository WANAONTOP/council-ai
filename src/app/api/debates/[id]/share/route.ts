import { NextRequest, NextResponse } from "next/server";
import { createSharedReport, getDebate, revokeSharedReport } from "@/lib/store";

export const runtime = "nodejs";

export async function POST(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const debate = getDebate(id);
  if (!debate) {
    return NextResponse.json({ error: "Debate not found" }, { status: 404 });
  }
  const share = createSharedReport(id);
  return NextResponse.json({
    share,
    url: `/shared/${share.token}`,
  });
}

export async function DELETE(req: NextRequest) {
  const token = req.nextUrl.searchParams.get("token");
  if (!token) {
    return NextResponse.json({ error: "Missing share token" }, { status: 400 });
  }
  const ok = revokeSharedReport(token);
  return NextResponse.json({ ok });
}
