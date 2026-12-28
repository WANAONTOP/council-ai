"use client";

import { useState } from "react";
import { Bot, Moon, Plus, Sun, Trash2 } from "lucide-react";
import { PROVIDERS } from "@/lib/constants";
import type { AgentConfig, ProviderId, UsageLogEntry } from "@/lib/types";
import { formatCurrency, formatTokens } from "@/lib/utils";

export function AgentStudioPanel({
  agents,
  onRefresh,
}: {
  agents: AgentConfig[];
  onRefresh: () => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [role, setRole] = useState("");
  const [avatar, setAvatar] = useState("🤖");
  const [color, setColor] = useState("#8B5CF6");
  const [provider, setProvider] = useState<ProviderId>("openai");
  const [model, setModel] = useState("gpt-4.1-mini");
  const [temperature, setTemperature] = useState(0.5);
  const [maxTokens, setMaxTokens] = useState(1200);
  const [systemInstructions, setSystemInstructions] = useState("");
  const [saving, setSaving] = useState(false);

  const selectedProvider = PROVIDERS.find((p) => p.id === provider)!;

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !role.trim() || !systemInstructions.trim()) return;
    setSaving(true);
    try {
      const slug = name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "_")
        .replace(/^_|_$/g, "");
      await fetch("/api/agents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          slug: slug || `custom_${Date.now()}`,
          name: name.trim(),
          role: role.trim(),
          avatar,
          color,
          provider,
          model,
          temperature,
          maxTokens,
          systemInstructions: systemInstructions.trim(),
          enabledTools: [],
        }),
      });
      setName("");
      setRole("");
      setSystemInstructions("");
      await onRefresh();
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    await fetch(`/api/agents?id=${encodeURIComponent(id)}`, { method: "DELETE" });
    await onRefresh();
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-semibold">Agent Studio</h2>
        <p className="text-sm text-[var(--muted)]">
          Inspect the built-in Council agents or design custom specialists with their own provider, model, and instructions.
        </p>
      </div>

      <form
        onSubmit={handleCreate}
        className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-5 space-y-4"
      >
        <div className="flex items-center gap-2 text-sm font-semibold">
          <Plus className="h-4 w-4 text-[#8B5CF6]" /> Create Custom Agent
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Agent name (e.g. UX Strategist)"
            className="rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-xs"
            required
          />
          <input
            value={role}
            onChange={(e) => setRole(e.target.value)}
            placeholder="Role badge (e.g. Design Critique)"
            className="rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-xs"
            required
          />
          <div className="flex gap-2">
            <input
              value={avatar}
              onChange={(e) => setAvatar(e.target.value)}
              className="w-16 text-center rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2 py-2 text-sm"
            />
            <input
              type="color"
              value={color}
              onChange={(e) => setColor(e.target.value)}
              className="h-9 w-12 rounded-lg border border-[var(--border)] bg-[var(--bg)] p-0.5 cursor-pointer"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <select
            value={provider}
            onChange={(e) => {
              const p = e.target.value as ProviderId;
              setProvider(p);
              const def = PROVIDERS.find((x) => x.id === p);
              if (def?.models[0]) setModel(def.models[0].id);
            }}
            className="rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-xs"
          >
            {PROVIDERS.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
          <select
            value={model}
            onChange={(e) => setModel(e.target.value)}
            className="rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-xs"
          >
            {selectedProvider.models.map((m) => (
              <option key={m.id} value={m.id}>{m.label}</option>
            ))}
          </select>
          <label className="flex items-center gap-2 text-xs text-[var(--muted)]">
            Temp: {temperature}
            <input
              type="range"
              min={0}
              max={1.5}
              step={0.05}
              value={temperature}
              onChange={(e) => setTemperature(Number(e.target.value))}
              className="flex-1 accent-[#8B5CF6]"
            />
          </label>
          <input
            type="number"
            min={256}
            max={8000}
            value={maxTokens}
            onChange={(e) => setMaxTokens(Number(e.target.value))}
            className="rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-xs"
            placeholder="Max tokens"
          />
        </div>

        <textarea
          value={systemInstructions}
          onChange={(e) => setSystemInstructions(e.target.value)}
          rows={3}
          placeholder="Custom system instructions defining how this agent thinks, critiques, and communicates…"
          className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-xs"
          required
        />

        <button
          type="submit"
          disabled={saving}
          className="rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] px-4 py-2 text-xs font-medium text-white"
        >
          {saving ? "Saving…" : "Save Custom Agent"}
        </button>
      </form>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {agents.map((agent) => (
          <div
            key={agent.id}
            className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-4 flex flex-col gap-2"
            style={{ borderTopWidth: 2, borderTopColor: agent.color }}
          >
            <div className="flex items-start justify-between">
              <div className="flex items-center gap-2.5">
                <span className="text-xl">{agent.avatar}</span>
                <div>
                  <div className="text-sm font-semibold">{agent.name}</div>
                  <div className="text-[11px] text-[var(--muted)]">{agent.role}</div>
                </div>
              </div>
              {!agent.isDefault && agent.id.startsWith("custom-") && (
                <button
                  onClick={() => handleDelete(agent.id)}
                  className="text-[var(--muted)] hover:text-[#F43F5E]"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            <p className="text-xs text-[var(--muted)] line-clamp-3">
              {agent.systemInstructions}
            </p>
            <div className="mt-auto pt-2 flex items-center justify-between text-[10px] font-mono text-[var(--muted)] border-t border-[var(--border)]">
              <span>{agent.provider} / {agent.model}</span>
              <span>t={agent.temperature}</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function UsagePanel({
  summary,
  byProvider,
  logs,
  monthlyBudgetUsd,
}: {
  summary: {
    totalDebates: number;
    totalTokens: number;
    totalCostUsd: number;
    monthlySpendUsd: number;
  };
  byProvider: Record<string, { tokens: number; cost: number; calls: number }>;
  logs: UsageLogEntry[];
  monthlyBudgetUsd: number;
}) {
  const pct = Math.min(100, (summary.monthlySpendUsd / Math.max(1, monthlyBudgetUsd)) * 100);
  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-lg font-semibold">Usage & Costs</h2>
        <p className="text-sm text-[var(--muted)]">
          Track live token consumption, provider spend, and monthly budget caps.
        </p>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          ["Total Debates", String(summary.totalDebates)],
          ["Total Tokens", formatTokens(summary.totalTokens)],
          ["Total Est. Cost", formatCurrency(summary.totalCostUsd)],
          ["Monthly Budget Used", `${formatCurrency(summary.monthlySpendUsd)} / ${formatCurrency(monthlyBudgetUsd)}`],
        ].map(([label, val]) => (
          <div key={label} className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-4">
            <div className="text-xs text-[var(--muted)]">{label}</div>
            <div className="text-xl font-semibold font-mono mt-1">{val}</div>
          </div>
        ))}
      </div>

      <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-4">
        <div className="flex items-center justify-between text-xs mb-2">
          <span className="text-[var(--muted)]">Monthly Budget Utilization</span>
          <span className="font-mono">{pct.toFixed(1)}%</span>
        </div>
        <div className="h-2 rounded-full bg-white/10 overflow-hidden">
          <div
            className="h-full rounded-full transition-all"
            style={{
              width: `${pct}%`,
              backgroundColor: pct > 85 ? "#F43F5E" : pct > 60 ? "#F59E0B" : "#10B981",
            }}
          />
        </div>
      </div>

      <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-4">
        <h3 className="text-sm font-semibold mb-3">Spend by Provider</h3>
        {Object.keys(byProvider).length === 0 ? (
          <p className="text-xs text-[var(--muted)]">No live provider usage logged yet.</p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {Object.entries(byProvider).map(([prov, stats]) => (
              <div key={prov} className="rounded-lg border border-[var(--border)] bg-[var(--bg)]/60 p-3 text-xs">
                <div className="font-semibold capitalize">{prov}</div>
                <div className="text-[var(--muted)] mt-1 font-mono">
                  {stats.calls} calls · {formatTokens(stats.tokens)} tok · {formatCurrency(stats.cost)}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] overflow-hidden">
        <div className="p-4 border-b border-[var(--border)] text-sm font-semibold">Recent API Calls</div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-[var(--bg)]/60 text-[var(--muted)] text-left">
              <tr>
                <th className="p-3">Provider / Model</th>
                <th className="p-3">Agent</th>
                <th className="p-3">Tokens</th>
                <th className="p-3">Est. Cost</th>
                <th className="p-3">Latency</th>
              </tr>
            </thead>
            <tbody>
              {logs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="p-4 text-[var(--muted)] text-center">
                    No calls logged yet.
                  </td>
                </tr>
              ) : (
                logs.slice(0, 20).map((l) => (
                  <tr key={l.id} className="border-t border-[var(--border)]">
                    <td className="p-3 font-mono">{l.provider} / {l.model}</td>
                    <td className="p-3">{l.agentKey || "—"}</td>
                    <td className="p-3 font-mono">{formatTokens(l.inputTokens + l.outputTokens)}</td>
                    <td className="p-3 font-mono">{formatCurrency(l.estimatedCostUsd)}</td>
                    <td className="p-3 font-mono">{l.latencyMs ? `${l.latencyMs}ms` : "—"}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export function SettingsPanel({
  theme,
  onToggleTheme,
}: {
  theme: "dark" | "light";
  onToggleTheme: () => void;
}) {
  return (
    <div className="space-y-5 max-w-2xl">
      <div>
        <h2 className="text-lg font-semibold">Settings</h2>
        <p className="text-sm text-[var(--muted)]">
          Appearance, safety defaults, and database configuration.
        </p>
      </div>

      <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-5 flex items-center justify-between">
        <div>
          <div className="text-sm font-semibold">Theme</div>
          <div className="text-xs text-[var(--muted)]">
            Switch between premium dark workspace and light mode.
          </div>
        </div>
        <button
          onClick={onToggleTheme}
          className="inline-flex items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] hover:bg-[var(--card-hover)] px-3.5 py-2 text-xs font-medium"
        >
          {theme === "dark" ? <Sun className="h-3.5 w-3.5 text-[#F59E0B]" /> : <Moon className="h-3.5 w-3.5 text-[#8B5CF6]" />}
          {theme === "dark" ? "Light Mode" : "Dark Mode"}
        </button>
      </div>

      <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-5 space-y-2 text-xs">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <Bot className="h-4 w-4 text-[#22D3EE]" /> Security & Privacy Architecture
        </div>
        <ul className="list-disc pl-5 space-y-1 text-[var(--muted)]">
          <li>API keys are encrypted server-side with AES-256-GCM and never written to browser storage.</li>
          <li>Uploaded documents and web search snippets are fenced as untrusted data to mitigate prompt injection.</li>
          <li>Outbound URLs are validated against SSRF to private network ranges (localhost allowed only for Ollama/Custom).</li>
          <li>Supabase PostgreSQL migration with 18 tables and Row Level Security is ready at <code className="font-mono">supabase/migrations/0001_initial_schema.sql</code>.</li>
        </ul>
      </div>
    </div>
  );
}
