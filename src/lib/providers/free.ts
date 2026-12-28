import type { DiscoveredModel, ProviderId } from "../types";

export const freeOnly = process.env.NEXT_PUBLIC_COUNCIL_FREE_ONLY !== "false";

// Preferred Gemini free-tier models in priority order (never includes discontinued gemini-2.5-pro)
export const PREFERRED_GEMINI_FREE_MODELS = [
  "gemini-3.5-flash-lite",
  "gemini-3.8-flash",
  "gemini-2.5-flash-lite",
  "gemini-2.0-flash-lite",
];

// Rate-limit cooldown tracker (in-memory per provider:model)
const cooldownMap = new Map<string, number>();

export function markModelCooldown(provider: ProviderId, model: string, ms = 60_000) {
  cooldownMap.set(`${provider}:${model}`, Date.now() + ms);
}

export function isModelOnCooldown(provider: ProviderId, model: string): boolean {
  const until = cooldownMap.get(`${provider}:${model}`);
  if (!until) return false;
  if (Date.now() > until) {
    cooldownMap.delete(`${provider}:${model}`);
    return false;
  }
  return true;
}

export function checkRoute(provider: string, base?: string, model?: string) {
  if (!freeOnly) return;
  if (provider === "gemini" || provider === "groq" || provider === "cerebras") return;
  if (provider === "openrouter") {
    if (!model || model === "auto-free" || model.endsWith(":free")) return;
    throw new Error("Auto Free blocks paid OpenRouter models. Select a :free model or Auto Free.");
  }
  if (
    provider === "ollama" &&
    /^http:\/\/(localhost|127\.0\.0\.1):11434(\/v1)?\/?$/.test(base || "http://localhost:11434") &&
    !String(model || "").includes(":cloud")
  ) {
    return;
  }
  if (
    provider === "lmstudio" &&
    /^http:\/\/(localhost|127\.0\.0\.1):1234(\/v1)?\/?$/.test(base || "http://127.0.0.1:1234/v1")
  ) {
    return;
  }
  throw new Error(
    `Auto Free (₹0 protection) blocked provider "${provider}". Connect a verified free-tier or local model.`
  );
}

export async function pickFree(
  apiKey: string,
  requested: string,
  signal?: AbortSignal
): Promise<string> {
  const models = await discoverGeminiModels(apiKey, signal);
  const availableIds = new Set(models.map((m) => m.id));

  // If user requested a specific approved model that is live & not on cooldown, use it
  if (
    requested &&
    requested !== "auto-free" &&
    PREFERRED_GEMINI_FREE_MODELS.includes(requested) &&
    availableIds.has(requested) &&
    !isModelOnCooldown("gemini", requested)
  ) {
    return requested;
  }

  // Otherwise pick the best available approved free-tier model not on cooldown
  const preferred = PREFERRED_GEMINI_FREE_MODELS.find(
    (id) => availableIds.has(id) && !isModelOnCooldown("gemini", id)
  );
  if (preferred) return preferred;

  // Fallback to any discovered flash-lite / flash model if available and not discontinued
  const dynamicFlash = models.find(
    (m) =>
      m.isFree &&
      /flash/i.test(m.id) &&
      !/2\.5-pro|1\.0|vision|embedding|imagen|tts/i.test(m.id) &&
      !isModelOnCooldown("gemini", m.id)
  );
  if (dynamicFlash) return dynamicFlash.id;

  // If all available are on cooldown, explain clearly
  const anyApproved = PREFERRED_GEMINI_FREE_MODELS.find((id) => availableIds.has(id));
  if (anyApproved) {
    throw new Error(
      `Free quota busy (cooldown active) for ${anyApproved}. Wait a moment or add another free provider (Groq, Cerebras, OpenRouter, Ollama).`
    );
  }

  throw new Error(
    "No approved Gemini free-tier model is currently available for this key. Check Google AI Studio and ensure your key is active."
  );
}

