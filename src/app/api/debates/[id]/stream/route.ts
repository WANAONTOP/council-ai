import { NextRequest } from "next/server";
import { runDebateOrchestration } from "@/lib/engine/orchestrator";
import { getDebate, resetDebateController } from "@/lib/store";
import type { StreamEvent } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const debate = getDebate(id);
  if (!debate) {
    return new Response(JSON.stringify({ error: "Debate not found" }), {
      status: 404,
      headers: { "Content-Type": "application/json" },
    });
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      let closed = false;
      const send = (event: StreamEvent) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
        } catch {
          closed = true;
        }
      };

      const ctrl = resetDebateController(id);
      req.signal.addEventListener("abort", () => {
        ctrl.stopped = true;
        ctrl.abortController.abort();
        closed = true;
      });

      await runDebateOrchestration(id, send);
      if (!closed) {
        closed = true;
        try {
          controller.close();
        } catch {
          // Stream already closed
        }
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
