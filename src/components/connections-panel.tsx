"use client";

import { useState } from "react";
import {
  CheckCircle2,
  CreditCard,
  ExternalLink,
  Eye,
  EyeOff,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Trash2,
  XCircle,
} from "lucide-react";
import { PROVIDERS } from "@/lib/constants";
import type {
  ApiConnectionStatus,
  DiscoveredModel,
  ModelBadge,
  ProviderId,
} from "@/lib/types";

const BADGE_STYLES: Record<ModelBadge, string> = {
  FREE: "bg-[#10B981]/15 text-[#10B981] border-[#10B981]/30",
  LOCAL: "bg-[#22D3EE]/15 text-[#22D3EE] border-[#22D3EE]/30",
  AVAILABLE: "bg-[#6366F1]/15 text-[#A5B4FC] border-[#6366F1]/30",
  "QUOTA REACHED": "bg-[#F59E0B]/15 text-[#FCD34D] border-[#F59E0B]/30",
  UNAVAILABLE: "bg-[#F43F5E]/15 text-[#FDA4AF] border-[#F43F5E]/30",
  PAID: "bg-zinc-500/15 text-zinc-300 border-zinc-500/30",
  "TEST REQUIRED": "bg-[#F59E0B]/15 text-[#F59E0B] border-[#F59E0B]/30",
};