export async function discoverGeminiModels(
  apiKey: string,
  signal?: AbortSignal
): Promise<DiscoveredModel[]> {
  const available: DiscoveredModel[] = [];
  const seen = new Set<string>();
  let token = "";

  for (let i = 0; i < 5; i++) {
    const url = new URL("https://generativelanguage.googleapis.com/v1beta/models");
    url.searchParams.set("pageSize", "100");
    if (token) url.searchParams.set("pageToken", token);

    const response = await fetch(url, {
      headers: { "x-goog-api-key": apiKey },
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.any([AbortSignal.timeout(12000), ...(signal ? [signal] : [])]),
    });

    if (!response.ok) {
      if (response.status === 429) {
        throw new Error("Google Gemini free quota busy (429). Retry shortly.");
      }
      if (response.status === 401 || response.status === 403) {
        throw new Error("Google Gemini API key rejected (401/403). Verify the key in AI Studio.");
      }
      throw new Error(
        `Google model lookup failed (${response.status}). Check your API key and project access.`
      );
    }

    const page = (await response.json()) as {
      models?: Array<{
        name: string;
        displayName?: string;
        supportedGenerationMethods?: string[];
        inputTokenLimit?: number;
      }>;
      nextPageToken?: string;
    };

    for (const m of page.models ?? []) {
      if (!m.supportedGenerationMethods?.includes("generateContent")) continue;
      const id = String(m.name).split("/").pop() || "";
      if (!id || seen.has(id)) continue;
      // Exclude discontinued / non-text models
      if (/^gemini-2\.5-pro$/i.test(id) || /embedding|imagen|veo|tts|audio|robotics/i.test(id)) {
        continue;
      }
      seen.add(id);
      const isApprovedFree =
        PREFERRED_GEMINI_FREE_MODELS.includes(id) || /flash/i.test(id);
      available.push({
        id,
        label: m.displayName || id,
        provider: "gemini",
        isFree: isApprovedFree,
        isLocal: false,
        badge: isModelOnCooldown("gemini", id)
          ? "QUOTA REACHED"
          : isApprovedFree
          ? "FREE"
          : "AVAILABLE",
        contextWindow: m.inputTokenLimit,
        inputPricePer1M: isApprovedFree ? 0 : undefined,
        outputPricePer1M: isApprovedFree ? 0 : undefined,
      });
    }

    token = page.nextPageToken || "";
    if (!token) break;
  }

  // Sort preferred free models first
  available.sort((a, b) => {
    const ia = PREFERRED_GEMINI_FREE_MODELS.indexOf(a.id);
    const ib = PREFERRED_GEMINI_FREE_MODELS.indexOf(b.id);
    if (ia >= 0 && ib >= 0) return ia - ib;
    if (ia >= 0) return -1;
    if (ib >= 0) return 1;
    return a.id.localeCompare(b.id);
  });

  return available;
}

export async function discoverOpenRouterFreeModels(
  apiKey?: string,
  signal?: AbortSignal
): Promise<DiscoveredModel[]> {
  const headers: Record<string, string> = {};
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

  const res = await fetch("https://openrouter.ai/api/v1/models", {
    headers,
    cache: "no-store",
    signal: AbortSignal.any([AbortSignal.timeout(12000), ...(signal ? [signal] : [])]),
  });
  if (!res.ok) {
    throw new Error(`OpenRouter model lookup failed (${res.status}).`);
  }
  const data = (await res.json()) as {
    data?: Array<{
      id: string;
      name?: string;
      context_length?: number;
      pricing?: { prompt?: string; completion?: string };
    }>;
  };
  const out: DiscoveredModel[] = [];
  for (const m of data.data ?? []) {
    const promptZero = Number(m.pricing?.prompt ?? 1) === 0;
    const compZero = Number(m.pricing?.completion ?? 1) === 0;
    const isFree = (promptZero && compZero) || m.id.endsWith(":free");
    if (freeOnly && !isFree) continue;
    out.push({
      id: m.id,
      label: m.name || m.id,
      provider: "openrouter",
      isFree,
      isLocal: false,
      badge: isModelOnCooldown("openrouter", m.id)
        ? "QUOTA REACHED"
        : isFree
        ? "FREE"
        : "PAID",
      contextWindow: m.context_length,
      inputPricePer1M: isFree ? 0 : undefined,
      outputPricePer1M: isFree ? 0 : undefined,
    });
  }
  return out.slice(0, 60);
}

