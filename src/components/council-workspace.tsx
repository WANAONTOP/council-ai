"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  BarChart3,
  Bot,
  Brain,
  ChevronDown,
  Code2,
  FileText,
  FolderKanban,
  Globe,
  KeyRound,
  Layers,
  Menu,
  MessageSquare,
  Moon,
  Paperclip,
  Plus,
  Rocket,
  Scale,
  Search,
  Settings,
  SlidersHorizontal,
  Sparkles,
  Sun,
  User,
  X,
} from "lucide-react";
import {
  DEBATE_MODES,
  estimateMaxDebateCost,
  PROVIDERS,
} from "@/lib/constants";
import type {
  AgentConfig,
  AgentEvaluation,
  AgentStatus,
  ApiConnectionStatus,
  DebateMessage,
  DebateModeId,
  DebatePhase,
  DebateSession,
  FinalAnswer,
  NetworkEdgeEvent,
  ProviderId,
  SourceCitation,
  StreamEvent,
  UsageLogEntry,
} from "@/lib/types";
import { formatCurrency, formatTokens } from "@/lib/utils";
import { ConnectionsPanel } from "./connections-panel";
import { DebateRoom } from "./debate-room";
import {
  AgentStudioPanel,
  SettingsPanel,
  UsagePanel,
} from "./secondary-panels";
import { AgentAvatar } from "./ui/agent-avatar";

type ViewId =
  | "home"
  | "debate"
  | "connections"
  | "studio"
  | "usage"
  | "projects"
  | "settings";

const SIX_SUGGESTIONS: Array<{
  title: string;
  description: string;
  prompt: string;
  mode: DebateModeId;
  color: string;
  Icon: typeof Search;
}> = [
  {
    title: "Deep Research",
    description: "Compare evidence and verify claims across perspectives.",
    prompt:
      "Compare the real-world tradeoffs of WebAssembly vs containers for serverless edge compute in 2026.",
    mode: "research",
    color: "#22D3EE",
    Icon: Search,
  },
  {
    title: "Build a Startup",
    description: "Stress-test pricing, wedge, distribution, and moat.",
    prompt:
      "Evaluate an AI copilot for independent dental clinics: pricing, wedge product, distribution, and defensible moat.",
    mode: "business",
    color: "#F59E0B",
    Icon: Rocket,
  },
  {
    title: "Review Code",
    description: "Audit architecture, security risks, and edge cases.",
    prompt:
      "Design a secure, idempotent webhook ingestion service in TypeScript with retry backoff and replay protection.",
    mode: "coding",
    color: "#8B5CF6",
    Icon: Code2,
  },
  {
    title: "Compare Products",
    description: "Weigh performance, cost, and operational complexity.",
    prompt:
      "Compare PostgreSQL vs ClickHouse vs DuckDB for a B2B SaaS analytics dashboard handling 50M rows per month.",
    mode: "balanced",
    color: "#10B981",
    Icon: Scale,
  },
  {
    title: "Solve a Problem",
    description: "Break down complex constraints into clear actions.",
    prompt:
      "How should a 12-person engineering team cut cloud spend by 40% without slowing feature delivery?",
    mode: "deep",
    color: "#6366F1",
    Icon: Brain,
  },
  {
    title: "Project Proposal",
    description: "Draft a crisp roadmap with milestones and risks.",
    prompt:
      "Draft a 90-day migration proposal from a legacy monolith REST API to a modular Next.js and PostgreSQL stack.",
    mode: "balanced",
    color: "#38BDF8",
    Icon: FileText,
  },
];

const STATUS_META: Record<
  AgentStatus,
  { dot: string; text: string; label: string; activity: string }
> = {
  waiting: {
    dot: "bg-[#71717A]",
    text: "text-[#A1A1AA]",
    label: "Standby",
    activity: "Ready for task",
  },
  analysing: {
    dot: "bg-[#8B5CF6] animate-pulse",
    text: "text-[#C4B5FD]",
    label: "Analysing",
    activity: "Evaluating constraints",
  },
  researching: {
    dot: "bg-[#22D3EE] animate-pulse",
    text: "text-[#67E8F9]",
    label: "Researching",
    activity: "Gathering evidence",
  },
  responding: {
    dot: "bg-[#6366F1] animate-pulse",
    text: "text-[#A5B4FC]",
    label: "Responding",
    activity: "Drafting contribution",
  },
  reviewing: {
    dot: "bg-[#F59E0B] animate-pulse",
    text: "text-[#FCD34D]",
    label: "Reviewing",
    activity: "Checking claims",
  },
  challenging: {
    dot: "bg-[#F43F5E] animate-pulse",
    text: "text-[#FDA4AF]",
    label: "Challenging",
    activity: "Testing assumptions",
  },
  completed: {
    dot: "bg-[#10B981]",
    text: "text-[#6EE7B7]",
    label: "Done",
    activity: "Contribution complete",
  },
  failed: {
    dot: "bg-[#F43F5E]",
    text: "text-[#FDA4AF]",
    label: "Failed",
    activity: "Provider error",
  },
};

function CouncilLogo() {
  return (
    <div className="h-8 w-8 rounded-[10px] bg-gradient-to-br from-[#8B5CF6] to-[#6366F1] flex items-center justify-center shadow-[0_0_20px_rgba(139,92,246,0.3)] shrink-0">
      <svg
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
      >
        <circle cx="12" cy="5.5" r="2.25" fill="#FAFAFA" />
        <circle cx="6" cy="15.5" r="2.25" fill="#FAFAFA" fillOpacity="0.88" />
        <circle cx="18" cy="15.5" r="2.25" fill="#FAFAFA" fillOpacity="0.88" />
        <path
          d="M12 7.75L7.6 13.7M12 7.75L16.4 13.7M8.25 15.5H15.75"
          stroke="#FAFAFA"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
      </svg>
    </div>
  );
}