export function ConnectionsPanel({
  connections,
  onRefresh,
}: {
  connections: ApiConnectionStatus[];
  onRefresh: () => Promise<void>;
}) {
  const [draftKeys, setDraftKeys] = useState<Record<string, string>>({});
  const [draftUrls, setDraftUrls] = useState<Record<string, string>>({});
  const [draftModels, setDraftModels] = useState<Record<string, string>>({});
  const [freeConfirmed, setFreeConfirmed] = useState<Record<string, boolean>>({});
  const [visibleKey, setVisibleKey] = useState<Record<string, boolean>>({});
  const [discovered, setDiscovered] = useState<Record<string, DiscoveredModel[]>>({});
  const [busyProvider, setBusyProvider] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<Record<string, { ok: boolean; text: string }>>({});
  const [creditInfo, setCreditInfo] = useState<{
    summary: string;
    recommendation: string;
    officialLinks: { billingAndCredits: string; usageDashboard: string; createApiKey: string };
  } | null>(null);

  const getConn = (id: ProviderId) => connections.find((c) => c.provider === id);

  const handleSave = async (providerId: ProviderId) => {
    setBusyProvider(`save:${providerId}`);
    try {
      const def = PROVIDERS.find((p) => p.id === providerId)!;
      const conn = getConn(providerId);
      const res = await fetch("/api/providers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider: providerId,
          apiKey: draftKeys[providerId]?.trim() || undefined,
          baseUrl: draftUrls[providerId]?.trim() || conn?.baseUrl || def.defaultBaseUrl,
          selectedModel:
            draftModels[providerId] || conn?.selectedModel || def.models[0]?.id,
          isEnabled: def.tier !== "paid",
          freeConfirmed: freeConfirmed[providerId] ?? conn?.freeConfirmed ?? false,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback((f) => ({
          ...f,
          [providerId]: { ok: false, text: data.error || "Failed to save" },
        }));
      } else {
        setDraftKeys((d) => ({ ...d, [providerId]: "" }));
        setFeedback((f) => ({
          ...f,
          [providerId]: {
            ok: true,
            text: "Encrypted and saved server-side. Click Test Connection to verify.",
          },
        }));
        await onRefresh();
      }
    } finally {
      setBusyProvider(null);
    }
  };

  const handleTest = async (providerId: ProviderId) => {
    setBusyProvider(`test:${providerId}`);
    try {
      const conn = getConn(providerId);
      const res = await fetch("/api/providers/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider: providerId,
          apiKey: draftKeys[providerId]?.trim() || undefined,
          baseUrl: draftUrls[providerId]?.trim() || undefined,
          model: draftModels[providerId] || conn?.selectedModel,
        }),
      });
      const data = await res.json();
      if (Array.isArray(data.discoveredModels)) {
        setDiscovered((prev) => ({ ...prev, [providerId]: data.discoveredModels }));
      }
      setFeedback((f) => ({
        ...f,
        [providerId]: { ok: Boolean(data.ok), text: data.message || "Test complete." },
      }));
      await onRefresh();
    } finally {
      setBusyProvider(null);
    }
  };

  const handleDiscoverModels = async (providerId: ProviderId) => {
    setBusyProvider(`models:${providerId}`);
    try {
      const res = await fetch(`/api/providers/models?provider=${providerId}`);
      const data = await res.json();
      if (data.error) {
        setFeedback((f) => ({ ...f, [providerId]: { ok: false, text: data.error } }));
      } else {
        setDiscovered((prev) => ({ ...prev, [providerId]: data.models ?? [] }));
        setFeedback((f) => ({
          ...f,
          [providerId]: {
            ok: true,
            text: `Discovered ${data.count ?? 0} live model${data.count === 1 ? "" : "s"} from official API.`,
          },
        }));
      }
    } finally {
      setBusyProvider(null);
    }
  };

  const handleRemove = async (providerId: ProviderId) => {
    setBusyProvider(`del:${providerId}`);
    try {
      await fetch(`/api/providers?provider=${providerId}`, { method: "DELETE" });
      setDraftKeys((d) => ({ ...d, [providerId]: "" }));
      setFeedback((f) => ({
        ...f,
        [providerId]: { ok: true, text: "Saved credentials removed." },
      }));
      await onRefresh();
    } finally {
      setBusyProvider(null);
    }
  };

  const handleCheckOpenAICredits = async () => {
    setBusyProvider("openai-credits");
    try {
      const res = await fetch("/api/providers/openai-credits");
      if (res.ok) {
        const data = await res.json();
        setCreditInfo(data);
      }
    } finally {
      setBusyProvider(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-[var(--border)] bg-[var(--card)] p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold tracking-tight">API Connections</h2>
          <p className="text-[13px] text-[var(--muted)] mt-0.5">
            Auto Free mode is active (₹0 protection). Keys are encrypted server-side with AES-256-GCM.
          </p>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-[#10B981]/15 border border-[#10B981]/30 text-[#10B981] px-3 py-1 text-[11px] font-medium">
          <ShieldCheck className="h-3.5 w-3.5" /> Strict ₹0 Free-Tier Guard
        </span>
      </div>

      {/* Dedicated OpenAI ChatGPT Account & Credits Info Card */}
      <div className="rounded-2xl border border-[#10B981]/25 bg-[var(--card)] p-5 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-xl bg-[#10B981]/15 border border-[#10B981]/35 flex items-center justify-center text-[#10B981]">
              <CreditCard className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-[14px] font-semibold">
                  OpenAI / ChatGPT Account Integration
                </h3>
                <span className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${BADGE_STYLES.PAID}`}>
                  DISABLED IN AUTO FREE
                </span>
              </div>
              <p className="text-[12px] text-[var(--muted)] mt-0.5">
                Official authentication only. Never extracts ChatGPT cookies or session tokens.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleCheckOpenAICredits}
              disabled={busyProvider === "openai-credits"}
              className="h-8 px-3 rounded-lg border border-[var(--border)] bg-[var(--bg)] hover:bg-[var(--card-hover)] text-[12px] font-medium inline-flex items-center gap-1.5"
            >
              {busyProvider === "openai-credits" && (
                <Loader2 className="h-3 w-3 animate-spin" />
              )}
              Check API Credit Eligibility
            </button>
            <a
              href="https://platform.openai.com/settings/organization/billing/overview"
              target="_blank"
              rel="noopener noreferrer"
              className="h-8 px-3 rounded-lg border border-[var(--border)] bg-[var(--bg)] hover:bg-[var(--card-hover)] text-[12px] font-medium inline-flex items-center gap-1.5"
            >
              Open API Dashboard <ExternalLink className="h-3 w-3" />
            </a>
            <a
              href="https://platform.openai.com/api-keys"
              target="_blank"
              rel="noopener noreferrer"
              className="h-8 px-3 rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] text-white text-[12px] font-medium inline-flex items-center gap-1.5"
            >
              Create API Key <ExternalLink className="h-3 w-3" />
            </a>
          </div>
        </div>

        {creditInfo && (
          <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)]/70 p-3.5 text-[12px] space-y-1.5">
            <p className="text-[var(--text)] leading-relaxed">{creditInfo.summary}</p>
            <p className="text-[var(--muted)] leading-relaxed">
              {creditInfo.recommendation}
            </p>
          </div>
        )}
      </div>

      {/* Provider Cards Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {PROVIDERS.map((def) => {
          const conn = getConn(def.id);
          const fb = feedback[def.id];
          const liveModels = discovered[def.id] ?? conn?.discoveredModels ?? [];
          const selectedModel =
            draftModels[def.id] || conn?.selectedModel || def.models[0]?.id || "";
          const baseUrl =
            draftUrls[def.id] ?? conn?.baseUrl ?? def.defaultBaseUrl ?? "";
          const badge = conn?.healthBadge ?? (def.tier === "paid" ? "PAID" : "TEST REQUIRED");

          return (
            <div
              key={def.id}
              className="rounded-2xl border border-[var(--border)] bg-[var(--card)] p-5 flex flex-col gap-3.5"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div
                    className="h-10 w-10 rounded-xl flex items-center justify-center font-bold text-xs border shrink-0"
                    style={{
                      backgroundColor: `${def.accentColor}1a`,
                      borderColor: `${def.accentColor}45`,
                      color: def.accentColor,
                    }}
                  >
                    {def.shortName.slice(0, 2).toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-[14px] font-semibold truncate">{def.name}</h3>
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${BADGE_STYLES[badge]}`}
                      >
                        {badge}
                      </span>
                      {conn?.connected && (
                        <span className="rounded-full bg-[#10B981]/15 text-[#10B981] px-2 py-0.5 text-[10px] font-medium">
                          Verified
                        </span>
                      )}
                    </div>
                    <p className="text-[12px] text-[var(--muted)] mt-0.5 line-clamp-2">
                      {def.description}
                    </p>
                  </div>
                </div>
                <a
                  href={def.dashboardUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[12px] text-[#22D3EE] hover:underline inline-flex items-center gap-1 shrink-0"
                >
                  Keys <ExternalLink className="h-3 w-3" />
                </a>
              </div>

              {def.requiresApiKey && (
                <div>
                  <label className="block text-[11px] text-[var(--muted)] mb-1">
                    API Key {conn?.maskedKey ? `(saved: ${conn.maskedKey})` : ""}
                  </label>
                  <div className="relative">
                    <input
                      type={visibleKey[def.id] ? "text" : "password"}
                      value={draftKeys[def.id] || ""}
                      onChange={(e) =>
                        setDraftKeys((d) => ({ ...d, [def.id]: e.target.value }))
                      }
                      placeholder={conn?.maskedKey || `Enter ${def.envVar}...`}
                      className="w-full h-9 rounded-xl border border-[var(--border)] bg-[var(--bg)] pl-3 pr-9 text-[12px] font-mono text-[var(--text)] focus:outline-none focus:border-[#8B5CF6]"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setVisibleKey((v) => ({ ...v, [def.id]: !v[def.id] }))
                      }
                      aria-label="Toggle API key visibility"
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--muted)] hover:text-[var(--text)]"
                    >
                      {visibleKey[def.id] ? (
                        <EyeOff className="h-3.5 w-3.5" />
                      ) : (
                        <Eye className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>
                </div>
              )}

              {def.id === "gemini" && (
                <label className="flex items-start gap-2 rounded-xl border border-[#22D3EE]/25 bg-[#22D3EE]/5 px-3 py-2 text-[11px] text-[var(--muted)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={freeConfirmed.gemini ?? conn?.freeConfirmed ?? false}
                    onChange={(e) =>
                      setFreeConfirmed((prev) => ({
                        ...prev,
                        gemini: e.target.checked,
                      }))
                    }
                    className="mt-0.5 accent-[#22D3EE]"
                  />
                  <span>
                    I confirm this Google AI Studio project is on the{" "}
                    <strong className="text-[var(--text)]">Free Tier with billing disabled</strong>.
                  </span>
                </label>
              )}

              {(def.id === "ollama" || def.id === "lmstudio" || def.id === "custom") && (
                <div>
                  <label className="block text-[11px] text-[var(--muted)] mb-1">
                    Local / Endpoint Base URL
                  </label>
                  <input
                    value={baseUrl}
                    onChange={(e) =>
                      setDraftUrls((d) => ({ ...d, [def.id]: e.target.value }))
                    }
                    placeholder={def.defaultBaseUrl || "http://localhost:11434"}
                    className="w-full h-9 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 text-[12px] font-mono text-[var(--text)] focus:outline-none focus:border-[#8B5CF6]"
                  />
                </div>
              )}

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-[11px] text-[var(--muted)]">
                    Model ({liveModels.length > 0 ? `${liveModels.length} live discovered` : "Dynamic"})
                  </label>
                  <button
                    type="button"
                    onClick={() => handleDiscoverModels(def.id)}
                    disabled={busyProvider !== null}
                    className="text-[11px] text-[#22D3EE] hover:underline inline-flex items-center gap-1"
                  >
                    <RefreshCw
                      className={`h-3 w-3 ${busyProvider === `models:${def.id}` ? "animate-spin" : ""}`}
                    />
                    Refresh Models
                  </button>
                </div>
                <select
                  value={selectedModel}
                  onChange={(e) =>
                    setDraftModels((d) => ({ ...d, [def.id]: e.target.value }))
                  }
                  className="w-full h-9 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 text-[12px] text-[var(--text)] focus:outline-none focus:border-[#8B5CF6]"
                >
                  {def.models.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label} ({m.badge || "AUTO"})
                    </option>
                  ))}
                  {liveModels.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label} ({m.badge})
                    </option>
                  ))}
                </select>
              </div>

              {(fb || conn?.lastTestMessage) && (
                <div
                  className={`flex items-start gap-2 rounded-xl px-3 py-2 text-[12px] ${
                    (fb ? fb.ok : conn?.lastTestStatus === "ok")
                      ? "bg-[#10B981]/10 text-[#10B981]"
                      : "bg-[#F43F5E]/10 text-[#FDA4AF]"
                  }`}
                >
                  {(fb ? fb.ok : conn?.lastTestStatus === "ok") ? (
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                  ) : (
                    <XCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                  )}
                  <span>{fb ? fb.text : conn?.lastTestMessage}</span>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => handleSave(def.id)}
                  disabled={busyProvider !== null}
                  className="h-8 rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] disabled:opacity-50 px-3.5 text-[12px] font-medium text-white inline-flex items-center gap-1.5"
                >
                  {busyProvider === `save:${def.id}` && (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  )}
                  Save
                </button>
                <button
                  type="button"
                  onClick={() => handleTest(def.id)}
                  disabled={busyProvider !== null}
                  className="h-8 rounded-lg border border-[var(--border)] bg-[var(--bg)] hover:bg-[var(--card-hover)] px-3.5 text-[12px] font-medium inline-flex items-center gap-1.5"
                >
                  {busyProvider === `test:${def.id}` && (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  )}
                  Test Connection
                </button>
                {conn?.source === "ui" && (
                  <button
                    type="button"
                    onClick={() => handleRemove(def.id)}
                    disabled={busyProvider !== null}
                    className="ml-auto h-8 rounded-lg border border-[#F43F5E]/30 hover:bg-[#F43F5E]/10 px-2.5 text-[12px] text-[#FDA4AF] inline-flex items-center gap-1"
                  >
                    <Trash2 className="h-3 w-3" /> Remove
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
