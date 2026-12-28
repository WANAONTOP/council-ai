"use client";

import { useMemo, useState } from "react";
import {
  Background,
  Controls,
  type Edge,
  Handle,
  type Node,
  type NodeProps,
  Position,
  ReactFlow,
} from "@xyflow/react";
import { X } from "lucide-react";
import type { DebateMessage, DebateSession, MessageStance } from "@/lib/types";
import { formatCurrency, formatTokens } from "@/lib/utils";
import { SafeMarkdown } from "./ui/markdown";

const STANCE_COLORS: Record<MessageStance, string> = {
  agree: "#10B981",
  disagree: "#F43F5E",
  info: "#38BDF8",
  improve: "#8B5CF6",
  verify: "#F59E0B",
  neutral: "#94A3B8",
};

interface AgentNodeData extends Record<string, unknown> {
  label: string;
  role: string;
  avatar: string;
  color: string;
  status: string;
  isTask?: boolean;
  tokensUsed?: number;
}

function CouncilNode({ data }: NodeProps<Node<AgentNodeData>>) {
  if (data.isTask) {
    return (
      <div className="relative flex flex-col items-center justify-center w-36 h-36 rounded-full border-2 border-[#8B5CF6]/70 bg-[#151922] shadow-[0_0_40px_rgba(139,92,246,0.28)] px-4 text-center">
        <Handle type="target" position={Position.Top} className="!opacity-0" />
        <Handle type="source" position={Position.Bottom} className="!opacity-0" />
        <span className="text-[10px] font-semibold uppercase tracking-widest text-[#22D3EE] mb-1">
          Central Task
        </span>
        <span className="text-xs font-medium text-[#F8FAFC] line-clamp-3 leading-snug">
          {data.label}
        </span>
      </div>
    );
  }

  const isActive =
    data.status === "analysing" ||
    data.status === "researching" ||
    data.status === "responding" ||
    data.status === "challenging" ||
    data.status === "reviewing";

  return (
    <div
      className="relative flex flex-col items-center justify-center w-28 h-28 rounded-full border-2 bg-[#151922] cursor-pointer transition-transform hover:scale-105 px-2 text-center shadow-lg"
      style={{
        borderColor: data.color,
        boxShadow: isActive ? `0 0 24px ${data.color}55` : undefined,
      }}
    >
      <Handle type="target" position={Position.Top} className="!opacity-0" />
      <Handle type="source" position={Position.Bottom} className="!opacity-0" />
      <span className="text-xl leading-none mb-1">{data.avatar}</span>
      <span className="text-[11px] font-semibold text-[#F8FAFC] leading-tight line-clamp-1">
        {data.label.replace(/^The\s+/i, "")}
      </span>
      <span className="text-[9px] text-[#94A3B8] line-clamp-1">{data.role}</span>
      <span
        className={`mt-1 text-[9px] px-1.5 py-0.5 rounded-full capitalize ${
          isActive ? "animate-pulse" : ""
        }`}
        style={{
          backgroundColor: `${data.color}22`,
          color: data.color,
        }}
      >
        {data.status}
      </span>
    </div>
  );
}

const nodeTypes = { councilNode: CouncilNode };