export function CouncilWorkspace() {
  const [view, setView] = useState<ViewId>("home");
  const [theme, setTheme] = useState<"dark" | "light">("dark");
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);

  // Server state
  const [debates, setDebates] = useState<DebateSession[]>([]);
  const [activeDebate, setActiveDebate] = useState<DebateSession | null>(null);
  const [agents, setAgents] = useState<AgentConfig[]>([]);
  const [connections, setConnections] = useState<ApiConnectionStatus[]>([]);
  const [liveProviders, setLiveProviders] = useState<ProviderId[]>([]);
  const [projects, setProjects] = useState<
    Array<{ id: string; name: string; description: string; color: string }>
  >([]);
  const [usageData, setUsageData] = useState<{
    summary: {
      totalDebates: number;
      totalTokens: number;
      totalCostUsd: number;
      monthlySpendUsd: number;
    };
    byProvider: Record<string, { tokens: number; cost: number; calls: number }>;
    logs: UsageLogEntry[];
    preferences: { monthlyBudgetUsd: number };
  }>({
    summary: {
      totalDebates: 0,
      totalTokens: 0,
      totalCostUsd: 0,
      monthlySpendUsd: 0,
    },
    byProvider: {},
    logs: [],
    preferences: { monthlyBudgetUsd: 50 },
  });

  // Search & Composer state
  const [searchQuery, setSearchQuery] = useState("");
  const [taskPrompt, setTaskPrompt] = useState("");
  const [mode, setMode] = useState<DebateModeId>("auto_free");
  const [selectedModelKey, setSelectedModelKey] = useState<string>("auto_free");
  const [rounds, setRounds] = useState(1);
  const [selectedSlugs, setSelectedSlugs] = useState<string[]>(
    DEBATE_MODES[0].agentSlugs
  );
  const [webSearchEnabled, setWebSearchEnabled] = useState(false);
  const [maxBudgetUsd, setMaxBudgetUsd] = useState(0);
  const [uploadedDocs, setUploadedDocs] = useState<
    Array<{ id: string; filename: string; chunkCount: number }>
  >([]);
  const [starting, setStarting] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [newProjectName, setNewProjectName] = useState("");

  const eventSourceRef = useRef<EventSource | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const loadAll = useCallback(async () => {
    try {
      const [debRes, agRes, connRes, usageRes, projRes] = await Promise.all([
        fetch("/api/debates"),
        fetch("/api/agents"),
        fetch("/api/providers"),
        fetch("/api/usage"),
        fetch("/api/projects"),
      ]);
      if (debRes.ok) {
        const d = await debRes.json();
        setDebates(d.debates ?? []);
        setLiveProviders(d.liveProviders ?? []);
      }
      if (agRes.ok) {
        const a = await agRes.json();
        setAgents(a.agents ?? []);
      }
      if (connRes.ok) {
        const c = await connRes.json();
        setConnections(c.connections ?? []);
      }
      if (usageRes.ok) {
        const u = await usageRes.json();
        setUsageData(u);
      }
      if (projRes.ok) {
        const p = await projRes.json();
        setProjects(p.projects ?? []);
      }
    } catch {
      // Keep UI responsive on transient fetch errors
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
  }, [theme]);

  useEffect(() => {
    return () => {
      eventSourceRef.current?.close();
    };
  }, []);

  const handleModeChange = (nextMode: DebateModeId) => {
    setMode(nextMode);
    const cfg = DEBATE_MODES.find((m) => m.id === nextMode);
    if (cfg) {
      setRounds(cfg.defaultRounds);
      setSelectedSlugs(cfg.agentSlugs);
      if (cfg.webSearchDefault) setWebSearchEnabled(true);
    }
  };

  const toggleAgentSlug = (slug: string) => {
    setSelectedSlugs((prev) =>
      prev.includes(slug)
        ? prev.length > 1
          ? prev.filter((s) => s !== slug)
          : prev
        : [...prev, slug]
    );
  };

  const selectedAgentObjs = useMemo(
    () =>
      selectedSlugs
        .map((slug) => agents.find((a) => a.slug === slug))
        .filter((a): a is AgentConfig => Boolean(a)),
    [selectedSlugs, agents]
  );

  const preRunEstimate = useMemo(
    () => estimateMaxDebateCost(selectedAgentObjs, rounds),
    [selectedAgentObjs, rounds]
  );

  const promptTokens = useMemo(
    () => (taskPrompt.trim() ? Math.ceil(taskPrompt.trim().length / 4) : 0),
    [taskPrompt]
  );

  const handleFileUpload = async (file: File) => {
    setUploading(true);
    setErrorMsg(null);
    try {
      const form = new FormData();
      form.append("file", file);
      const res = await fetch("/api/files", { method: "POST", body: form });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || "File upload failed.");
      } else {
        setUploadedDocs((prev) => [...prev, data.document]);
      }
    } finally {
      setUploading(false);
    }
  };

  const connectStream = (debateId: string) => {
    eventSourceRef.current?.close();
    const es = new EventSource(`/api/debates/${debateId}/stream`);
    eventSourceRef.current = es;

    es.onmessage = (ev) => {
      try {
        const event = JSON.parse(ev.data) as StreamEvent;
        setActiveDebate((prev) => {
          if (!prev || prev.id !== event.debateId) return prev;
          const next: DebateSession = {
            ...prev,
            agents: prev.agents.map((a) => ({ ...a })),
            messages: [...prev.messages],
            networkEvents: [...prev.networkEvents],
            citations: [...prev.citations],
            evaluations: [...prev.evaluations],
          };

          switch (event.type) {
            case "debate_status":
              next.status = event.payload.status as DebateSession["status"];
              if (typeof event.payload.isDemoMode === "boolean") {
                next.isDemoMode = event.payload.isDemoMode;
              }
              if (typeof event.payload.durationMs === "number") {
                next.durationMs = event.payload.durationMs;
              }
              break;
            case "phase_change":
              next.currentPhase = event.payload.phase as DebatePhase;
              next.currentRound = Number(
                event.payload.roundNumber ?? next.currentRound
              );
              break;
            case "agent_status": {
              const target = next.agents.find(
                (a) => a.agent.slug === event.payload.agentKey
              );
              if (target) {
                target.status = event.payload.status as AgentStatus;
                if (typeof event.payload.tokensUsed === "number") {
                  target.tokensUsed = event.payload.tokensUsed;
                }
                if (typeof event.payload.estimatedCostUsd === "number") {
                  target.estimatedCostUsd = event.payload.estimatedCostUsd;
                }
                if (typeof event.payload.error === "string") {
                  target.error = event.payload.error;
                }
              }
              break;
            }
            case "message_start": {
              const msg = event.payload.message as DebateMessage;
              next.messages.push(msg);
              break;
            }
            case "message_delta": {
              const id = event.payload.messageId as string;
              const delta = event.payload.delta as string;
              const idx = next.messages.findIndex((m) => m.id === id);
              if (idx >= 0) {
                next.messages[idx] = {
                  ...next.messages[idx],
                  content: next.messages[idx].content + delta,
                };
              }
              break;
            }
            case "message_complete": {
              const msg = event.payload.message as DebateMessage;
              const idx = next.messages.findIndex((m) => m.id === msg.id);
              if (idx >= 0) {
                next.messages[idx] = msg;
              } else {
                next.messages.push(msg);
              }
              next.totalTokens = next.messages.reduce(
                (sum, m) => sum + m.inputTokens + m.outputTokens,
                0
              );
              next.estimatedCostUsd = next.messages.reduce(
                (sum, m) => sum + m.estimatedCostUsd,
                0
              );
              break;
            }
            case "network_event":
              next.networkEvents.push(event.payload.edge as NetworkEdgeEvent);
              break;
            case "citation_added":
              next.citations.push(event.payload.citation as SourceCitation);
              break;
            case "evaluation_complete":
              next.evaluations = event.payload.evaluations as AgentEvaluation[];
              break;
            case "final_answer": {
              const fa = event.payload.finalAnswer as FinalAnswer;
              const full = event.payload.debate as DebateSession | undefined;
              if (full) return full;
              next.finalAnswer = fa;
              break;
            }
            case "budget_warning":
            case "error":
              setErrorMsg(String(event.payload.message ?? "An error occurred."));
              break;
            case "done":
              es.close();
              loadAll();
              break;
          }
          return next;
        });
      } catch {
        // Ignore malformed SSE frame
      }
    };

    es.onerror = () => {
      es.close();
    };
  };

  const handleStartDebate = async () => {
    if (!taskPrompt.trim()) {
      setErrorMsg("Enter a question or task before starting a debate.");
      return;
    }
    setStarting(true);
    setErrorMsg(null);
    try {
      let providerOverrides:
        | Record<string, { provider: ProviderId; model: string }>
        | undefined;
      if (selectedModelKey !== "auto" && selectedModelKey !== "auto_free") {
        const [prov, mod] = selectedModelKey.split("::");
        if (prov && mod) {
          providerOverrides = Object.fromEntries(
            selectedSlugs.map((slug) => [
              slug,
              { provider: prov as ProviderId, model: mod },
            ])
          );
        }
      }

      const res = await fetch("/api/debates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          taskPrompt: taskPrompt.trim(),
          mode,
          rounds,
          agentSlugs: selectedSlugs,
          webSearchEnabled,
          maxBudgetUsd: Math.max(0.05, maxBudgetUsd || 0.05),
          documentIds: uploadedDocs.map((d) => d.id),
          providerOverrides,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || "Could not start debate.");
        return;
      }
      setActiveDebate(data.debate);
      setDebates((prev) => [data.debate, ...prev]);
      setView("debate");
      connectStream(data.debate.id);
    } finally {
      setStarting(false);
    }
  };

  const handleControl = async (
    action: string,
    extra?: { instruction?: string; agentSlug?: string }
  ) => {
    if (!activeDebate) return;
    const prevDebate = activeDebate;
    // Optimistic state update with rollback on failure
    if (action === "pause") {
      setActiveDebate({ ...activeDebate, status: "paused" });
    } else if (action === "resume") {
      setActiveDebate({ ...activeDebate, status: "running" });
    } else if (action === "stop") {
      setActiveDebate({ ...activeDebate, status: "stopped" });
    }

    try {
      const res = await fetch(`/api/debates/${activeDebate.id}/control`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, ...extra }),
      });
      const data = await res.json();
      if (!res.ok) {
        setActiveDebate(prevDebate);
        setErrorMsg(data.error || "Action failed.");
        return;
      }
      if (data.debate) {
        setActiveDebate(data.debate);
      } else if (data.status) {
        setActiveDebate((prev) =>
          prev ? { ...prev, status: data.status } : prev
        );
      }
    } catch {
      setActiveDebate(prevDebate);
      setErrorMsg("Network error while updating debate.");
    }
  };

  const handleReviewAgain = async () => {
    if (!activeDebate) return;
    setReviewing(true);
    try {
      await handleControl("review_again");
    } finally {
      setReviewing(false);
    }
  };

  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newProjectName.trim()) return;
    const optimisticId = `temp-${Date.now()}`;
    const optimistic = {
      id: optimisticId,
      name: newProjectName.trim(),
      description: "",
      color: "#8B5CF6",
    };
    const prevProjects = projects;
    setProjects((p) => [...p, optimistic]);
    setNewProjectName("");

    try {
      const res = await fetch("/api/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: optimistic.name, description: "" }),
      });
      if (!res.ok) {
        setProjects(prevProjects);
        setErrorMsg("Could not create project.");
        return;
      }
      const data = await res.json();
      setProjects(data.projects ?? prevProjects);
    } catch {
      setProjects(prevProjects);
      setErrorMsg("Network error while creating project.");
    }
  };

  const filteredDebates = debates.filter((d) =>
    searchQuery.trim()
      ? d.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
        d.taskPrompt.toLowerCase().includes(searchQuery.toLowerCase())
      : true
  );

  const rightCouncilAgents =
    view === "debate" && activeDebate
      ? activeDebate.agents
      : selectedAgentObjs.map((agent) => ({
          agent,
          status: "waiting" as AgentStatus,
          tokensUsed: 0,
          estimatedCostUsd: 0,
          error: undefined as string | undefined,
        }));

  const councilTotalTokens =
    view === "debate" && activeDebate
      ? activeDebate.totalTokens
      : preRunEstimate.estimatedTokens;

  const councilTotalCost =
    view === "debate" && activeDebate
      ? activeDebate.estimatedCostUsd
      : liveProviders.length > 0
      ? preRunEstimate.estimatedCostUsd
      : 0;

  const navItems: Array<{
    id: ViewId;
    label: string;
    Icon: typeof FolderKanban;
    badge?: number;
  }> = [
    { id: "projects", label: "Projects", Icon: FolderKanban },
    { id: "studio", label: "Agent Studio", Icon: Bot },
    {
      id: "connections",
      label: "API Connections",
      Icon: KeyRound,
      badge: liveProviders.length,
    },
    { id: "usage", label: "Usage & Costs", Icon: BarChart3 },
  ];

  const modelGroups = useMemo(() => {
    const freeCloud = PROVIDERS.filter((p) => p.tier === "free_cloud");
    const local = PROVIDERS.filter((p) => p.tier === "local");
    const connected = connections.filter((c) => c.connected);
    return { freeCloud, local, connected };
  }, [connections]);

  return (
    <div className="flex h-screen w-full overflow-hidden bg-[var(--bg)] text-[var(--text)]">
      {/* Mobile Sidebar Backdrop */}
      <AnimatePresence>
        {mobileNavOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            onClick={() => setMobileNavOpen(false)}
            className="fixed inset-0 z-30 bg-black/60 backdrop-blur-sm lg:hidden"
          />
        )}
      </AnimatePresence>

      {/* LEFT SIDEBAR — 250px fixed on desktop */}
      <aside
        className={`no-print fixed inset-y-0 left-0 z-40 w-[250px] shrink-0 border-r border-[var(--border)] bg-[var(--sidebar)] flex flex-col transition-transform duration-200 ease-out lg:static lg:translate-x-0 ${
          mobileNavOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        {/* Brand */}
        <div className="h-16 px-4 flex items-center justify-between border-b border-[var(--border)]">
          <button
            type="button"
            onClick={() => {
              setView("home");
              setMobileNavOpen(false);
            }}
            className="flex items-center gap-2.5 text-left"
          >
            <CouncilLogo />
            <div>
              <div className="text-[14px] font-semibold tracking-tight text-[var(--text)] leading-tight">
                Council AI
              </div>
              <div className="text-[11px] text-[var(--muted)] leading-tight">
                Multi-agent workspace
              </div>
            </div>
          </button>
          <button
            type="button"
            onClick={() => setMobileNavOpen(false)}
            className="lg:hidden h-8 w-8 rounded-lg flex items-center justify-center text-[var(--muted)] hover:bg-white/5 hover:text-[var(--text)]"
            aria-label="Close navigation"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* New Debate + Search */}
        <div className="p-4 space-y-3">
          <button
            type="button"
            onClick={() => {
              setView("home");
              setActiveDebate(null);
              setErrorMsg(null);
              setMobileNavOpen(false);
            }}
            className="w-full h-10 inline-flex items-center justify-center gap-2 rounded-xl bg-[#8B5CF6] hover:bg-[#7C3AED] active:scale-[0.99] text-[13px] font-medium text-white shadow-[0_8px_24px_-8px_rgba(139,92,246,0.65)] transition-all duration-150"
          >
            <Plus className="h-4 w-4" />
            New Debate
          </button>

          <div className="relative">
            <Search className="h-3.5 w-3.5 text-[var(--muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search debates..."
              className="w-full h-9 rounded-xl border border-[var(--border)] bg-[var(--bg)] pl-8 pr-3 text-[12px] text-[var(--text)] placeholder:text-[var(--muted)] focus:outline-none focus:border-[#8B5CF6] transition-colors"
            />
          </div>
        </div>

        {/* Recent Debates */}
        <div className="flex-1 overflow-y-auto px-3 pb-3">
          <div className="px-2 pb-2 text-[11px] font-medium uppercase tracking-wider text-[var(--muted)]">
            Recent Debates
          </div>
          {filteredDebates.length === 0 ? (
            <div className="mx-1 rounded-xl border border-dashed border-[var(--border)] px-3 py-4 text-center">
              <MessageSquare className="h-4 w-4 text-[var(--muted)] mx-auto mb-1.5 opacity-60" />
              <p className="text-[11px] text-[var(--muted)]">
                No debates yet
              </p>
            </div>
          ) : (
            <div className="space-y-1">
              {filteredDebates.slice(0, 15).map((d) => {
                const isActive = activeDebate?.id === d.id && view === "debate";
                return (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => {
                      setActiveDebate(d);
                      setView("debate");
                      setMobileNavOpen(false);
                    }}
                    className={`w-full flex items-center gap-2 text-left rounded-xl px-2.5 py-2 text-[12px] transition-colors ${
                      isActive
                        ? "bg-[#8B5CF6]/15 text-[var(--text)] border border-[#8B5CF6]/30"
                        : "text-[var(--muted)] hover:bg-white/5 hover:text-[var(--text)] border border-transparent"
                    }`}
                  >
                    <MessageSquare className="h-3.5 w-3.5 shrink-0 opacity-70" />
                    <span className="truncate">{d.title}</span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Workspace Nav */}
          <div className="mt-5 px-2 pb-2 text-[11px] font-medium uppercase tracking-wider text-[var(--muted)]">
            Workspace
          </div>
          <nav className="space-y-1">
            {navItems.map(({ id, label, Icon, badge }) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setView(id);
                  setMobileNavOpen(false);
                }}
                className={`w-full h-9 flex items-center gap-2.5 rounded-xl px-2.5 text-[13px] font-medium transition-colors ${
                  view === id
                    ? "bg-[#18181B] text-[var(--text)] border border-[var(--border)]"
                    : "text-[var(--muted)] hover:bg-white/5 hover:text-[var(--text)] border border-transparent"
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="truncate">{label}</span>
                {typeof badge === "number" && (
                  <span
                    className={`ml-auto rounded-full px-2 py-0.5 text-[10px] font-medium ${
                      badge > 0
                        ? "bg-[#10B981]/15 text-[#10B981]"
                        : "bg-white/5 text-[var(--muted)]"
                    }`}
                  >
                    {badge}
                  </span>
                )}
              </button>
            ))}
          </nav>
        </div>

        {/* Bottom Settings + User Profile */}
        <div className="border-t border-[var(--border)] p-3 space-y-1.5">
          <button
            type="button"
            onClick={() => {
              setView("settings");
              setMobileNavOpen(false);
            }}
            className={`w-full h-9 flex items-center gap-2.5 rounded-xl px-2.5 text-[13px] font-medium transition-colors ${
              view === "settings"
                ? "bg-[#18181B] text-[var(--text)] border border-[var(--border)]"
                : "text-[var(--muted)] hover:bg-white/5 hover:text-[var(--text)] border border-transparent"
            }`}
          >
            <Settings className="h-4 w-4 shrink-0" />
            <span>Settings</span>
          </button>

          <div className="flex items-center gap-2.5 rounded-xl bg-[var(--card)] border border-[var(--border)] px-2.5 py-2">
            <div className="h-7 w-7 rounded-full bg-gradient-to-br from-[#6366F1] to-[#8B5CF6] flex items-center justify-center shrink-0">
              <User className="h-3.5 w-3.5 text-white" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[12px] font-medium text-[var(--text)] truncate leading-tight">
                Workspace Owner
              </div>
              <div className="text-[10px] text-[var(--muted)] truncate leading-tight">
                {liveProviders.length > 0
                  ? `${liveProviders.length} provider${liveProviders.length === 1 ? "" : "s"} active`
                  : "Demo Mode"}
              </div>
            </div>
          </div>
        </div>
      </aside>

      {/* CENTRE WORKSPACE — Flexible */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="no-print h-16 border-b border-[var(--border)] bg-[var(--bg)]/85 backdrop-blur-md px-4 sm:px-6 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden h-9 w-9 rounded-xl border border-[var(--border)] bg-[var(--card)] flex items-center justify-center text-[var(--muted)] hover:text-[var(--text)]"
              aria-label="Open navigation"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="flex items-center gap-2 text-[12px] text-[var(--muted)] truncate">
              <span
                className={`h-2 w-2 rounded-full shrink-0 ${
                  liveProviders.length > 0 ? "bg-[#10B981]" : "bg-[#F59E0B]"
                }`}
              />
              {liveProviders.length > 0 ? (
                <span className="truncate">
                  <strong className="font-medium text-[var(--text)]">
                    {liveProviders.length}
                  </strong>{" "}
                  live AI provider{liveProviders.length === 1 ? "" : "s"} connected
                </span>
              ) : (
                <span className="truncate">
                  Demo Mode active ·{" "}
                  <button
                    type="button"
                    onClick={() => setView("connections")}
                    className="text-[#8B5CF6] hover:text-[#A78BFA] font-medium hover:underline"
                  >
                    Connect API keys
                  </button>
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setView("connections")}
              className="hidden sm:inline-flex h-9 items-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--card)] hover:bg-[var(--card-hover)] px-3 text-[12px] font-medium text-[var(--text)] transition-colors"
            >
              <KeyRound className="h-3.5 w-3.5 text-[#8B5CF6]" />
              API Keys
            </button>
            <button
              type="button"
              onClick={() => setTheme((t) => (t === "dark" ? "light" : "dark"))}
              className="h-9 w-9 rounded-xl border border-[var(--border)] bg-[var(--card)] hover:bg-[var(--card-hover)] flex items-center justify-center text-[var(--muted)] hover:text-[var(--text)] transition-colors"
              aria-label="Toggle color theme"
            >
              {theme === "dark" ? (
                <Sun className="h-4 w-4" />
              ) : (
                <Moon className="h-4 w-4" />
              )}
            </button>
          </div>
        </header>

        {/* Scrollable Content Area */}
        <main className="flex-1 overflow-y-auto px-4 sm:px-8 py-6 sm:py-8">
          <div className="w-full max-w-[960px] mx-auto">
            {errorMsg && (
              <div className="mb-6 flex items-center justify-between gap-3 rounded-2xl border border-[#F43F5E]/35 bg-[#F43F5E]/10 px-4 py-3 text-[13px] text-[#FDA4AF]">
                <span>{errorMsg}</span>
                <button
                  type="button"
                  onClick={() => setErrorMsg(null)}
                  className="p-1 rounded-lg hover:bg-white/10"
                  aria-label="Dismiss error"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            )}

            <AnimatePresence mode="wait">
              {view === "home" && (
                <motion.div
                  key="home"
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  transition={{ duration: 0.2, ease: "easeOut" }}
                  className="flex flex-col items-center justify-center min-h-[calc(100vh-9rem)] gap-8"
                >
                  {/* Welcome Heading */}
                  <div className="text-center space-y-3 max-w-2xl">
                    <h1 className="text-3xl sm:text-[42px] font-semibold tracking-[-0.03em] leading-[1.12] text-[var(--text)]">
                      What should we solve today?
                    </h1>
                    <p className="text-[15px] sm:text-[16px] text-[var(--muted)] leading-relaxed">
                      Bring multiple AI minds together to find a better answer.
                    </p>
                  </div>

                  {/* Premium Prompt Composer — max 800px, min 180px, rounded 20px */}
                  <div className="w-full max-w-[800px] rounded-[20px] border border-[var(--border)] bg-[var(--card)] shadow-[0_24px_64px_-24px_rgba(0,0,0,0.75)] transition-all duration-200 focus-within:border-[#8B5CF6]/70 focus-within:shadow-[0_0_0_3px_rgba(139,92,246,0.14),0_24px_64px_-20px_rgba(139,92,246,0.22)]">
                    <div className="p-4 sm:p-5 flex flex-col min-h-[180px]">
                      <textarea
                        value={taskPrompt}
                        onChange={(e) => setTaskPrompt(e.target.value)}
                        onKeyDown={(e) => {
                          if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                            e.preventDefault();
                            handleStartDebate();
                          }
                        }}
                        rows={4}
                        placeholder="Describe a decision, research question, coding challenge, or strategy to debate..."
                        className="flex-1 w-full resize-none bg-transparent text-[15px] leading-relaxed text-[var(--text)] placeholder:text-[#71717A] focus:outline-none focus-visible:outline-none"
                      />

                      {/* Attached Files */}
                      {uploadedDocs.length > 0 && (
                        <div className="flex flex-wrap gap-2 mt-3 mb-1">
                          {uploadedDocs.map((doc) => (
                            <span
                              key={doc.id}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-[#22D3EE]/30 bg-[#22D3EE]/10 px-2.5 py-1 text-[11px] font-medium text-[#67E8F9]"
                            >
                              <FileText className="h-3 w-3" />
                              {doc.filename} ({doc.chunkCount} chunks)
                              <button
                                type="button"
                                onClick={() =>
                                  setUploadedDocs((prev) =>
                                    prev.filter((d) => d.id !== doc.id)
                                  )
                                }
                                className="hover:text-white"
                                aria-label={`Remove ${doc.filename}`}
                              >
                                <X className="h-3 w-3" />
                              </button>
                            </span>
                          ))}
                        </div>
                      )}

                      {/* Integrated Composer Toolbar */}
                      <div className="mt-4 pt-3.5 border-t border-[var(--border)] flex flex-wrap items-center justify-between gap-2.5">
                        <div className="flex flex-wrap items-center gap-2">
                          {/* Hidden native input + styled attachment button */}
                          <input
                            ref={fileInputRef}
                            type="file"
                            className="hidden"
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              if (f) handleFileUpload(f);
                              e.target.value = "";
                            }}
                          />
                          <button
                            type="button"
                            onClick={() => fileInputRef.current?.click()}
                            disabled={uploading}
                            className="h-8 px-2.5 inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] hover:bg-[var(--card-hover)] text-[12px] font-medium text-[var(--muted)] hover:text-[var(--text)] transition-colors"
                          >
                            <Paperclip className="h-3.5 w-3.5" />
                            <span>{uploading ? "Uploading..." : "Attach"}</span>
                          </button>

                          {/* Grouped Model Selector */}
                          <div className="relative">
                            <select
                              value={selectedModelKey}
                              onChange={(e) => setSelectedModelKey(e.target.value)}
                              aria-label="Select model"
                              className="h-8 appearance-none rounded-lg border border-[var(--border)] bg-[var(--bg)] pl-2.5 pr-7 text-[12px] font-medium text-[var(--text)] hover:border-[var(--border-strong)] transition-colors"
                            >
                              <option value="auto_free">Auto Free — Recommended (FREE)</option>
                              <optgroup label="Free Cloud Models">
                                {modelGroups.freeCloud.map((p) => (
                                  <option key={p.id} value={`${p.id}::auto-free`}>
                                    {p.shortName} · Dynamic Free (FREE)
                                  </option>
                                ))}
                              </optgroup>
                              <optgroup label="Local AI Models">
                                {modelGroups.local.map((p) => (
                                  <option key={p.id} value={`${p.id}::auto-local`}>
                                    {p.shortName} · Local (LOCAL)
                                  </option>
                                ))}
                              </optgroup>
                              {modelGroups.connected.length > 0 && (
                                <optgroup label="Connected Models">
                                  {modelGroups.connected.map((c) => (
                                    <option
                                      key={`conn-${c.provider}`}
                                      value={`${c.provider}::${c.selectedModel}`}
                                    >
                                      {c.provider} · {c.selectedModel} ({c.healthBadge})
                                    </option>
                                  ))}
                                </optgroup>
                              )}
                              <optgroup label="Custom Model">
                                <option value="custom::custom-model">
                                  Custom Endpoint (TEST REQUIRED)
                                </option>
                              </optgroup>
                            </select>
                            <ChevronDown className="h-3.5 w-3.5 text-[var(--muted)] pointer-events-none absolute right-2 top-1/2 -translate-y-1/2" />
                          </div>

                          {/* Debate Mode Selector */}
                          <div className="relative">
                            <select
                              value={mode}
                              onChange={(e) =>
                                handleModeChange(e.target.value as DebateModeId)
                              }
                              aria-label="Select debate mode"
                              className="h-8 appearance-none rounded-lg border border-[var(--border)] bg-[var(--bg)] pl-2.5 pr-7 text-[12px] font-medium text-[var(--text)] hover:border-[var(--border-strong)] transition-colors"
                            >
                              {DEBATE_MODES.map((m) => (
                                <option key={m.id} value={m.id}>
                                  {m.name}
                                </option>
                              ))}
                            </select>
                            <ChevronDown className="h-3.5 w-3.5 text-[var(--muted)] pointer-events-none absolute right-2 top-1/2 -translate-y-1/2" />
                          </div>

                          {/* Web Search Toggle */}
                          <button
                            type="button"
                            onClick={() => setWebSearchEnabled((v) => !v)}
                            className={`h-8 px-2.5 inline-flex items-center gap-1.5 rounded-lg border text-[12px] font-medium transition-colors ${
                              webSearchEnabled
                                ? "border-[#6366F1]/50 bg-[#6366F1]/15 text-[#C7D2FE]"
                                : "border-[var(--border)] bg-[var(--bg)] text-[var(--muted)] hover:text-[var(--text)]"
                            }`}
                          >
                            <Globe className="h-3.5 w-3.5" />
                            <span>Web</span>
                          </button>

                          {/* Expandable Advanced Settings Toggle */}
                          <button
                            type="button"
                            aria-label="Toggle advanced settings"
                            onClick={() => setShowAdvanced((v) => !v)}
                            className={`h-8 px-2.5 inline-flex items-center gap-1.5 rounded-lg border text-[12px] font-medium transition-colors ${
                              showAdvanced
                                ? "border-[#8B5CF6]/50 bg-[#8B5CF6]/15 text-[#DDD6FE]"
                                : "border-[var(--border)] bg-[var(--bg)] text-[var(--muted)] hover:text-[var(--text)]"
                            }`}
                          >
                            <SlidersHorizontal className="h-3.5 w-3.5" />
                            <span className="hidden sm:inline">Advanced</span>
                          </button>
                        </div>

                        <div className="flex items-center gap-3 ml-auto">
                          <span className="text-[11px] font-mono text-[var(--muted)] hidden sm:inline tabular-nums">
                            {promptTokens > 0
                              ? `${formatTokens(promptTokens)} in · `
                              : ""}
                            ~{formatTokens(preRunEstimate.estimatedTokens)} est.
                          </span>

                          <button
                            type="button"
                            onClick={handleStartDebate}
                            disabled={starting}
                            className="h-9 px-4 inline-flex items-center gap-2 rounded-xl bg-[#8B5CF6] hover:bg-[#7C3AED] active:scale-[0.98] disabled:opacity-60 text-[13px] font-medium text-white shadow-[0_6px_20px_-6px_rgba(139,92,246,0.7)] transition-all duration-150"
                          >
                            <Sparkles className="h-3.5 w-3.5" />
                            <span>{starting ? "Starting..." : "Start Debate"}</span>
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Collapsible Advanced Settings Panel */}
                    <AnimatePresence initial={false}>
                      {showAdvanced && (
                        <motion.div
                          initial={{ height: 0, opacity: 0 }}
                          animate={{ height: "auto", opacity: 1 }}
                          exit={{ height: 0, opacity: 0 }}
                          transition={{ duration: 0.18, ease: "easeOut" }}
                          className="overflow-hidden border-t border-[var(--border)] bg-[var(--bg)]/50 rounded-b-[20px]"
                        >
                          <div className="p-4 sm:p-5 space-y-4">
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                              <div className="space-y-1.5">
                                <label className="text-[12px] font-medium text-[var(--muted)] flex items-center justify-between">
                                  <span>Discussion Rounds</span>
                                  <span className="font-mono text-[var(--text)]">
                                    {rounds}
                                  </span>
                                </label>
                                <input
                                  type="range"
                                  min={1}
                                  max={6}
                                  value={rounds}
                                  onChange={(e) =>
                                    setRounds(Number(e.target.value))
                                  }
                                  className="w-full accent-[#8B5CF6]"
                                />
                              </div>

                              <div className="space-y-1.5">
                                <label className="text-[12px] font-medium text-[var(--muted)] flex items-center justify-between">
                                  <span>Max Budget (USD)</span>
                                  <span className="font-mono text-[var(--text)]">
                                    ${maxBudgetUsd.toFixed(2)}
                                  </span>
                                </label>
                                <input
                                  type="range"
                                  min={0.5}
                                  max={10}
                                  step={0.5}
                                  value={maxBudgetUsd}
                                  onChange={(e) =>
                                    setMaxBudgetUsd(Number(e.target.value))
                                  }
                                  className="w-full accent-[#6366F1]"
                                />
                              </div>
                            </div>

                            <div className="space-y-2">
                              <div className="flex items-center gap-1.5 text-[12px] font-medium text-[var(--muted)]">
                                <Layers className="h-3.5 w-3.5" />
                                <span>
                                  Participating Agents ({selectedSlugs.length})
                                </span>
                              </div>
                              <div className="flex flex-wrap gap-2">
                                {agents.map((agent) => {
                                  const selected = selectedSlugs.includes(
                                    agent.slug
                                  );
                                  return (
                                    <button
                                      key={agent.id}
                                      type="button"
                                      onClick={() =>
                                        toggleAgentSlug(agent.slug)
                                      }
                                      className={`h-8 inline-flex items-center gap-2 rounded-full border pl-1.5 pr-3 text-[12px] font-medium transition-colors ${
                                        selected
                                          ? "border-[#8B5CF6]/50 bg-[#8B5CF6]/15 text-[var(--text)]"
                                          : "border-[var(--border)] bg-[var(--card)] text-[var(--muted)] hover:text-[var(--text)]"
                                      }`}
                                    >
                                      <AgentAvatar
                                        slug={agent.slug}
                                        color={agent.color}
                                        size="sm"
                                        className="h-5 w-5 border-0"
                                      />
                                      <span>
                                        {agent.name.replace(/^The\s+/i, "")}
                                      </span>
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>

                  {/* 6 Clean Suggestion Cards */}
                  <div className="w-full max-w-[800px] grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                    {SIX_SUGGESTIONS.map(({ title, description, prompt, mode: sugMode, color, Icon }) => (
                      <button
                        key={title}
                        type="button"
                        onClick={() => {
                          setTaskPrompt(prompt);
                          handleModeChange(sugMode);
                        }}
                        className="group text-left h-full rounded-[16px] border border-[var(--border)] bg-[var(--card)] hover:bg-[var(--card-hover)] hover:border-[var(--border-strong)] p-4 transition-all duration-150 hover:-translate-y-0.5 flex flex-col gap-2"
                      >
                        <div
                          className="h-8 w-8 rounded-lg flex items-center justify-center border shrink-0"
                          style={{
                            backgroundColor: `${color}14`,
                            borderColor: `${color}35`,
                            color,
                          }}
                        >
                          <Icon className="h-4 w-4" />
                        </div>
                        <div className="text-[13px] font-semibold text-[var(--text)] leading-snug">
                          {title}
                        </div>
                        <p className="text-[12px] text-[var(--muted)] leading-relaxed line-clamp-2">
                          {description}
                        </p>
                      </button>
                    ))}
                  </div>
                </motion.div>
              )}

              {view === "debate" && activeDebate && (
                <motion.div
                  key="debate"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.18 }}
                >
                  <DebateRoom
                    debate={activeDebate}
                    onControl={handleControl}
                    onReviewAgain={handleReviewAgain}
                    reviewing={reviewing}
                  />
                </motion.div>
              )}

              {view === "connections" && (
                <motion.div
                  key="connections"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.18 }}
                >
                  <ConnectionsPanel
                    connections={connections}
                    onRefresh={loadAll}
                  />
                </motion.div>
              )}

              {view === "studio" && (
                <motion.div
                  key="studio"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.18 }}
                >
                  <AgentStudioPanel agents={agents} onRefresh={loadAll} />
                </motion.div>
              )}

              {view === "usage" && (
                <motion.div
                  key="usage"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.18 }}
                >
                  <UsagePanel
                    summary={usageData.summary}
                    byProvider={usageData.byProvider}
                    logs={usageData.logs}
                    monthlyBudgetUsd={usageData.preferences.monthlyBudgetUsd}
                  />
                </motion.div>
              )}

              {view === "projects" && (
                <motion.div
                  key="projects"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.18 }}
                  className="space-y-6"
                >
                  <div>
                    <h2 className="text-xl font-semibold tracking-tight">
                      Projects
                    </h2>
                    <p className="text-[13px] text-[var(--muted)] mt-1">
                      Organize multi-agent research debates by initiative.
                    </p>
                  </div>
                  <form
                    onSubmit={handleCreateProject}
                    className="flex gap-2.5 max-w-md"
                  >
                    <input
                      type="text"
                      value={newProjectName}
                      onChange={(e) => setNewProjectName(e.target.value)}
                      placeholder="New project name..."
                      className="flex-1 h-10 rounded-xl border border-[var(--border)] bg-[var(--card)] px-3.5 text-[13px] text-[var(--text)] placeholder:text-[var(--muted)]"
                    />
                    <button
                      type="submit"
                      className="h-10 rounded-xl bg-[#8B5CF6] hover:bg-[#7C3AED] px-4 text-[13px] font-medium text-white transition-colors"
                    >
                      Create
                    </button>
                  </form>
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    {projects.map((p) => (
                      <div
                        key={p.id}
                        className="rounded-2xl border border-[var(--border)] bg-[var(--card)] p-5 space-y-2"
                        style={{ borderLeftWidth: 3, borderLeftColor: p.color }}
                      >
                        <h3 className="text-[14px] font-semibold text-[var(--text)]">
                          {p.name}
                        </h3>
                        <p className="text-[12px] text-[var(--muted)] leading-relaxed">
                          {p.description ||
                            "Project workspace for Council AI debates."}
                        </p>
                      </div>
                    ))}
                  </div>
                </motion.div>
              )}

              {view === "settings" && (
                <motion.div
                  key="settings"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.18 }}
                >
                  <SettingsPanel
                    theme={theme}
                    onToggleTheme={() =>
                      setTheme((t) => (t === "dark" ? "light" : "dark"))
                    }
                  />
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </main>
      </div>

      {/* RIGHT SIDEBAR — LIVE AI COUNCIL PANEL (300px fixed on xl+) */}
      <aside className="no-print hidden xl:flex w-[300px] shrink-0 border-l border-[var(--border)] bg-[var(--sidebar)] flex-col">
        <div className="h-16 px-5 border-b border-[var(--border)] flex items-center justify-between">
          <div>
            <h2 className="text-[13px] font-semibold text-[var(--text)] leading-tight">
              Live AI Council
            </h2>
            <p className="text-[11px] text-[var(--muted)] leading-tight mt-0.5">
              {rightCouncilAgents.length} agents assigned
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--card)] px-2.5 py-1 text-[10px] font-medium text-[var(--muted)]">
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                view === "debate" && activeDebate?.status === "running"
                  ? "bg-[#10B981] animate-pulse"
                  : "bg-[#8B5CF6]"
              }`}
            />
            {view === "debate" && activeDebate?.status === "running"
              ? "Active"
              : "Ready"}
          </span>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
          {rightCouncilAgents.map((entry) => {
            const meta = STATUS_META[entry.status] ?? STATUS_META.waiting;
            return (
              <div
                key={entry.agent.slug}
                className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-3 space-y-2.5 transition-colors hover:border-[var(--border-strong)]"
              >
                <div className="flex items-start gap-2.5">
                  <div className="relative">
                    <AgentAvatar
                      slug={entry.agent.slug}
                      color={entry.agent.color}
                      size="md"
                    />
                    <span
                      className={`absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-[var(--card)] ${meta.dot}`}
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[13px] font-medium text-[var(--text)] truncate leading-tight">
                        {entry.agent.name}
                      </span>
                      <span className={`text-[10px] font-medium shrink-0 ${meta.text}`}>
                        {meta.label}
                      </span>
                    </div>
                    <div className="text-[11px] font-mono text-[var(--muted)] truncate mt-0.5">
                      {entry.agent.model}
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between pt-2 border-t border-[var(--border)] text-[11px]">
                  <span className="text-[var(--muted)] truncate pr-2">
                    {entry.error ? "Provider error" : meta.activity}
                  </span>
                  <span className="font-mono text-[var(--text)] tabular-nums shrink-0">
                    {formatTokens(entry.tokensUsed)} tok
                  </span>
                </div>
              </div>
            );
          })}
        </div>

        {/* Estimated Cost Summary pinned at bottom */}
        <div className="border-t border-[var(--border)] p-4 bg-[var(--card)]/50 space-y-2">
          <div className="flex items-center justify-between text-[12px]">
            <span className="text-[var(--muted)]">
              {view === "debate" && activeDebate
                ? "Tokens consumed"
                : "Est. max tokens"}
            </span>
            <span className="font-mono font-medium text-[var(--text)] tabular-nums">
              {formatTokens(councilTotalTokens)}
            </span>
          </div>
          <div className="flex items-center justify-between text-[12px]">
            <span className="text-[var(--muted)]">
              {view === "debate" && activeDebate
                ? "Session cost"
                : "Est. cost"}
            </span>
            <span className="font-mono font-semibold text-[#10B981] tabular-nums">
              ₹0.00 / {liveProviders.length > 0 ? formatCurrency(councilTotalCost) : "$0.00"}
            </span>
          </div>
          <div className="pt-1 text-[10px] text-[var(--muted)] leading-snug">
            Budget cap:{" "}
            <span className="font-mono text-[var(--text)]">
              ${(activeDebate?.maxBudgetUsd ?? maxBudgetUsd).toFixed(2)}
            </span>{" "}
            · Mode:{" "}
            <span className="capitalize text-[var(--text)]">
              {activeDebate?.mode ?? mode}
            </span>
          </div>
        </div>
      </aside>
    </div>
  );
}