export async function discoverOpenAICompatibleModels(
  provider: ProviderId,
  baseUrl: string,
  apiKey?: string,
  signal?: AbortSignal
): Promise<DiscoveredModel[]> {
  const cleanBase = baseUrl.replace(/\/+$/, "").replace(/\/v1$/, "");
  if (provider === "ollama") {
    const res = await fetch(`${cleanBase}/api/tags`, {
      cache: "no-store",
      signal: AbortSignal.any([AbortSignal.timeout(5000), ...(signal ? [signal] : [])]),
    });
    if (!res.ok) throw new Error(`Ollama not reachable (${res.status}).`);
    const data = (await res.json()) as { models?: Array<{ name: string }> };
    return (data.models ?? [])
      .filter((m) => !m.name.includes(":cloud"))
      .map((m) => ({
        id: m.name,
        label: `${m.name} (Local)`,
        provider: "ollama" as const,
        isFree: true,
        isLocal: true,
        badge: "LOCAL" as const,
        inputPricePer1M: 0,
        outputPricePer1M: 0,
      }));
  }

  const endpoint = `${cleanBase}/v1/models`;
  const headers: Record<string, string> = {};
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

  const res = await fetch(endpoint, {
    headers,
    cache: "no-store",
    signal: AbortSignal.any([AbortSignal.timeout(8000), ...(signal ? [signal] : [])]),
  });
  if (!res.ok) {
    throw new Error(`${provider} model lookup failed (${res.status}).`);
  }
  const data = (await res.json()) as { data?: Array<{ id: string }> };
  const isLocal = provider === "lmstudio";
  const isFreeCloud = provider === "groq" || provider === "cerebras";

  return (data.data ?? [])
    .map((m) => m.id)
    .filter((id) => !/whisper|tts|embedding|guard|moderation/i.test(id))
    .slice(0, 40)
    .map((id) => ({
      id,
      label: id,
      provider,
      isFree: isLocal || isFreeCloud,
      isLocal,
      badge: isModelOnCooldown(provider, id)
        ? "QUOTA REACHED"
        : isLocal
        ? "LOCAL"
        : isFreeCloud
        ? "FREE"
        : "PAID",
      inputPricePer1M: isLocal || isFreeCloud ? 0 : undefined,
      outputPricePer1M: isLocal || isFreeCloud ? 0 : undefined,
    }));
}

export async function discoverProviderModels(
  provider: ProviderId,
  apiKey?: string,
  baseUrl?: string,
  signal?: AbortSignal
): Promise<DiscoveredModel[]> {
  if (provider === "gemini") {
    if (!apiKey) return [];
    return discoverGeminiModels(apiKey, signal);
  }
  if (provider === "openrouter") {
    return discoverOpenRouterFreeModels(apiKey, signal);
  }
  if (provider === "ollama") {
    return discoverOpenAICompatibleModels(
      "ollama",
      baseUrl || "http://localhost:11434",
      undefined,
      signal
    );
  }
  if (provider === "lmstudio") {
    return discoverOpenAICompatibleModels(
      "lmstudio",
      baseUrl || "http://127.0.0.1:1234/v1",
      undefined,
      signal
    );
  }
  if (provider === "groq") {
    if (!apiKey) return [];
    return discoverOpenAICompatibleModels(
      "groq",
      baseUrl || "https://api.groq.com/openai/v1",
      apiKey,
      signal
    );
  }
  if (provider === "cerebras") {
    if (!apiKey) return [];
    return discoverOpenAICompatibleModels(
      "cerebras",
      baseUrl || "https://api.cerebras.ai/v1",
      apiKey,
      signal
    );
  }
  if (baseUrl && (apiKey || provider === "custom")) {
    return discoverOpenAICompatibleModels(provider, baseUrl, apiKey, signal);
  }
  return [];
}