export function AgentNetwork({ debate }: { debate: DebateSession }) {
  const [selectedSlug, setSelectedSlug] = useState<string | null>(null);

  const { nodes, edges } = useMemo(() => {
    const centerX = 320;
    const centerY = 230;
    const radius = 195;

    const taskNode: Node<AgentNodeData> = {
      id: "task",
      type: "councilNode",
      position: { x: centerX - 72, y: centerY - 72 },
      data: {
        label: debate.title,
        role: "Task",
        avatar: "◈",
        color: "#8B5CF6",
        status: debate.status,
        isTask: true,
      },
    };

    const count = Math.max(1, debate.agents.length);
    const agentNodes: Node<AgentNodeData>[] = debate.agents.map((entry, idx) => {
      const angle = (2 * Math.PI * idx) / count - Math.PI / 2;
      return {
        id: entry.agent.slug,
        type: "councilNode",
        position: {
          x: centerX + radius * Math.cos(angle) - 56,
          y: centerY + radius * Math.sin(angle) - 56,
        },
        data: {
          label: entry.agent.name,
          role: entry.agent.role,
          avatar: entry.agent.avatar,
          color: entry.agent.color,
          status: entry.status,
          tokensUsed: entry.tokensUsed,
        },
      };
    });

    const graphEdges: Edge[] = debate.networkEvents.map((ev) => {
      const color = STANCE_COLORS[ev.stance] ?? "#94A3B8";
      return {
        id: ev.id,
        source: ev.source,
        target: ev.target,
        animated: true,
        label: ev.stance !== "info" ? ev.stance : undefined,
        style: { stroke: color, strokeWidth: 2 },
        labelStyle: { fill: color, fontSize: 10, fontWeight: 600 },
        labelBgStyle: { fill: "#090B10", fillOpacity: 0.85 },
      };
    });

    return { nodes: [taskNode, ...agentNodes], edges: graphEdges };
  }, [debate]);

  const selectedEntry = debate.agents.find((a) => a.agent.slug === selectedSlug);
  const selectedMessages: DebateMessage[] = selectedSlug
    ? debate.messages.filter((m) => m.agentKey === selectedSlug)
    : [];

  return (
    <div className="relative h-[500px] w-full rounded-xl border border-[var(--border)] bg-[#090B10] overflow-hidden">
      {/* Legend */}
      <div className="absolute top-3 left-3 z-10 flex flex-wrap gap-2 rounded-lg border border-[var(--border)] bg-[#10131A]/90 backdrop-blur px-3 py-1.5 text-[11px]">
        {[
          ["Agree", "#10B981"],
          ["Disagree", "#F43F5E"],
          ["Info", "#38BDF8"],
          ["Improve", "#8B5CF6"],
          ["Verify", "#F59E0B"],
        ].map(([label, color]) => (
          <span key={label} className="inline-flex items-center gap-1.5 text-[#CBD5E1]">
            <span className="h-2 w-2 rounded-full" style={{ backgroundColor: color }} />
            {label}
          </span>
        ))}
      </div>

      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        fitView
        onNodeClick={(_e, node) => {
          if (node.id !== "task") setSelectedSlug(node.id);
        }}
        proOptions={{ hideAttribution: true }}
      >
        <Background color="rgba(148,163,184,0.12)" gap={24} />
        <Controls className="!bg-[#151922] !border-[var(--border)]" />
      </ReactFlow>

      {/* Slide-in Agent Inspector */}
      {selectedEntry && (
        <div className="absolute top-0 right-0 z-20 h-full w-full max-w-sm border-l border-[var(--border)] bg-[#10131A]/95 backdrop-blur-md flex flex-col">
          <div className="flex items-center justify-between p-4 border-b border-[var(--border)]">
            <div className="flex items-center gap-2.5">
              <span className="text-2xl">{selectedEntry.agent.avatar}</span>
              <div>
                <h4 className="text-sm font-semibold text-[#F8FAFC]">
                  {selectedEntry.agent.name}
                </h4>
                <p className="text-xs text-[#94A3B8]">
                  {selectedEntry.agent.role} · {selectedEntry.agent.model}
                </p>
              </div>
            </div>
            <button
              onClick={() => setSelectedSlug(null)}
              className="p-1.5 rounded-lg hover:bg-white/10 text-[#94A3B8]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="px-4 py-2.5 border-b border-[var(--border)] flex gap-4 text-xs text-[#94A3B8]">
            <span>
              Tokens: <strong className="text-[#F8FAFC]">{formatTokens(selectedEntry.tokensUsed)}</strong>
            </span>
            <span>
              Cost: <strong className="text-[#F8FAFC]">{formatCurrency(selectedEntry.estimatedCostUsd)}</strong>
            </span>
            <span>
              Turns: <strong className="text-[#F8FAFC]">{selectedMessages.length}</strong>
            </span>
          </div>
          <div className="flex-1 overflow-y-auto p-4 space-y-3">
            {selectedMessages.length === 0 ? (
              <p className="text-xs text-[#94A3B8]">No public messages from this agent yet.</p>
            ) : (
              selectedMessages.map((msg) => (
                <div
                  key={msg.id}
                  className="rounded-lg border border-[var(--border)] bg-[#151922] p-3"
                >
                  <div className="flex items-center justify-between text-[10px] text-[#94A3B8] mb-1.5 uppercase tracking-wide">
                    <span>{msg.phase.replace("_", " ")}</span>
                    <span className="capitalize">{msg.stance}</span>
                  </div>
                  <SafeMarkdown content={msg.content} className="text-xs" />
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
