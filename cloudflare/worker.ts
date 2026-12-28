// ============================================================================
// Council AI — Hardened Zero-Cost Cloudflare Worker
// Free-tier only (₹0 paid policy). Server-owned model registry, atomic budget
// reservations, observer-only replayable SSE, idempotent commands, PKCE+nonce
// Google OAuth, CSRF protection, context-aware chunking, strict isolation.
// ============================================================================

export interface Env {
  AI?: {
    run(model: string, input: Record<string, unknown>): Promise<Record<string, unknown>>;
  };
  DB: D1Database;
  CACHE?: KVNamespace;
  ASSETS: Fetcher;
  APP_NAME?: string;
  FREE_DAILY_NEURON_LIMIT?: string;
  RESERVED_JUDGE_NEURONS?: string;
  PER_USER_DAILY_NEURON_LIMIT?: string;
  GOOGLE_REDIRECT_PATH?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  ALLOW_MOCK_METRICS_TEST?: string;
}

export type ErrorCode =
  | "signed_out"
  | "csrf_invalid"
  | "provider_access_denied"
  | "missing_binding"
  | "bad_model_id"
  | "context_too_long"
  | "rate_limited"
  | "personal_quota_exhausted"
  | "shared_quota_exhausted"
  | "timeout"
  | "outage"
  | "not_found"
  | "validation_error"
  | "conflict";

export interface StructuredError {
  error: string;
  code: ErrorCode;
  action: string;
  requestId: string;
  retryable: boolean;
  runtime: "cloudflare-workers-ai" | "local";
}

export interface ModelEntry {
  id: string;
  provider: "cloudflare-workers-ai";
  name: string;
  runtime: "cloud_free";
  contextChars: number;
  maxOutputTokens: number;
  neuronsPer100TokensEst: number;
  capabilities: string[];
  costPolicy: "free_tier_zero_paid";
  availability: "available" | "unavailable";
  unavailableReason: string | null;
}

export const MODEL_REGISTRY: ModelEntry[] = [
  {
    id: "@cf/ibm-granite/granite-4.0-h-micro",
    provider: "cloudflare-workers-ai",
    name: "Granite 4.0 Micro",
    runtime: "cloud_free",
    contextChars: 24000,
    maxOutputTokens: 512,
    neuronsPer100TokensEst: 6,
    capabilities: ["fast", "planning", "verification", "chat"],
    costPolicy: "free_tier_zero_paid",
    availability: "available",
    unavailableReason: null,
  },
  {
    id: "@cf/zai-org/glm-4.7-flash",
    provider: "cloudflare-workers-ai",
    name: "GLM-4.7 Flash",
    runtime: "cloud_free",
    contextChars: 24000,
    maxOutputTokens: 640,
    neuronsPer100TokensEst: 14,
    capabilities: ["reasoning", "critique", "research", "chat"],
    costPolicy: "free_tier_zero_paid",
    availability: "available",
    unavailableReason: null,
  },
  {
    id: "@cf/google/gemma-4-26b-a4b-it",
    provider: "cloudflare-workers-ai",
    name: "Gemma 4 26B",
    runtime: "cloud_free",
    contextChars: 24000,
    maxOutputTokens: 700,
    neuronsPer100TokensEst: 22,
    capabilities: ["analysis", "strategy", "coding", "chat"],
    costPolicy: "free_tier_zero_paid",
    availability: "available",
    unavailableReason: null,
  },
  {
    id: "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
    provider: "cloudflare-workers-ai",
    name: "Llama 3.3 70B",
    runtime: "cloud_free",
    contextChars: 20000,
    maxOutputTokens: 1024,
    neuronsPer100TokensEst: 36,
    capabilities: ["synthesis", "debate", "writing", "chat"],
    costPolicy: "free_tier_zero_paid",
    availability: "available",
    unavailableReason: null,
  },
];

const MODEL_MAP = new Map<string, ModelEntry>(MODEL_REGISTRY.map((m) => [m.id, m]));

const VERIFIED_MODELS = {
  fast: "@cf/ibm-granite/granite-4.0-h-micro",
  flash: "@cf/zai-org/glm-4.7-flash",
  strong: "@cf/google/gemma-4-26b-a4b-it",
  judge: "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
} as const;

interface AgentDef {
  slug: string;
  name: string;
  role: string;
  color: string;
  model: string;
  maxTokens: number;
  instructions: string;
}

const DEFAULT_AGENTS: AgentDef[] = [
  {
    slug: "coordinator",
    name: "Coordinator",
    role: "Plan & Framing",
    color: "#8B5CF6",
    model: VERIFIED_MODELS.fast,
    maxTokens: 320,
    instructions:
      "You are the Coordinator. Break the task into 2-4 clear objectives, key constraints, and risks to check. Be concise. Do not fabricate citations or claim web access.",
  },
  {
    slug: "researcher",
    name: "Researcher",
    role: "Context & Evidence",
    color: "#22D3EE",
    model: VERIFIED_MODELS.flash,
    maxTokens: 420,
    instructions:
      "You are the Researcher. Identify established principles, missing facts, and assumptions. Never fabricate URLs, studies, or claim you browsed the web.",
  },
  {
    slug: "analyst",
    name: "Analyst",
    role: "Tradeoffs & Design",
    color: "#10B981",
    model: VERIFIED_MODELS.strong,
    maxTokens: 480,
    instructions:
      "You are the Analyst. Compare concrete options, tradeoffs, feasibility, and failure modes with clear structured reasoning.",
  },
  {
    slug: "critic",
    name: "Critic",
    role: "Challenge & Gaps",
    color: "#F43F5E",
    model: VERIFIED_MODELS.flash,
    maxTokens: 380,
    instructions:
      "You are the Critic. Challenge weak assumptions, contradictions, and missing constraints from earlier messages directly. Be specific and constructive.",
  },
  {
    slug: "judge",
    name: "Synthesizer",
    role: "Final Answer",
    color: "#A78BFA",
    model: VERIFIED_MODELS.judge,
    maxTokens: 900,
    instructions:
      "You are the Synthesizer. Combine the strongest supported points into ONE clear, honest final answer. Disclose disagreements and any missing or unverified work. Output valid JSON with keys: executiveSummary (string), bestSolution (string), implementationSteps (string[]), supportingEvidence (string[]), disagreements (string[]), weaknesses (string[]), corrections (string[]), limitations (string[]), finalRecommendation (string).",
  },
];

const MAX_TASK_CHARS = 100000;
const SESSION_COOKIE = "council_session";
const OAUTH_TX_COOKIE = "council_oauth_tx";
const ALLOWED_PROVIDERS = new Set([
  "chatgpt",
  "claude",
  "gemini",
  "perplexity",
  "genspark",
  "deepseek",
  "grok",
]);

function makeRequestId(): string {
  return `req_${crypto.randomUUID().slice(0, 12)}`;
}

function securityHeaders(contentType = "application/json; charset=utf-8"): HeadersInit {
  return {
    "Content-Type": contentType,
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
    "Content-Security-Policy":
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: https://*.googleusercontent.com; connect-src 'self' http://localhost:11434 http://127.0.0.1:11434 http://127.0.0.1:1234;",
  };
}

function json(data: unknown, status = 200, extraHeaders?: HeadersInit): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...securityHeaders(), ...(extraHeaders || {}) },
  });
}

function errorResponse(
  code: ErrorCode,
  message: string,
  status: number,
  action: string,
  retryable = false,
  requestId = makeRequestId(),
  extra?: Record<string, unknown>
): Response {
  const payload: StructuredError & Record<string, unknown> = {
    error: message,
    code,
    action,
    requestId,
    retryable,
    runtime: "cloudflare-workers-ai",
    ...(extra || {}),
  };
  return json(payload, status, { "X-Request-Id": requestId, "Cache-Control": "no-store" });
}

function utcDay(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

function nextUtcMidnightIso(now = new Date()): string {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 0, 0, 0, 0));
  return d.toISOString();
}

function randomToken(bytes = 32): string {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return Array.from(arr, (b) => b.toString(16).padStart(2, "0")).join("");
}

function base64Url(bytes: Uint8Array): string {
  let str = "";
  for (let i = 0; i < bytes.length; i++) str += String.fromCharCode(bytes[i]);
  return btoa(str).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

async function pkceChallengeS256(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return base64Url(new Uint8Array(digest));
}

function parseCookies(req: Request): Record<string, string> {
  const raw = req.headers.get("Cookie") || "";
  const out: Record<string, string> = {};
  for (const part of raw.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) {
      try {
        out[k] = decodeURIComponent(v);
      } catch {
        out[k] = v;
      }
    }
  }
  return out;
}

function cookieStr(name: string, value: string, maxAge: number, isHttps: boolean): string {
  return [
    `${name}=${encodeURIComponent(value)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${maxAge}`,
    isHttps ? "Secure" : "",
  ]
    .filter(Boolean)
    .join("; ");
}

function safeReturnTo(raw: string | null | undefined): string {
  const v = String(raw || "/").trim();
  if (!v.startsWith("/") || v.startsWith("//") || v.includes("://") || v.includes("\\")) return "/";
  return v.slice(0, 200);
}

function normalizeProvider(raw: unknown): string {
  const v = String(raw || "").trim().toLowerCase();
  return ALLOWED_PROVIDERS.has(v) ? v : "";
}

function estimateTokens(text: string): number {
  const chars = Array.from(text || "").length;
  return chars === 0 ? 0 : Math.ceil(chars / 4);
}

function estimateNeurons(model: string, totalTokens: number): number {
  if (totalTokens <= 0) return 0;
  const entry = MODEL_MAP.get(model);
  const rate = entry?.neuronsPer100TokensEst ?? 18;
  return Math.max(1, Math.ceil((totalTokens / 100) * rate));
}

// Context-aware chunker: splits on paragraph/sentence/word boundaries without silent truncation.
export function chunkText(
  text: string,
  maxChunkChars: number,
  maxChunks = 6
): { chunks: string[]; totalChunks: number; omittedChunks: number; truncated: boolean } {
  const chars = Array.from(text || "");
  if (chars.length <= maxChunkChars) {
    return { chunks: [text], totalChunks: 1, omittedChunks: 0, truncated: false };
  }
  const paragraphs = text.split(/\n{2,}/);
  const allChunks: string[] = [];
  let buf = "";

  const pushSplit = (segment: string) => {
    const segChars = Array.from(segment);
    for (let i = 0; i < segChars.length; i += maxChunkChars) {
      allChunks.push(segChars.slice(i, i + maxChunkChars).join(""));
    }
  };

  for (const para of paragraphs) {
    const candidate = buf ? `${buf}\n\n${para}` : para;
    if (Array.from(candidate).length <= maxChunkChars) {
      buf = candidate;
    } else {
      if (buf) allChunks.push(buf);
      if (Array.from(para).length <= maxChunkChars) {
        buf = para;
      } else {
        pushSplit(para);
        buf = "";
      }
    }
  }
  if (buf) allChunks.push(buf);

  const kept = allChunks.slice(0, maxChunks);
  const omitted = Math.max(0, allChunks.length - kept.length);
  return {
    chunks: kept,
    totalChunks: allChunks.length,
    omittedChunks: omitted,
    truncated: omitted > 0,
  };
}

export function classifyProviderError(err: unknown, requestId: string): StructuredError {
  const rawMsg = err instanceof Error ? err.message : String(err || "");
  const status = (err as { status?: number })?.status;
  const lower = rawMsg.toLowerCase();

  if (lower.includes("timeout") || lower.includes("aborted") || lower.includes("timed out") || status === 504) {
    return {
      error: "The model request timed out before returning a result. Usage status is marked unknown and will not be blindly retried.",
      code: "timeout",
      action: "Review existing responses, then retry the specific step only if needed.",
      requestId,
      retryable: false,
      runtime: "cloudflare-workers-ai",
    };
  }
  if (status === 401 || status === 403 || /permission|forbidden|unauthorized|access denied|not authorized/.test(lower)) {
    return {
      error: "Provider denied access to this model on the configured Cloudflare account.",
      code: "provider_access_denied",
      action: "Choose another available free-tier model or switch to Local AI.",
      requestId,
      retryable: false,
      runtime: "cloudflare-workers-ai",
    };
  }
  if (/context|too long|token limit|exceeds.*length|maximum context/.test(lower) || status === 413) {
    return {
      error: "This prompt exceeded the selected model's context window.",
      code: "context_too_long",
      action: "Council AI will split long input into smaller chunks or you can choose a shorter scope.",
      requestId,
      retryable: false,
      runtime: "cloudflare-workers-ai",
    };
  }
  if (/not found|unknown model|invalid model|no such model|does not exist/.test(lower)) {
    return {
      error: "The selected model ID is unavailable or invalid on this Worker.",
      code: "bad_model_id",
      action: "Pick a verified model from the server registry or switch to Local AI.",
      requestId,
      retryable: false,
      runtime: "cloudflare-workers-ai",
    };
  }
  if (status === 429 || /rate limit|too many requests|throttl/.test(lower)) {
    return {
      error: "Cloudflare Workers AI temporarily rate-limited this request. This does NOT prove your daily free quota is exhausted.",
      code: "rate_limited",
      action: "Wait a moment and retry the failed step, or continue in Local AI.",
      requestId,
      retryable: true,
      runtime: "cloudflare-workers-ai",
    };
  }
  if (/binding.*missing|ai is undefined|cannot read properties of undefined/.test(lower)) {
    return {
      error: "The Cloudflare AI binding is not configured in this environment.",
      code: "missing_binding",
      action: "Verify the AI binding in Worker settings or use Local AI mode.",
      requestId,
      retryable: false,
      runtime: "cloudflare-workers-ai",
    };
  }
  return {
    error: "The AI provider is temporarily unavailable. Your draft and completed replies are preserved.",
    code: "outage",
    action: "Retry this step shortly, synthesize from existing answers, or switch to Local AI.",
    requestId,
    retryable: true,
    runtime: "cloudflare-workers-ai",
  };
}

interface AuthUser {
  id: string;
  email: string;
  name: string;
  avatar_url: string | null;
  csrf_token: string;
  session_id: string;
}

async function getSessionUser(req: Request, env: Env): Promise<AuthUser | null> {
  const rawToken = parseCookies(req)[SESSION_COOKIE];
  if (!rawToken) return null;
  const tokenHash = await sha256Hex(rawToken);
  const row = await env.DB.prepare(
    `SELECT s.id AS session_id, s.csrf_token, s.expires_at, u.id, u.email, u.name, u.avatar_url
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ?1`
  )
    .bind(tokenHash)
    .first<{
      session_id: string;
      csrf_token: string;
      expires_at: string;
      id: string;
      email: string;
      name: string;
      avatar_url: string | null;
    }>();
  if (!row) return null;
  if (new Date(row.expires_at).getTime() <= Date.now()) {
    await env.DB.prepare(`DELETE FROM sessions WHERE id = ?1`).bind(row.session_id).run();
    return null;
  }
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    avatar_url: row.avatar_url,
    csrf_token: row.csrf_token,
    session_id: row.session_id,
  };
}

function validateCsrf(req: Request, url: URL, user: AuthUser): boolean {
  const origin = req.headers.get("Origin");
  if (origin && origin !== url.origin) return false;
  const headerToken = req.headers.get("X-CSRF-Token") || "";
  return headerToken.length > 0 && headerToken === user.csrf_token;
}

async function checkRateLimitKV(env: Env, key: string, maxPerMin = 40): Promise<boolean> {
  if (!env.CACHE) return true;
  try {
    const kvKey = `rl:${key}:${Math.floor(Date.now() / 60_000)}`;
    const current = Number((await env.CACHE.get(kvKey)) || "0");
    if (current >= maxPerMin) return false;
    await env.CACHE.put(kvKey, String(current + 1), { expirationTtl: 120 });
    return true;
  } catch {
    return true;
  }
}

export interface UsageSnapshot {
  dayUtc: string;
  resetAtUtc: string;
  metricsAvailable: boolean;
  isEstimate: boolean;
  user: {
    usedNeurons: number | null;
    reservedNeurons: number | null;
    limitNeurons: number;
    remainingNeurons: number | null;
    inputTokens: number | null;
    outputTokens: number | null;
    measurementType: "provider" | "estimate" | "unknown";
    exhausted: boolean;
  };
  sharedAccount: {
    usedNeurons: number | null;
    reservedNeurons: number | null;
    limitNeurons: number;
    remainingNeurons: number | null;
    measurementType: "provider" | "estimate" | "unknown";
    exhausted: boolean;
  };
  // Backwards-compatible summary fields (never falsify unknown as exhausted)
  accountLimitNeurons: number;
  accountUsedNeurons: number | null;
  accountRemainingNeurons: number | null;
  userLimitNeurons: number;
  userUsedNeurons: number | null;
  userRemainingNeurons: number | null;
  userTokensToday: number | null;
  reservedJudgeNeurons: number;
  exhausted: boolean;
  exhaustedScope: "none" | "personal" | "shared";
  resetUtc: string;
}

export async function getUsageSnapshot(env: Env, userId?: string, now = new Date()): Promise<UsageSnapshot> {
  const day = utcDay(now);
  const resetAtUtc = nextUtcMidnightIso(now);
  const accountLimit = Number(env.FREE_DAILY_NEURON_LIMIT || "10000");
  const userLimit = Number(env.PER_USER_DAILY_NEURON_LIMIT || "2500");
  const reservedJudge = Number(env.RESERVED_JUDGE_NEURONS || "1800");

  try {
    // Combine legacy usage_logs with new usage_reservations (settled + reserved)
    const legacyAccount = await env.DB.prepare(
      `SELECT COALESCE(SUM(estimated_neurons), 0) AS neurons
       FROM usage_logs WHERE day_utc = ?1`
    )
      .bind(day)
      .first<{ neurons: number | null }>();

    let resAccount = { settled: 0, reserved: 0, hasProvider: 0 };
    try {
      const r = await env.DB.prepare(
        `SELECT
           COALESCE(SUM(CASE WHEN status = 'settled' THEN COALESCE(measured_neurons, settled_neurons, 0) ELSE 0 END), 0) AS settled,
           COALESCE(SUM(CASE WHEN status = 'reserved' THEN reserved_neurons ELSE 0 END), 0) AS reserved,
           COALESCE(SUM(CASE WHEN measurement_type = 'provider' THEN 1 ELSE 0 END), 0) AS hasProvider
         FROM usage_reservations WHERE day_utc = ?1`
      )
        .bind(day)
        .first<{ settled: number; reserved: number; hasProvider: number }>();
      if (r) resAccount = r;
    } catch {
      // Migration 0005 not yet applied; fall back gracefully to legacy table only.
    }

    const sharedUsed = Number(legacyAccount?.neurons ?? 0) + Number(resAccount.settled ?? 0);
    const sharedReserved = Number(resAccount.reserved ?? 0);
    const sharedRemaining = Math.max(0, accountLimit - (sharedUsed + sharedReserved));
    const sharedExhausted = sharedUsed + sharedReserved >= accountLimit;

    let userUsed: number | null = null;
    let userReserved: number | null = null;
    let userInTok: number | null = null;
    let userOutTok: number | null = null;
    let userRemaining: number | null = null;
    let userExhausted = false;
    let userMeasurement: "provider" | "estimate" | "unknown" = "unknown";

    if (userId) {
      const legacyUser = await env.DB.prepare(
        `SELECT COALESCE(SUM(estimated_neurons), 0) AS neurons,
                COALESCE(SUM(input_tokens), 0) AS inTok,
                COALESCE(SUM(output_tokens), 0) AS outTok
         FROM usage_logs WHERE day_utc = ?1 AND user_id = ?2`
      )
        .bind(day, userId)
        .first<{ neurons: number; inTok: number; outTok: number }>();

      let resUser = { settled: 0, reserved: 0, inTok: 0, outTok: 0, hasProvider: 0 };
      try {
        const ru = await env.DB.prepare(
          `SELECT
             COALESCE(SUM(CASE WHEN status = 'settled' THEN COALESCE(measured_neurons, settled_neurons, 0) ELSE 0 END), 0) AS settled,
             COALESCE(SUM(CASE WHEN status = 'reserved' THEN reserved_neurons ELSE 0 END), 0) AS reserved,
             COALESCE(SUM(CASE WHEN status = 'settled' THEN COALESCE(input_tokens, 0) ELSE 0 END), 0) AS inTok,
             COALESCE(SUM(CASE WHEN status = 'settled' THEN COALESCE(output_tokens, 0) ELSE 0 END), 0) AS outTok,
             COALESCE(SUM(CASE WHEN measurement_type = 'provider' THEN 1 ELSE 0 END), 0) AS hasProvider
           FROM usage_reservations WHERE day_utc = ?1 AND user_id = ?2`
        )
          .bind(day, userId)
          .first<{ settled: number; reserved: number; inTok: number; outTok: number; hasProvider: number }>();
        if (ru) resUser = ru;
      } catch {
        // Migration 0005 not yet applied
      }

      userUsed = Number(legacyUser?.neurons ?? 0) + Number(resUser.settled ?? 0);
      userReserved = Number(resUser.reserved ?? 0);
      userInTok = Number(legacyUser?.inTok ?? 0) + Number(resUser.inTok ?? 0);
      userOutTok = Number(legacyUser?.outTok ?? 0) + Number(resUser.outTok ?? 0);
      userRemaining = Math.max(0, userLimit - (userUsed + userReserved));
      userExhausted = userUsed + userReserved >= userLimit;
      userMeasurement = resUser.hasProvider > 0 ? "provider" : "estimate";
    }

    const exhaustedScope: "none" | "personal" | "shared" = sharedExhausted
      ? "shared"
      : userExhausted
      ? "personal"
      : "none";

    return {
      dayUtc: day,
      resetAtUtc,
      metricsAvailable: true,
      isEstimate: resAccount.hasProvider === 0,
      user: {
        usedNeurons: userUsed,
        reservedNeurons: userReserved,
        limitNeurons: userLimit,
        remainingNeurons: userRemaining,
        inputTokens: userInTok,
        outputTokens: userOutTok,
        measurementType: userMeasurement,
        exhausted: userExhausted,
      },
      sharedAccount: {
        usedNeurons: sharedUsed,
        reservedNeurons: sharedReserved,
        limitNeurons: accountLimit,
        remainingNeurons: sharedRemaining,
        measurementType: resAccount.hasProvider > 0 ? "provider" : "estimate",
        exhausted: sharedExhausted,
      },
      accountLimitNeurons: accountLimit,
      accountUsedNeurons: sharedUsed,
      accountRemainingNeurons: sharedRemaining,
      userLimitNeurons: userLimit,
      userUsedNeurons: userUsed,
      userRemainingNeurons: userRemaining,
      userTokensToday: userInTok !== null && userOutTok !== null ? userInTok + userOutTok : null,
      reservedJudgeNeurons: reservedJudge,
      exhausted: exhaustedScope !== "none",
      exhaustedScope,
      resetUtc: resetAtUtc,
    };
  } catch {
    // CRITICAL: Unavailable usage metrics MUST NEVER be classified as exhausted.
    return {
      dayUtc: day,
      resetAtUtc,
      metricsAvailable: false,
      isEstimate: true,
      user: {
        usedNeurons: null,
        reservedNeurons: null,
        limitNeurons: userLimit,
        remainingNeurons: null,
        inputTokens: null,
        outputTokens: null,
        measurementType: "unknown",
        exhausted: false,
      },
      sharedAccount: {
        usedNeurons: null,
        reservedNeurons: null,
        limitNeurons: accountLimit,
        remainingNeurons: null,
        measurementType: "unknown",
        exhausted: false,
      },
      accountLimitNeurons: accountLimit,
      accountUsedNeurons: null,
      accountRemainingNeurons: null,
      userLimitNeurons: userLimit,
      userUsedNeurons: null,
      userRemainingNeurons: null,
      userTokensToday: null,
      reservedJudgeNeurons: reservedJudge,
      exhausted: false,
      exhaustedScope: "none",
      resetUtc: resetAtUtc,
    };
  }
}

async function reserveBudget(
  env: Env,
  params: {
    userId: string;
    debateId: string;
    runId: string;
    stepId: string;
    model: string;
    reservedNeurons: number;
    requestId: string;
  }
): Promise<{ ok: true; reservationId: string } | { ok: false; err: StructuredError; status: number }> {
  const usage = await getUsageSnapshot(env, params.userId);
  if (usage.metricsAvailable) {
    const sharedTotal = (usage.sharedAccount.usedNeurons ?? 0) + (usage.sharedAccount.reservedNeurons ?? 0);
    if (sharedTotal + params.reservedNeurons > usage.sharedAccount.limitNeurons) {
      return {
        ok: false,
        status: 429,
        err: {
          error: "Shared free-tier daily quota reached. Resets at 00:00 UTC.",
          code: "shared_quota_exhausted",
          action: "Switch to Local AI mode or wait until the daily UTC reset.",
          requestId: params.requestId,
          retryable: false,
          runtime: "cloudflare-workers-ai",
        },
      };
    }
    const userTotal = (usage.user.usedNeurons ?? 0) + (usage.user.reservedNeurons ?? 0);
    if (userTotal + params.reservedNeurons > usage.user.limitNeurons) {
      return {
        ok: false,
        status: 429,
        err: {
          error: "Your personal free-tier daily quota has been reached. Resets at 00:00 UTC.",
          code: "personal_quota_exhausted",
          action: "Switch to Local AI mode or wait until the daily UTC reset.",
          requestId: params.requestId,
          retryable: false,
          runtime: "cloudflare-workers-ai",
        },
      };
    }
  }

  const reservationId = `res_${crypto.randomUUID().slice(0, 12)}`;
  await env.DB.prepare(
    `INSERT INTO usage_reservations (id, user_id, debate_id, run_id, step_id, day_utc, model, reserved_neurons, status, request_id)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 'reserved', ?9)`
  )
    .bind(
      reservationId,
      params.userId,
      params.debateId,
      params.runId,
      params.stepId,
      utcDay(),
      params.model,
      params.reservedNeurons,
      params.requestId
    )
    .run();

  return { ok: true, reservationId };
}

async function settleReservation(
  env: Env,
  reservationId: string,
  settledNeurons: number,
  inputTokens: number,
  outputTokens: number,
  measurementType: "provider" | "estimate"
) {
  await env.DB.prepare(
    `UPDATE usage_reservations
     SET status = 'settled',
         settled_neurons = ?2,
         measured_neurons = CASE WHEN ?5 = 'provider' THEN ?2 ELSE NULL END,
         input_tokens = ?3,
         output_tokens = ?4,
         measurement_type = ?5,
         updated_at = datetime('now')
     WHERE id = ?1 AND status = 'reserved'`
  )
    .bind(reservationId, settledNeurons, inputTokens, outputTokens, measurementType)
    .run();
}

async function releaseReservation(env: Env, reservationId: string) {
  await env.DB.prepare(
    `UPDATE usage_reservations SET status = 'released', updated_at = datetime('now') WHERE id = ?1 AND status = 'reserved'`
  )
    .bind(reservationId)
    .run();
}

async function markReservationUnknown(env: Env, reservationId: string) {
  await env.DB.prepare(
    `UPDATE usage_reservations SET status = 'unknown', measurement_type = 'unknown', updated_at = datetime('now') WHERE id = ?1 AND status = 'reserved'`
  )
    .bind(reservationId)
    .run();
}

async function appendEvent(
  env: Env,
  debateId: string,
  userId: string,
  eventType: string,
  payload: Record<string, unknown>,
  runId?: string,
  stepId?: string
): Promise<number> {
  const res = await env.DB.prepare(
    `INSERT INTO run_events (debate_id, run_id, step_id, user_id, event_type, payload_json)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6)`
  )
    .bind(debateId, runId || null, stepId || null, userId, eventType, JSON.stringify(payload))
    .run();
  return Number((res.meta as { last_row_id?: number } | undefined)?.last_row_id ?? 0);
}

function extractAiResult(result: Record<string, unknown>): {
  text: string;
  inputTokens: number | null;
  outputTokens: number | null;
  measurementType: "provider" | "estimate";
} {
  let text = "";
  if (typeof result.response === "string") text = result.response.trim();
  else {
    const choices = result.choices as Array<{ message?: { content?: string } }> | undefined;
    if (choices?.[0]?.message?.content) text = choices[0].message.content.trim();
    else text = JSON.stringify(result).slice(0, 4000);
  }
  const usage = result.usage as { prompt_tokens?: number; completion_tokens?: number } | undefined;
  if (usage && typeof usage.prompt_tokens === "number" && typeof usage.completion_tokens === "number") {
    return {
      text,
      inputTokens: usage.prompt_tokens,
      outputTokens: usage.completion_tokens,
      measurementType: "provider",
    };
  }
  return { text, inputTokens: null, outputTokens: null, measurementType: "estimate" };
}

function safeParseJson<T>(raw: string): T | null {
  try {
    return JSON.parse(raw) as T;
  } catch {
    const match = raw.match(/```(?:json)?\s*([\s\S]*?)```/i) || raw.match(/\{[\s\S]*\}/);
    if (match) {
      try {
        return JSON.parse(match[1] || match[0]) as T;
      } catch {
        return null;
      }
    }
    return null;
  }
}

function detectStance(text: string, slug: string): string {
  const lower = text.toLowerCase();
  if (slug === "fact_checker" || /unverified|supported|needs caution/.test(lower)) return "verify";
  if (/disagree|flaw|risk|however|blind spot|challenge|weakness/.test(lower)) return "disagree";
  if (/agree|strong point|well put/.test(lower)) return "agree";
  if (/alternative|improve|instead|upgrade/.test(lower)) return "improve";
  return "info";
}

function buildPlanAgents(
  mode: string,
  selectedModelIds: string[],
  prompt: string,
  remainingNeurons: number | null
): AgentDef[] {
  const validModels = selectedModelIds.filter((id) => MODEL_MAP.has(id));

  if (mode === "direct") {
    const chosen = validModels[0] || VERIFIED_MODELS.strong;
    const entry = MODEL_MAP.get(chosen)!;
    return [
      {
        slug: "assistant",
        name: entry.name,
        role: "Direct Chat",
        color: "#8B5CF6",
        model: chosen,
        maxTokens: entry.maxOutputTokens,
        instructions:
          "You are a helpful, accurate assistant. Answer directly and clearly. Never claim web browsing or tool execution without tool records.",
      },
    ];
  }

  if (mode === "group" && validModels.length > 0) {
    return validModels.map((modelId, i) => {
      const entry = MODEL_MAP.get(modelId)!;
      return {
        slug: `member_${i + 1}`,
        name: entry.name,
        role: "Group Member",
        color: ["#8B5CF6", "#22D3EE", "#10B981", "#F59E0B"][i % 4],
        model: modelId,
        maxTokens: entry.maxOutputTokens,
        instructions:
          "Respond directly to the user's request as an independent member of the group chat. Be clear, concise, and honest about uncertainty.",
      };
    });
  }

  // Debate / Auto mode: assign roles dynamically across selected or default free models
  const lowBudget = remainingNeurons !== null && remainingNeurons < 1600;
  const base = lowBudget
    ? [DEFAULT_AGENTS[0], DEFAULT_AGENTS[3], DEFAULT_AGENTS[4]]
    : Array.from(prompt).length > 260
    ? [...DEFAULT_AGENTS]
    : [DEFAULT_AGENTS[0], DEFAULT_AGENTS[2], DEFAULT_AGENTS[3], DEFAULT_AGENTS[4]];

  if (validModels.length > 0) {
    return base.map((agent, i) => ({
      ...agent,
      model: validModels[i % validModels.length],
    }));
  }
  return base;
}

async function createRunWithSteps(
  env: Env,
  params: {
    debateId: string;
    userId: string;
    runKind: "debate" | "synthesize" | "rerun" | "direct" | "group";
    parentRunId?: string | null;
    idempotencyKey?: string | null;
    agents: AgentDef[];
    chunkMeta?: Record<string, unknown>;
  }
): Promise<{ runId: string; stepIds: string[]; reused: boolean }> {
  if (params.idempotencyKey) {
    const existing = await env.DB.prepare(
      `SELECT id FROM debate_runs WHERE user_id = ?1 AND debate_id = ?2 AND idempotency_key = ?3`
    )
      .bind(params.userId, params.debateId, params.idempotencyKey)
      .first<{ id: string }>();
    if (existing) {
      const existingSteps = await env.DB.prepare(
        `SELECT id FROM run_steps WHERE run_id = ?1 ORDER BY step_order ASC`
      )
        .bind(existing.id)
        .all<{ id: string }>();
      return {
        runId: existing.id,
        stepIds: (existingSteps.results ?? []).map((s) => s.id),
        reused: true,
      };
    }
  }

  const runId = `run_${crypto.randomUUID().slice(0, 12)}`;
  await env.DB.prepare(
    `INSERT INTO debate_runs (id, debate_id, user_id, parent_run_id, run_kind, status, idempotency_key, selected_models_json, chunk_meta_json)
     VALUES (?1, ?2, ?3, ?4, ?5, 'queued', ?6, ?7, ?8)`
  )
    .bind(
      runId,
      params.debateId,
      params.userId,
      params.parentRunId || null,
      params.runKind,
      params.idempotencyKey || null,
      JSON.stringify(params.agents.map((a) => ({ slug: a.slug, name: a.name, role: a.role, model: a.model }))),
      params.chunkMeta ? JSON.stringify(params.chunkMeta) : null
    )
    .run();

  const stepIds: string[] = [];
  for (let i = 0; i < params.agents.length; i++) {
    const a = params.agents[i];
    const stepId = `stp_${crypto.randomUUID().slice(0, 12)}`;
    const phase =
      params.runKind === "synthesize" || a.slug === "judge"
        ? "final_answer"
        : params.runKind === "direct" || params.runKind === "group"
        ? "discussion"
        : i === 0
        ? "understanding"
        : a.slug === "critic"
        ? "cross_examination"
        : "discussion";
    await env.DB.prepare(
      `INSERT INTO run_steps (id, run_id, debate_id, user_id, step_order, agent_slug, agent_name, agent_role, model, phase, status)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, 'pending')`
    )
      .bind(stepId, runId, params.debateId, params.userId, i, a.slug, a.name, a.role, a.model, phase)
      .run();
    stepIds.push(stepId);
  }
  return { runId, stepIds, reused: false };
}

async function executeSingleStep(
  env: Env,
  user: AuthUser,
  debate: { id: string; task_prompt: string; extra_instructions: string | null; mode: string },
  runId: string,
  step: {
    id: string;
    step_order: number;
    agent_slug: string;
    agent_name: string;
    agent_role: string;
    model: string;
    phase: string;
    status: string;
    attempt_count: number;
  },
  isSynthesize: boolean,
  requestId: string
): Promise<{ ok: boolean; error?: StructuredError; status?: number; paused?: boolean }> {
  // Check run pause/stop state BEFORE claiming/dispatching
  const runRow = await env.DB.prepare(`SELECT status FROM debate_runs WHERE id = ?1 AND user_id = ?2`)
    .bind(runId, user.id)
    .first<{ status: string }>();
  if (!runRow) return { ok: false, status: 404 };
  if (runRow.status === "paused" || runRow.status === "stopped") {
    return { ok: true, paused: true };
  }

  // Validate model ID against server registry
  const modelEntry = MODEL_MAP.get(step.model);
  if (!modelEntry || modelEntry.availability !== "available") {
    const err: StructuredError = {
      error: `Model ${step.model} is not available in the server registry.`,
      code: "bad_model_id",
      action: "Choose an available free-tier model from the model picker.",
      requestId,
      retryable: false,
      runtime: "cloudflare-workers-ai",
    };
    await env.DB.prepare(
      `UPDATE run_steps SET status = 'failed', error_code = ?2, error_message = ?3, request_id = ?4, updated_at = datetime('now') WHERE id = ?1`
    )
      .bind(step.id, err.code, err.error, requestId)
      .run();
    await appendEvent(env, debate.id, user.id, "step_failed", { stepId: step.id, ...err }, runId, step.id);
    return { ok: false, error: err, status: 400 };
  }

  // Check AI binding exists before reserving
  if (!env.AI) {
    const err: StructuredError = {
      error: "Cloudflare AI binding is not configured in this environment.",
      code: "missing_binding",
      action: "Switch to Local AI mode or attach the AI binding in Worker configuration.",
      requestId,
      retryable: false,
      runtime: "cloudflare-workers-ai",
    };
    await env.DB.prepare(
      `UPDATE run_steps SET status = 'failed', error_code = ?2, error_message = ?3, request_id = ?4, updated_at = datetime('now') WHERE id = ?1`
    )
      .bind(step.id, err.code, err.error, requestId)
      .run();
    await appendEvent(env, debate.id, user.id, "step_failed", { stepId: step.id, ...err }, runId, step.id);
    return { ok: false, error: err, status: 503 };
  }

  // Atomic claim (prevents duplicate dispatch under concurrent tabs/retries)
  const claim = await env.DB.prepare(
    `UPDATE run_steps SET status = 'running', attempt_count = attempt_count + 1, updated_at = datetime('now')
     WHERE id = ?1 AND user_id = ?2 AND status IN ('pending', 'failed')`
  )
    .bind(step.id, user.id)
    .run();
  if (((claim.meta as { changes?: number } | undefined)?.changes ?? 0) === 0) {
    return { ok: true };
  }

  // Load prior messages for context (never silently truncate — chunk explicitly!)
  const priorRes = await env.DB.prepare(
    `SELECT agent_name, agent_role, content FROM messages WHERE debate_id = ?1 AND user_id = ?2 ORDER BY created_at ASC`
  )
    .bind(debate.id, user.id)
    .all<{ agent_name: string; agent_role: string; content: string }>();
  const priorMessages = priorRes.results ?? [];

  const maxTaskBudget = Math.max(4000, modelEntry.contextChars - 6000);
  const taskChunks = chunkText(debate.task_prompt, maxTaskBudget, 6);
  const taskPayload =
    taskChunks.totalChunks === 1
      ? debate.task_prompt
      : taskChunks.chunks
          .map((c, idx) => `[Task Part ${idx + 1}/${taskChunks.totalChunks}]\n${c}`)
          .join("\n\n") +
        (taskChunks.omittedChunks > 0
          ? `\n\n[DISCLOSURE: ${taskChunks.omittedChunks} chunk(s) omitted due to model context budget.]`
          : "");

  const contextLines = priorMessages.map(
    (m) => `[${m.agent_name} — ${m.agent_role}]: ${m.content}`
  );
  const sharedRaw = contextLines.join("\n\n");
  const sharedChunks = sharedRaw
    ? chunkText(sharedRaw, Math.max(2000, modelEntry.contextChars - Math.min(taskPayload.length, maxTaskBudget) - 2000), 2)
    : { chunks: [], totalChunks: 0, omittedChunks: 0, truncated: false };

  const agentDef =
    DEFAULT_AGENTS.find((a) => a.slug === step.agent_slug) ||
    ({
      slug: step.agent_slug,
      name: step.agent_name,
      role: step.agent_role,
      color: "#8B5CF6",
      model: step.model,
      maxTokens: modelEntry.maxOutputTokens,
      instructions:
        step.agent_role === "Direct Chat"
          ? "Answer clearly and accurately. Do not invent citations."
          : "Contribute your independent perspective clearly and concisely.",
    } as AgentDef);

  const userPrompt = [
    `User Task:\n${taskPayload}`,
    debate.extra_instructions ? `Additional Instructions:\n${debate.extra_instructions}` : "",
    sharedChunks.chunks.length > 0 ? `Prior Messages:\n${sharedChunks.chunks.join("\n\n")}` : "",
    sharedChunks.omittedChunks > 0
      ? `[DISCLOSURE: ${sharedChunks.omittedChunks} earlier context chunk(s) omitted to fit ${modelEntry.name}'s context window.]`
      : "",
    isSynthesize || step.agent_slug === "judge"
      ? "Produce the final consensus JSON object based ONLY on the prior messages above. Explicitly list any missing agents or unresolved disagreements."
      : step.step_order === 0
      ? "Respond clearly to the user task."
      : "Build on prior messages, challenge weak assumptions directly, and improve the answer.",
  ]
    .filter(Boolean)
    .join("\n\n");

  const estIn = estimateTokens(agentDef.instructions + userPrompt);
  const estReserve = estimateNeurons(step.model, estIn + agentDef.maxTokens);

  const reserved = await reserveBudget(env, {
    userId: user.id,
    debateId: debate.id,
    runId,
    stepId: step.id,
    model: step.model,
    reservedNeurons: estReserve,
    requestId,
  });

  if (!reserved.ok) {
    await env.DB.prepare(
      `UPDATE run_steps SET status = 'failed', error_code = ?2, error_message = ?3, request_id = ?4, updated_at = datetime('now') WHERE id = ?1`
    )
      .bind(step.id, reserved.err.code, reserved.err.error, requestId)
      .run();
    await appendEvent(env, debate.id, user.id, "step_failed", { stepId: step.id, ...reserved.err }, runId, step.id);
    return { ok: false, error: reserved.err, status: reserved.status };
  }

  await env.DB.prepare(
    `UPDATE run_steps SET reservation_id = ?2, updated_at = datetime('now') WHERE id = ?1`
  )
    .bind(step.id, reserved.reservationId)
    .run();

  await appendEvent(
    env,
    debate.id,
    user.id,
    "step_started",
    {
      stepId: step.id,
      agentSlug: step.agent_slug,
      agentName: step.agent_name,
      agentRole: step.agent_role,
      model: step.model,
      phase: step.phase,
      chunkDisclosure:
        taskChunks.truncated || sharedChunks.truncated
          ? { taskOmittedChunks: taskChunks.omittedChunks, contextOmittedChunks: sharedChunks.omittedChunks }
          : null,
    },
    runId,
    step.id
  );

  const startedAt = Date.now();
  try {
    const rawResult = await env.AI.run(step.model, {
      messages: [
        { role: "system", content: agentDef.instructions },
        { role: "user", content: userPrompt },
      ],
      max_tokens: agentDef.maxTokens,
      temperature: 0.4,
    });
    const parsedOut = extractAiResult(rawResult);
    const inTokens = parsedOut.inputTokens ?? estIn;
    const outTokens = parsedOut.outputTokens ?? estimateTokens(parsedOut.text);
    const neurons = estimateNeurons(step.model, inTokens + outTokens);
    const latencyMs = Date.now() - startedAt;

    await settleReservation(
      env,
      reserved.reservationId,
      neurons,
      inTokens,
      outTokens,
      parsedOut.measurementType
    );

    await env.DB.prepare(
      `UPDATE run_steps
       SET status = 'completed', input_tokens = ?2, output_tokens = ?3,
           estimated_neurons = ?4, measured_neurons = CASE WHEN ?6 = 'provider' THEN ?4 ELSE NULL END,
           measurement_type = ?6, latency_ms = ?5, updated_at = datetime('now')
       WHERE id = ?1`
    )
      .bind(step.id, inTokens, outTokens, neurons, latencyMs, parsedOut.measurementType)
      .run();

    if (isSynthesize || step.agent_slug === "judge") {
      const parsedJson = safeParseJson<Record<string, unknown>>(parsedOut.text);
      const missingCount = await env.DB.prepare(
        `SELECT COUNT(*) AS cnt FROM run_steps WHERE run_id = ?1 AND status IN ('failed', 'skipped', 'unknown') AND id <> ?2`
      )
        .bind(runId, step.id)
        .first<{ cnt: number }>();
      const baseLimitations = Array.isArray(parsedJson?.limitations)
        ? parsedJson!.limitations.map(String)
        : [];
      if ((missingCount?.cnt ?? 0) > 0) {
        baseLimitations.push(
          `Partial synthesis: ${missingCount!.cnt} earlier step(s) failed or were skipped.`
        );
      }
      if (taskChunks.omittedChunks > 0) {
        baseLimitations.push(
          `Input disclosure: ${taskChunks.omittedChunks} chunk(s) of the submitted task were omitted due to model context limits.`
        );
      }
      const finalObj = {
        executiveSummary: String(parsedJson?.executiveSummary || parsedOut.text.slice(0, 500)),
        bestSolution: String(parsedJson?.bestSolution || parsedOut.text),
        implementationSteps: Array.isArray(parsedJson?.implementationSteps)
          ? parsedJson!.implementationSteps.map(String)
          : [],
        supportingEvidence: Array.isArray(parsedJson?.supportingEvidence)
          ? parsedJson!.supportingEvidence.map(String)
          : [],
        disagreements: Array.isArray(parsedJson?.disagreements)
          ? parsedJson!.disagreements.map(String)
          : [],
        weaknesses: Array.isArray(parsedJson?.weaknesses)
          ? parsedJson!.weaknesses.map(String)
          : [],
        corrections: Array.isArray(parsedJson?.corrections)
          ? parsedJson!.corrections.map(String)
          : [],
        limitations: baseLimitations,
        finalRecommendation: String(parsedJson?.finalRecommendation || ""),
        modelUsed: step.model,
        version: 1,
        partial: (missingCount?.cnt ?? 0) > 0 || taskChunks.omittedChunks > 0,
      };

      const existingFa = await env.DB.prepare(
        `SELECT id, version FROM final_answers WHERE debate_id = ?1 AND user_id = ?2`
      )
        .bind(debate.id, user.id)
        .first<{ id: string; version: number }>();

      const nextVersion = (existingFa?.version ?? 0) + 1;
      finalObj.version = nextVersion;

      if (existingFa) {
        await env.DB.prepare(
          `INSERT INTO answer_versions (id, debate_id, version_number, change_summary, model_used, snapshot_json)
           VALUES (?1, ?2, ?3, ?4, ?5, ?6)`
        )
          .bind(
            `av_${crypto.randomUUID().slice(0, 12)}`,
            debate.id,
            nextVersion,
            isSynthesize ? "Synthesized from existing answers" : "Updated consensus",
            step.model,
            JSON.stringify(finalObj)
          )
          .run();
        await env.DB.prepare(
          `UPDATE final_answers
           SET executive_summary = ?2, best_solution = ?3, implementation_steps = ?4,
               supporting_evidence = ?5, disagreements = ?6, weaknesses = ?7,
               corrections = ?8, limitations = ?9, final_recommendation = ?10,
               model_used = ?11, version = ?12, updated_at = datetime('now')
           WHERE id = ?1`
        )
          .bind(
            existingFa.id,
            finalObj.executiveSummary,
            finalObj.bestSolution,
            JSON.stringify(finalObj.implementationSteps),
            JSON.stringify(finalObj.supportingEvidence),
            JSON.stringify(finalObj.disagreements),
            JSON.stringify(finalObj.weaknesses),
            JSON.stringify(finalObj.corrections),
            JSON.stringify(finalObj.limitations),
            finalObj.finalRecommendation,
            finalObj.modelUsed,
            nextVersion
          )
          .run();
      } else {
        await env.DB.prepare(
          `INSERT INTO final_answers (id, debate_id, user_id, executive_summary, best_solution, implementation_steps, supporting_evidence, disagreements, weaknesses, corrections, limitations, final_recommendation, model_used, version)
           VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, 1)`
        )
          .bind(
            `fa_${crypto.randomUUID().slice(0, 12)}`,
            debate.id,
            user.id,
            finalObj.executiveSummary,
            finalObj.bestSolution,
            JSON.stringify(finalObj.implementationSteps),
            JSON.stringify(finalObj.supportingEvidence),
            JSON.stringify(finalObj.disagreements),
            JSON.stringify(finalObj.weaknesses),
            JSON.stringify(finalObj.corrections),
            JSON.stringify(finalObj.limitations),
            finalObj.finalRecommendation,
            finalObj.modelUsed
          )
          .run();
      }

      const usage = await getUsageSnapshot(env, user.id);
      await appendEvent(
        env,
        debate.id,
        user.id,
        "final_answer",
        { finalAnswer: finalObj, usage },
        runId,
        step.id
      );
    } else {
      const msgId = `msg_${crypto.randomUUID().slice(0, 12)}`;
      const stance = detectStance(parsedOut.text, step.agent_slug);
      await env.DB.prepare(
        `INSERT INTO messages (id, debate_id, user_id, agent_slug, agent_name, agent_role, agent_color, model, phase, round_number, content, reply_to_agent, stance, tokens_used, neurons_est)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 1, ?10, ?11, ?12, ?13, ?14)`
      )
        .bind(
          msgId,
          debate.id,
          user.id,
          step.agent_slug,
          step.agent_name,
          step.agent_role,
          agentDef.color,
          step.model,
          step.phase,
          parsedOut.text,
          priorMessages.length > 0 ? priorMessages[priorMessages.length - 1].agent_name : null,
          stance,
          inTokens + outTokens,
          neurons
        )
        .run();

      const usage = await getUsageSnapshot(env, user.id);
      await appendEvent(
        env,
        debate.id,
        user.id,
        "message",
        {
          message: {
            id: msgId,
            agent_slug: step.agent_slug,
            agent_name: step.agent_name,
            agent_role: step.agent_role,
            agent_color: agentDef.color,
            model: step.model,
            phase: step.phase,
            round_number: 1,
            content: parsedOut.text,
            reply_to_agent: priorMessages.length > 0 ? priorMessages[priorMessages.length - 1].agent_name : null,
            stance,
            tokens_used: inTokens + outTokens,
            neurons_est: neurons,
            measurement_type: parsedOut.measurementType,
            step_id: step.id,
            run_id: runId,
          },
          usage,
        },
        runId,
        step.id
      );
    }

    return { ok: true };
  } catch (err) {
    const classified = classifyProviderError(err, requestId);
    if (classified.code === "timeout") {
      await markReservationUnknown(env, reserved.reservationId);
      await env.DB.prepare(
        `UPDATE run_steps SET status = 'unknown', error_code = ?2, error_message = ?3, request_id = ?4, measurement_type = 'unknown', updated_at = datetime('now') WHERE id = ?1`
      )
        .bind(step.id, classified.code, classified.error, requestId)
        .run();
    } else {
      await releaseReservation(env, reserved.reservationId);
      await env.DB.prepare(
        `UPDATE run_steps SET status = 'failed', error_code = ?2, error_message = ?3, request_id = ?4, updated_at = datetime('now') WHERE id = ?1`
      )
        .bind(step.id, classified.code, classified.error, requestId)
        .run();
    }
    await appendEvent(env, debate.id, user.id, "step_failed", { stepId: step.id, ...classified }, runId, step.id);
    const httpStatus =
      classified.code === "rate_limited"
        ? 429
        : classified.code === "timeout"
        ? 504
        : classified.code === "provider_access_denied"
        ? 403
        : classified.code === "context_too_long"
        ? 413
        : 502;
    return { ok: false, error: classified, status: httpStatus };
  }
}

async function advanceRun(
  env: Env,
  user: AuthUser,
  debate: { id: string; task_prompt: string; extra_instructions: string | null; mode: string },
  runId: string,
  requestId: string
): Promise<{ status: string; error?: StructuredError; httpStatus?: number }> {
  const runRow = await env.DB.prepare(
    `SELECT id, run_kind, status FROM debate_runs WHERE id = ?1 AND debate_id = ?2 AND user_id = ?3`
  )
    .bind(runId, debate.id, user.id)
    .first<{ id: string; run_kind: string; status: string }>();
  if (!runRow) return { status: "not_found", httpStatus: 404 };
  if (runRow.status === "paused" || runRow.status === "stopped") {
    return { status: runRow.status };
  }

  await env.DB.prepare(
    `UPDATE debate_runs SET status = 'running', updated_at = datetime('now') WHERE id = ?1`
  )
    .bind(runId)
    .run();
  await env.DB.prepare(`UPDATE debates SET status = 'running' WHERE id = ?1 AND user_id = ?2`)
    .bind(debate.id, user.id)
    .run();

  const stepsRes = await env.DB.prepare(
    `SELECT id, step_order, agent_slug, agent_name, agent_role, model, phase, status, attempt_count
     FROM run_steps WHERE run_id = ?1 AND user_id = ?2 ORDER BY step_order ASC`
  )
    .bind(runId, user.id)
    .all<{
      id: string;
      step_order: number;
      agent_slug: string;
      agent_name: string;
      agent_role: string;
      model: string;
      phase: string;
      status: string;
      attempt_count: number;
    }>();

  const steps = stepsRes.results ?? [];
  let lastError: StructuredError | undefined;
  let lastHttp: number | undefined;
  let completedCount = 0;
  let failedCount = 0;

  for (const step of steps) {
    if (step.status === "completed") {
      completedCount++;
      continue;
    }
    if (step.status !== "pending") {
      failedCount++;
      continue;
    }
    const res = await executeSingleStep(
      env,
      user,
      debate,
      runId,
      step,
      runRow.run_kind === "synthesize",
      requestId
    );
    if (res.paused) {
      return { status: "paused" };
    }
    if (res.ok) {
      completedCount++;
    } else {
      failedCount++;
      lastError = res.error;
      lastHttp = res.status;
      // Stop early on quota exhaustion / missing binding / signed_out so we don't spam remaining steps
      if (
        res.error &&
        ["personal_quota_exhausted", "shared_quota_exhausted", "missing_binding"].includes(
          res.error.code
        )
      ) {
        break;
      }
    }
  }

  // Re-read authoritative run status (could have been paused/stopped concurrently)
  const freshRun = await env.DB.prepare(`SELECT status FROM debate_runs WHERE id = ?1`)
    .bind(runId)
    .first<{ status: string }>();
  if (freshRun?.status === "paused" || freshRun?.status === "stopped") {
    return { status: freshRun.status };
  }

  const finalStatus =
    failedCount === 0 && completedCount === steps.length
      ? "completed"
      : completedCount > 0
      ? "partial"
      : "failed";

  await env.DB.prepare(
    `UPDATE debate_runs
     SET status = ?2, error_code = ?3, error_message = ?4, request_id = ?5,
         completed_at = CASE WHEN ?2 IN ('completed', 'partial', 'failed') THEN datetime('now') ELSE completed_at END,
         updated_at = datetime('now')
     WHERE id = ?1`
  )
    .bind(runId, finalStatus, lastError?.code || null, lastError?.error || null, requestId)
    .run();

  // Sync aggregate totals onto debates row for backwards compatibility
  const agg = await env.DB.prepare(
    `SELECT COALESCE(SUM(tokens_used), 0) AS totalTokens, COALESCE(SUM(neurons_est), 0) AS totalNeurons
     FROM messages WHERE debate_id = ?1 AND user_id = ?2`
  )
    .bind(debate.id, user.id)
    .first<{ totalTokens: number; totalNeurons: number }>();

  await env.DB.prepare(
    `UPDATE debates
     SET status = ?2,
         total_tokens = ?3,
         estimated_neurons = ?4,
         completed_at = CASE WHEN ?2 IN ('completed', 'partial') THEN datetime('now') ELSE completed_at END
     WHERE id = ?1 AND user_id = ?5`
  )
    .bind(debate.id, finalStatus, agg?.totalTokens ?? 0, agg?.totalNeurons ?? 0, user.id)
    .run();

  await appendEvent(
    env,
    debate.id,
    user.id,
    "status",
    {
      status: finalStatus,
      runId,
      completedCount,
      failedCount,
      totalTokens: agg?.totalTokens ?? 0,
      estimatedNeurons: agg?.totalNeurons ?? 0,
      error: lastError || null,
    },
    runId
  );

  return { status: finalStatus, error: lastError, httpStatus: lastHttp };
}

function cleanOAuthValue(val?: string): string {
  return (val || "").trim().replace(/^["']|["']$/g, "");
}

function getOAuthDiagnostics(env: Env, url: URL) {
  const rawId = env.GOOGLE_CLIENT_ID || "";
  const rawSecret = env.GOOGLE_CLIENT_SECRET || "";
  const clientId = cleanOAuthValue(rawId);
  const clientSecret = cleanOAuthValue(rawSecret);
  const redirectUri = `${url.origin}${env.GOOGLE_REDIRECT_PATH || "/auth/google/callback"}`;
  return {
    clientId,
    clientSecret,
    redirectUri,
    flags: {
      clientIdPresent: rawId.length > 0,
      clientIdHasWhitespace: rawId !== rawId.trim(),
      clientIdHasQuotes: /^["']|["']$/.test(rawId.trim()),
      clientIdValidFormat: /\.apps\.googleusercontent\.com$/.test(clientId),
      clientSecretPresent: rawSecret.length > 0,
      clientSecretHasWhitespace: rawSecret !== rawSecret.trim(),
      clientSecretHasQuotes: /^["']|["']$/.test(rawSecret.trim()),
      clientSecretLength: clientSecret.length,
      clientSecretPrefixOk: clientSecret.startsWith("GOCSPX-"),
      redirectUri,
    },
  };
}

function decodeJwtPayload(token: string): Record<string, unknown> | null {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const b64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
    return JSON.parse(atob(padded)) as Record<string, unknown>;
  } catch {
    return null;
  }
}

async function handleGoogleStart(req: Request, env: Env, url: URL): Promise<Response> {
  const diag = getOAuthDiagnostics(env, url);
  if (!diag.clientId || !diag.clientSecret) {
    return errorResponse(
      "missing_binding",
      "Google OAuth credentials are not configured on this Worker.",
      503,
      "Use Local AI mode or ask the operator to configure Google OAuth.",
      false
    );
  }
  const isLink = url.pathname === "/auth/google/link";
  const owner = isLink ? await getSessionUser(req, env) : null;
  if (isLink && !owner) return Response.redirect(`${url.origin}/auth/google/start`, 302);

  const provider = isLink ? normalizeProvider(url.searchParams.get("provider")) : "";
  const returnTo = safeReturnTo(url.searchParams.get("returnTo"));
  const rawState = randomToken(24);
  const stateHash = await sha256Hex(rawState);
  const pkceVerifier = base64Url(crypto.getRandomValues(new Uint8Array(32)));
  const pkceChallenge = await pkceChallengeS256(pkceVerifier);
  const nonce = randomToken(16);
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();

  await env.DB.prepare(
    `INSERT INTO oauth_transactions (state_hash, pkce_verifier, nonce, mode, owner_user_id, owner_session_id_hash, provider, return_to, expires_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)`
  )
    .bind(
      stateHash,
      pkceVerifier,
      nonce,
      isLink ? "link" : "login",
      owner?.id || null,
      owner ? await sha256Hex(owner.session_id) : null,
      provider || null,
      returnTo,
      expiresAt
    )
    .run();

  const authUrl = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  authUrl.searchParams.set("client_id", diag.clientId);
  authUrl.searchParams.set("redirect_uri", diag.redirectUri);
  authUrl.searchParams.set("response_type", "code");
  authUrl.searchParams.set("scope", "openid email profile");
  authUrl.searchParams.set("state", rawState);
  authUrl.searchParams.set("nonce", nonce);
  authUrl.searchParams.set("code_challenge", pkceChallenge);
  authUrl.searchParams.set("code_challenge_method", "S256");
  authUrl.searchParams.set("access_type", "online");
  authUrl.searchParams.set("prompt", "select_account");

  return new Response(null, {
    status: 302,
    headers: {
      Location: authUrl.toString(),
      "Set-Cookie": cookieStr(OAUTH_TX_COOKIE, rawState, 600, url.protocol === "https:"),
    },
  });
}

async function handleGoogleCallback(req: Request, env: Env, url: URL): Promise<Response> {
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const savedState = parseCookies(req)[OAUTH_TX_COOKIE];
  const isHttps = url.protocol === "https:";
  const clearTx = cookieStr(OAUTH_TX_COOKIE, "", 0, isHttps);

  if (!state || !savedState || state !== savedState) {
    return new Response(null, {
      status: 302,
      headers: { Location: `${url.origin}/?auth_error=invalid_state`, "Set-Cookie": clearTx },
    });
  }

  const stateHash = await sha256Hex(state);
  const tx = await env.DB.prepare(
    `SELECT * FROM oauth_transactions WHERE state_hash = ?1`
  )
    .bind(stateHash)
    .first<{
      state_hash: string;
      pkce_verifier: string;
      nonce: string;
      mode: "login" | "link";
      owner_user_id: string | null;
      owner_session_id_hash: string | null;
      provider: string | null;
      return_to: string;
      expires_at: string;
      used_at: string | null;
    }>();

  if (!tx || tx.used_at || new Date(tx.expires_at).getTime() <= Date.now()) {
    return new Response(null, {
      status: 302,
      headers: { Location: `${url.origin}/?auth_error=expired_tx`, "Set-Cookie": clearTx },
    });
  }

  // Mark one-time transaction consumed immediately
  await env.DB.prepare(`UPDATE oauth_transactions SET used_at = datetime('now') WHERE state_hash = ?1`)
    .bind(stateHash)
    .run();

  if (!code) {
    return new Response(null, {
      status: 302,
      headers: {
        Location: `${url.origin}/?${tx.mode === "link" ? "linkCancelled=1" : "auth_error=cancelled"}`,
        "Set-Cookie": clearTx,
      },
    });
  }

  const diag = getOAuthDiagnostics(env, url);
  if (!diag.clientId || !diag.clientSecret) {
    return new Response(null, {
      status: 302,
      headers: { Location: `${url.origin}/?auth_error=oauth_unconfigured`, "Set-Cookie": clearTx },
    });
  }

  const isLinking = tx.mode === "link";
  const owner = isLinking ? await getSessionUser(req, env) : null;
  if (
    isLinking &&
    (!owner ||
      owner.id !== tx.owner_user_id ||
      (await sha256Hex(owner.session_id)) !== tx.owner_session_id_hash)
  ) {
    return new Response(null, {
      status: 302,
      headers: { Location: `${url.origin}/?auth_error=invalid_link_session`, "Set-Cookie": clearTx },
    });
  }

  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: diag.clientId,
      client_secret: diag.clientSecret,
      redirect_uri: diag.redirectUri,
      grant_type: "authorization_code",
      code_verifier: tx.pkce_verifier,
    }),
  });

  if (!tokenRes.ok) {
    let oauthError = "unknown_error";
    try {
      const errBody = (await tokenRes.json()) as { error?: string };
      oauthError = String(errBody.error || "unknown_error").slice(0, 64);
    } catch {}
    console.error(JSON.stringify({ event: "google_token_exchange_failed", httpStatus: tokenRes.status, oauthError }));
    return new Response(null, {
      status: 302,
      headers: {
        Location: `${url.origin}/?auth_error=token_exchange_failed&reason=${encodeURIComponent(oauthError)}`,
        "Set-Cookie": clearTx,
      },
    });
  }

  const tokens = (await tokenRes.json()) as { access_token?: string; id_token?: string };
  if (!tokens.access_token || !tokens.id_token) {
    return new Response(null, {
      status: 302,
      headers: { Location: `${url.origin}/?auth_error=missing_token`, "Set-Cookie": clearTx },
    });
  }

  // Validate id_token claims (iss, aud, exp, nonce)
  const claims = decodeJwtPayload(tokens.id_token);
  const validIss = claims?.iss === "https://accounts.google.com" || claims?.iss === "accounts.google.com";
  const validAud = claims?.aud === diag.clientId;
  const validExp = typeof claims?.exp === "number" && claims.exp * 1000 > Date.now();
  const validNonce = claims?.nonce === tx.nonce;
  if (!claims || !validIss || !validAud || !validExp || !validNonce) {
    return new Response(null, {
      status: 302,
      headers: { Location: `${url.origin}/?auth_error=invalid_id_token`, "Set-Cookie": clearTx },
    });
  }

  const userRes = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
    headers: { Authorization: `Bearer ${tokens.access_token}` },
  });
  if (!userRes.ok) {
    return new Response(null, {
      status: 302,
      headers: { Location: `${url.origin}/?auth_error=userinfo_failed`, "Set-Cookie": clearTx },
    });
  }
  const profile = (await userRes.json()) as {
    sub: string;
    email: string;
    name?: string;
    picture?: string;
    email_verified?: boolean;
  };
  if (!profile.sub || !profile.email || profile.email_verified !== true || profile.sub !== claims.sub) {
    return new Response(null, {
      status: 302,
      headers: { Location: `${url.origin}/?auth_error=unverified_profile`, "Set-Cookie": clearTx },
    });
  }

  if (isLinking && owner) {
    const provider = normalizeProvider(tx.provider);
    let linkedId = owner.id;
    if (profile.email !== owner.email) {
      linkedId = `lga_${(await sha256Hex(`${owner.id}:${claims.iss}:${profile.sub}`)).slice(0, 16)}`;
      await env.DB.prepare(
        `INSERT INTO linked_google_accounts (id, owner_user_id, google_sub, email, name, avatar_url, is_primary)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, 0)
         ON CONFLICT(owner_user_id, google_sub) DO UPDATE SET
           email = excluded.email, name = excluded.name, avatar_url = excluded.avatar_url`
      )
        .bind(linkedId, owner.id, profile.sub, profile.email, profile.name || profile.email, profile.picture || null)
        .run();
      const row = await env.DB.prepare(
        `SELECT id FROM linked_google_accounts WHERE owner_user_id = ?1 AND google_sub = ?2`
      )
        .bind(owner.id, profile.sub)
        .first<{ id: string }>();
      if (row?.id) linkedId = row.id;
    }
    if (provider) {
      await env.DB.prepare(
        `INSERT INTO council_provider_choices (owner_user_id, provider, account_id, updated_at)
         VALUES (?1, ?2, ?3, datetime('now'))
         ON CONFLICT(owner_user_id, provider) DO UPDATE SET
           account_id = excluded.account_id, updated_at = datetime('now')`
      )
        .bind(owner.id, provider, linkedId)
        .run();
    }
    return new Response(null, {
      status: 302,
      headers: {
        Location: `${url.origin}/?linked=1&provider=${encodeURIComponent(provider)}`,
        "Set-Cookie": clearTx,
      },
    });
  }

  // Rotate any previous session on login
  const prevSession = await getSessionUser(req, env);
  if (prevSession) {
    await env.DB.prepare(`DELETE FROM sessions WHERE id = ?1`).bind(prevSession.session_id).run();
  }

  // Identity keyed by issuer + subject (preserving backwards compatibility with existing google_sub rows)
  const existingBySub = await env.DB.prepare(`SELECT id FROM users WHERE google_sub = ?1`)
    .bind(profile.sub)
    .first<{ id: string }>();
  const userId =
    existingBySub?.id || `usr_${(await sha256Hex(`${claims.iss}:${profile.sub}`)).slice(0, 16)}`;

  await env.DB.prepare(
    `INSERT INTO users (id, google_sub, email, name, avatar_url)
     VALUES (?1, ?2, ?3, ?4, ?5)
     ON CONFLICT(google_sub) DO UPDATE SET
       email = excluded.email, name = excluded.name, avatar_url = excluded.avatar_url, updated_at = datetime('now')`
  )
    .bind(userId, profile.sub, profile.email, profile.name || profile.email, profile.picture || null)
    .run();

  const sessionToken = randomToken(32);
  const tokenHash = await sha256Hex(sessionToken);
  const csrfToken = randomToken(16);
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

  await env.DB.prepare(
    `INSERT INTO sessions (id, user_id, token_hash, csrf_token, expires_at) VALUES (?1, ?2, ?3, ?4, ?5)`
  )
    .bind(`ses_${crypto.randomUUID().slice(0, 12)}`, userId, tokenHash, csrfToken, expiresAt)
    .run();

  const headers = new Headers();
  headers.set("Location", `${url.origin}${safeReturnTo(tx.return_to)}`);
  headers.append("Set-Cookie", cookieStr(SESSION_COOKIE, sessionToken, 7 * 24 * 60 * 60, isHttps));
  headers.append("Set-Cookie", clearTx);
  return new Response(null, { status: 302, headers });
}

async function handleGoogleAccountsAndChoices(req: Request, env: Env, url: URL): Promise<Response> {
  const u = await getSessionUser(req, env);
  if (!u) return errorResponse("signed_out", "Please sign in with Google.", 401, "Sign in to manage linked accounts.");

  if (req.method === "GET" && url.pathname === "/api/google-accounts") {
    const [linked, prefs] = await Promise.all([
      env.DB.prepare(
        `SELECT id, email, name, avatar_url, is_primary FROM linked_google_accounts WHERE owner_user_id = ?1 AND is_primary = 0 AND email <> ?2 ORDER BY created_at ASC`
      )
        .bind(u.id, u.email)
        .all(),
      env.DB.prepare(`SELECT provider, account_id FROM council_provider_choices WHERE owner_user_id = ?1`)
        .bind(u.id)
        .all(),
    ]);
    return json(
      {
        accounts: [
          { id: u.id, email: u.email, name: u.name, avatar_url: u.avatar_url, is_primary: 1 },
          ...(linked.results ?? []),
        ],
        choices: prefs.results ?? [],
      },
      200,
      { "Cache-Control": "private, no-store" }
    );
  }

  if (req.method === "GET" && url.pathname === "/api/provider-choices") {
    const prefs = await env.DB.prepare(`SELECT provider, account_id FROM council_provider_choices WHERE owner_user_id = ?1`)
      .bind(u.id)
      .all();
    return json({ choices: prefs.results ?? [] }, 200, { "Cache-Control": "private, no-store" });
  }

  if (!validateCsrf(req, url, u)) {
    return errorResponse("csrf_invalid", "Session security token missing or invalid.", 403, "Refresh the page and retry.");
  }

  if (
    (req.method === "POST" && url.pathname === "/api/provider-choices") ||
    (req.method === "PUT" && url.pathname === "/api/provider-choice")
  ) {
    const body = (await req.json()) as { provider?: string; accountId?: string };
    const provider = normalizeProvider(body.provider);
    const accountId = String(body.accountId || "").trim();
    if (!provider) return errorResponse("validation_error", "Invalid provider.", 400, "Select a supported provider.");

    if (!accountId) {
      await env.DB.prepare(`DELETE FROM council_provider_choices WHERE owner_user_id = ?1 AND provider = ?2`)
        .bind(u.id, provider)
        .run();
      return json({ ok: true, provider, accountId: "" });
    }
    const isPrimary = accountId === "primary" || accountId === u.id;
    const storedAccountId = isPrimary ? u.id : accountId;
    if (!isPrimary) {
      const owned = await env.DB.prepare(
        `SELECT id FROM linked_google_accounts WHERE owner_user_id = ?1 AND id = ?2 AND is_primary = 0`
      )
        .bind(u.id, accountId)
        .first();
      if (!owned) return errorResponse("provider_access_denied", "Choose one of your linked Google accounts.", 403, "Link the account first.");
    }
    await env.DB.prepare(
      `INSERT INTO council_provider_choices (owner_user_id, provider, account_id, updated_at)
       VALUES (?1, ?2, ?3, datetime('now'))
       ON CONFLICT(owner_user_id, provider) DO UPDATE SET
         account_id = excluded.account_id, updated_at = datetime('now')`
    )
      .bind(u.id, provider, storedAccountId)
      .run();
    return json({ ok: true, provider, accountId: storedAccountId });
  }

  if (req.method === "DELETE" && url.pathname === "/api/provider-choices") {
    const provider = normalizeProvider(url.searchParams.get("provider"));
    if (!provider) return errorResponse("validation_error", "Invalid provider.", 400, "Provide a valid provider ID.");
    await env.DB.prepare(`DELETE FROM council_provider_choices WHERE owner_user_id = ?1 AND provider = ?2`)
      .bind(u.id, provider)
      .run();
    return json({ ok: true, provider });
  }

  if (req.method === "DELETE" && url.pathname === "/auth/google/unlink") {
    const accountId = String(url.searchParams.get("accountId") || "").trim();
    if (!accountId || accountId === "primary" || accountId === u.id) {
      return errorResponse("validation_error", "Cannot unlink your primary account.", 400, "Remove a secondary account instead.");
    }
    await env.DB.prepare(
      `DELETE FROM linked_google_accounts WHERE id = ?1 AND owner_user_id = ?2 AND is_primary = 0`
    )
      .bind(accountId, u.id)
      .run();
    await env.DB.prepare(`DELETE FROM council_provider_choices WHERE owner_user_id = ?1 AND account_id = ?2`)
      .bind(u.id, accountId)
      .run();
    return json({ ok: true });
  }

  return errorResponse("validation_error", "Method not allowed.", 405, "Check request method.");
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    const path = url.pathname;
    const isHttps = url.protocol === "https:";
    const requestId = req.headers.get("X-Request-Id") || makeRequestId();

    try {
      // ---- Google OAuth & Account Linking ----
      if (["/api/google-accounts", "/api/provider-choices", "/api/provider-choice", "/auth/google/unlink"].includes(path)) {
        return handleGoogleAccountsAndChoices(req, env, url);
      }
      if ((path === "/auth/google/start" || path === "/auth/google/link") && req.method === "GET") {
        return handleGoogleStart(req, env, url);
      }
      if (path === "/auth/google/callback" && req.method === "GET") {
        return handleGoogleCallback(req, env, url);
      }

      // ---- Safe OAuth diagnostics (never exposes secrets/codes/emails) ----
      if (path === "/api/auth/diagnose" && req.method === "GET") {
        const diag = getOAuthDiagnostics(env, url);
        let probeStatus = 0;
        let probeError = "not_run";
        if (diag.clientId && diag.clientSecret) {
          const probeRes = await fetch("https://oauth2.googleapis.com/token", {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body: new URLSearchParams({
              code: "diagnostic_probe_invalid",
              client_id: diag.clientId,
              client_secret: diag.clientSecret,
              redirect_uri: diag.redirectUri,
              grant_type: "authorization_code",
            }),
          });
          probeStatus = probeRes.status;
          try {
            const p = (await probeRes.json()) as { error?: string };
            probeError = String(p.error || "unknown");
          } catch {
            probeError = "non_json";
          }
        }
        return json({ ...diag.flags, probeStatus, probeError });
      }

      // ---- Public status & server-owned model registry ----
      if (path === "/api/status" && req.method === "GET") {
        const usage = await getUsageSnapshot(env);
        return json({
          app: env.APP_NAME || "Council AI",
          engine: "cloudflare-workers-ai",
          freeTierOnly: true,
          aiBindingAvailable: Boolean(env.AI),
          googleOAuthConfigured: Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET),
          models: MODEL_REGISTRY.map((m) => ({
            ...m,
            availability: env.AI ? m.availability : "unavailable",
            unavailableReason: env.AI ? null : "AI binding is not configured in this environment.",
          })),
          usage,
        });
      }

      if (path === "/api/models" && req.method === "GET") {
        return json({
          models: MODEL_REGISTRY.map((m) => ({
            ...m,
            availability: env.AI ? m.availability : "unavailable",
            unavailableReason: env.AI ? null : "AI binding is not configured in this environment.",
          })),
        });
      }

      // ---- Auth session ----
      if (path === "/api/auth/me" && req.method === "GET") {
        const user = await getSessionUser(req, env);
        if (!user) return json({ authenticated: false, user: null }, 200, { "Cache-Control": "no-store" });
        const usage = await getUsageSnapshot(env, user.id);
        return json(
          {
            authenticated: true,
            user: { id: user.id, email: user.email, name: user.name, avatarUrl: user.avatar_url },
            csrfToken: user.csrf_token,
            usage,
          },
          200,
          { "Cache-Control": "private, no-store" }
        );
      }

      if (path === "/api/auth/logout" && req.method === "POST") {
        const user = await getSessionUser(req, env);
        if (user) {
          if (!validateCsrf(req, url, user)) {
            return errorResponse("csrf_invalid", "Invalid CSRF token.", 403, "Refresh the page and try again.", false, requestId);
          }
          await env.DB.prepare(`DELETE FROM sessions WHERE id = ?1`).bind(user.session_id).run();
        }
        return json({ ok: true }, 200, { "Set-Cookie": cookieStr(SESSION_COOKIE, "", 0, isHttps) });
      }

      if (path === "/api/auth/account" && req.method === "DELETE") {
        const user = await getSessionUser(req, env);
        if (!user) return errorResponse("signed_out", "Unauthorized.", 401, "Sign in with Google.", false, requestId);
        if (!validateCsrf(req, url, user)) {
          return errorResponse("csrf_invalid", "Invalid CSRF token.", 403, "Refresh the page and try again.", false, requestId);
        }
        await env.DB.prepare(`DELETE FROM users WHERE id = ?1`).bind(user.id).run();
        return json({ ok: true }, 200, { "Set-Cookie": cookieStr(SESSION_COOKIE, "", 0, isHttps) });
      }

      // ---- Protected /api/* routes ----
      if (path.startsWith("/api/")) {
        const user = await getSessionUser(req, env);
        if (!user) {
          return errorResponse(
            "signed_out",
            "Please sign in with Google to use Council AI Cloud.",
            401,
            "Sign in with Google or switch to Local AI mode.",
            false,
            requestId
          );
        }

        // Enforce CSRF on ALL mutations
        if (["POST", "PUT", "PATCH", "DELETE"].includes(req.method) && !validateCsrf(req, url, user)) {
          return errorResponse(
            "csrf_invalid",
            "Security verification failed (CSRF token missing or mismatched).",
            403,
            "Refresh the page and retry your action.",
            false,
            requestId
          );
        }

        const ip = req.headers.get("CF-Connecting-IP") || "local";
        if (!(await checkRateLimitKV(env, `${user.id}:${ip}`, 60))) {
          return errorResponse(
            "rate_limited",
            "Too many requests in a short window. Daily quota is not necessarily exhausted.",
            429,
            "Wait a few seconds and retry.",
            true,
            requestId
          );
        }

        // Usage ledger endpoint
        if (path === "/api/usage" && req.method === "GET") {
          const usage = await getUsageSnapshot(env, user.id);
          let reservations: unknown[] = [];
          try {
            const rr = await env.DB.prepare(
              `SELECT id, debate_id, run_id, step_id, model, reserved_neurons, settled_neurons, measured_neurons, input_tokens, output_tokens, measurement_type, status, created_at
               FROM usage_reservations WHERE user_id = ?1 ORDER BY created_at DESC LIMIT 40`
            )
              .bind(user.id)
              .all();
            reservations = rr.results ?? [];
          } catch {}
          return json({ usage, reservations }, 200, { "Cache-Control": "private, no-store" });
        }

        // Model verification test
        if (path === "/api/models/test" && req.method === "POST") {
          const body = (await req.json()) as { model?: string };
          const model = String(body.model || "").trim();
          if (!MODEL_MAP.has(model)) {
            return errorResponse("bad_model_id", "Model is not in the server-owned free registry.", 400, "Choose a listed free-tier model.", false, requestId);
          }
          if (!env.AI) {
            return errorResponse("missing_binding", "Cloudflare AI binding is unavailable.", 503, "Switch to Local AI mode.", false, requestId);
          }
          const startedAt = Date.now();
          try {
            const out = await env.AI.run(model, {
              messages: [{ role: "user", content: "Reply with exactly: OK" }],
              max_tokens: 8,
              temperature: 0,
            });
            return json({ ok: true, model, latencyMs: Date.now() - startedAt, sample: extractAiResult(out).text.slice(0, 40) });
          } catch (err) {
            const c = classifyProviderError(err, requestId);
            return errorResponse(c.code, c.error, 502, c.action, c.retryable, requestId);
          }
        }

        // Teams / Direct Chats
        if (path === "/api/teams" && req.method === "GET") {
          const res = await env.DB.prepare(
            `SELECT id, name, description, chat_type, is_pinned, members_json, created_at, updated_at
             FROM teams WHERE user_id = ?1 ORDER BY is_pinned DESC, updated_at DESC`
          )
            .bind(user.id)
            .all();
          return json({ teams: res.results ?? [] });
        }

        if (path === "/api/teams" && req.method === "POST") {
          const body = (await req.json()) as { name?: string; description?: string; members?: string[] };
          const members = (Array.isArray(body.members) ? body.members : []).filter((m) => MODEL_MAP.has(m));
          if (members.length === 0) {
            return errorResponse("validation_error", "Select at least one valid model.", 400, "Pick a model from the list.", false, requestId);
          }
          const chatType = members.length === 1 ? "direct" : "group";
          const name = String(body.name || (chatType === "direct" ? MODEL_MAP.get(members[0])!.name : "New Team"))
            .trim()
            .slice(0, 80);
          const id = `tm_${crypto.randomUUID().slice(0, 12)}`;
          await env.DB.prepare(
            `INSERT INTO teams (id, user_id, name, description, chat_type, is_pinned, members_json)
             VALUES (?1, ?2, ?3, ?4, ?5, 0, ?6)`
          )
            .bind(id, user.id, name, String(body.description || "").slice(0, 300), chatType, JSON.stringify(members))
            .run();
          return json({ team: { id, name, description: body.description || "", chat_type: chatType, is_pinned: 0, members } }, 201);
        }

        const teamMatch = path.match(/^\/api\/teams\/([^/]+)$/);
        if (teamMatch && req.method === "PATCH") {
          const tid = teamMatch[1];
          const existing = await env.DB.prepare(`SELECT id, members_json FROM teams WHERE id = ?1 AND user_id = ?2`)
            .bind(tid, user.id)
            .first<{ id: string; members_json: string }>();
          if (!existing) return errorResponse("not_found", "Team not found.", 404, "Refresh your sidebar.", false, requestId);
          const body = (await req.json()) as { name?: string; description?: string; isPinned?: boolean; members?: string[] };
          const nextMembers = Array.isArray(body.members)
            ? body.members.filter((m) => MODEL_MAP.has(m))
            : JSON.parse(existing.members_json || "[]");
          await env.DB.prepare(
            `UPDATE teams SET
               name = COALESCE(?3, name),
               description = COALESCE(?4, description),
               is_pinned = COALESCE(?5, is_pinned),
               members_json = ?6,
               updated_at = datetime('now')
             WHERE id = ?1 AND user_id = ?2`
          )
            .bind(
              tid,
              user.id,
              typeof body.name === "string" ? body.name.trim().slice(0, 80) : null,
              typeof body.description === "string" ? body.description.slice(0, 300) : null,
              typeof body.isPinned === "boolean" ? (body.isPinned ? 1 : 0) : null,
              JSON.stringify(nextMembers)
            )
            .run();
          return json({ ok: true, id: tid, members: nextMembers, historyScopeNotice: "Changes apply to future turns. New members see conversation history only when shared." });
        }

        if (teamMatch && req.method === "DELETE") {
          await env.DB.prepare(`DELETE FROM teams WHERE id = ?1 AND user_id = ?2`).bind(teamMatch[1], user.id).run();
          return json({ ok: true });
        }

        // Projects
        if (path === "/api/projects" && req.method === "GET") {
          const res = await env.DB.prepare(
            `SELECT id, name, description, color, created_at FROM projects WHERE user_id = ?1 ORDER BY created_at DESC`
          )
            .bind(user.id)
            .all();
          return json({ projects: res.results ?? [] });
        }
        if (path === "/api/projects" && req.method === "POST") {
          const body = (await req.json()) as { name?: string; description?: string; color?: string };
          const name = String(body.name || "").trim().slice(0, 80);
          if (name.length < 2) return errorResponse("validation_error", "Project name required.", 400, "Enter at least 2 characters.", false, requestId);
          const id = `prj_${crypto.randomUUID().slice(0, 10)}`;
          await env.DB.prepare(`INSERT INTO projects (id, user_id, name, description, color) VALUES (?1, ?2, ?3, ?4, ?5)`)
            .bind(id, user.id, name, String(body.description || "").slice(0, 300), body.color || "#7C5CFC")
            .run();
          return json({ id, name }, 201);
        }

        // List debates
        if (path === "/api/debates" && req.method === "GET") {
          const q = (url.searchParams.get("q") || "").trim().toLowerCase();
          const res = await env.DB.prepare(
            `SELECT id, title, task_prompt, mode, status, current_phase, max_rounds, current_round, estimated_neurons, total_tokens, is_saved, created_at, completed_at
             FROM debates WHERE user_id = ?1 ORDER BY created_at DESC LIMIT 80`
          )
            .bind(user.id)
            .all<{ id: string; title: string; task_prompt: string }>();
          const list = (res.results ?? []).filter((d) =>
            q ? d.title.toLowerCase().includes(q) || d.task_prompt.toLowerCase().includes(q) : true
          );
          return json({ debates: list }, 200, { "Cache-Control": "private, no-store" });
        }

        // Create debate + initial run + pending steps (DOES NOT auto-run inference!)
        if (path === "/api/debates" && req.method === "POST") {
          const body = (await req.json()) as {
            taskPrompt?: string;
            mode?: string;
            projectId?: string;
            selectedModels?: string[];
            idempotencyKey?: string;
          };
          const taskPrompt = String(body.taskPrompt || "").trim();
          const taskLength = Array.from(taskPrompt).length;
          if (taskLength < 3 || taskLength > MAX_TASK_CHARS) {
            return errorResponse(
              "validation_error",
              "Enter a task between 3 and 100,000 characters.",
              400,
              "Adjust the prompt length and submit again.",
              false,
              requestId
            );
          }

          const requestedModels = Array.isArray(body.selectedModels) ? body.selectedModels : [];
          const badModel = requestedModels.find((m) => !MODEL_MAP.has(m));
          if (badModel) {
            return errorResponse("bad_model_id", `Model '${badModel}' is not in the server registry.`, 400, "Select a valid free-tier model.", false, requestId);
          }

          const usage = await getUsageSnapshot(env, user.id);
          if (usage.exhaustedScope === "shared") {
            return errorResponse(
              "shared_quota_exhausted",
              "Shared free-tier daily quota reached. Resets at 00:00 UTC.",
              429,
              "Switch to Local AI mode or wait until the daily reset.",
              false,
              requestId,
              { usage }
            );
          }
          if (usage.exhaustedScope === "personal") {
            return errorResponse(
              "personal_quota_exhausted",
              "Your personal free-tier daily quota reached. Resets at 00:00 UTC.",
              429,
              "Switch to Local AI mode or wait until the daily reset.",
              false,
              requestId,
              { usage }
            );
          }

          const mode = ["auto", "autopilot", "direct", "group", "debate"].includes(body.mode || "")
            ? body.mode === "autopilot"
              ? "auto"
              : (body.mode as string)
            : "auto";
          const agents = buildPlanAgents(mode, requestedModels, taskPrompt, usage.user.remainingNeurons);
          const id = `deb_${crypto.randomUUID().slice(0, 12)}`;
          const title = taskPrompt.replace(/\s+/g, " ").slice(0, 72);

          await env.DB.prepare(
            `INSERT INTO debates (id, user_id, project_id, title, task_prompt, mode, status, current_phase, max_rounds)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'queued', 'understanding', 1)`
          )
            .bind(id, user.id, body.projectId || null, title, taskPrompt, mode)
            .run();

          const runKind =
            mode === "direct" ? "direct" : mode === "group" ? "group" : "debate";
          const { runId } = await createRunWithSteps(env, {
            debateId: id,
            userId: user.id,
            runKind,
            idempotencyKey: req.headers.get("Idempotency-Key") || body.idempotencyKey || null,
            agents,
          });

          await appendEvent(
            env,
            id,
            user.id,
            "run_created",
            { runId, mode, status: "queued", agents: agents.map((a) => ({ slug: a.slug, name: a.name, role: a.role, model: a.model })) },
            runId
          );

          return json(
            {
              debate: { id, title, task_prompt: taskPrompt, mode, status: "queued", total_tokens: 0, estimated_neurons: 0 },
              runId,
              agents: agents.map((a) => ({ slug: a.slug, name: a.name, role: a.role, color: a.color, model: a.model })),
              usage,
            },
            201
          );
        }

        // Single debate detail + runs + steps + files (strict owner check)
        const detailMatch = path.match(/^\/api\/debates\/([^/]+)$/);
        if (detailMatch && req.method === "GET") {
          const id = detailMatch[1];
          const debate = await env.DB.prepare(`SELECT * FROM debates WHERE id = ?1 AND user_id = ?2`)
            .bind(id, user.id)
            .first();
          if (!debate) return errorResponse("not_found", "Debate not found.", 404, "Select one of your debates.", false, requestId);

          const [messages, finalAnswer, versions, runs, steps, files, usage] = await Promise.all([
            env.DB.prepare(`SELECT * FROM messages WHERE debate_id = ?1 AND user_id = ?2 ORDER BY created_at ASC`).bind(id, user.id).all(),
            env.DB.prepare(`SELECT * FROM final_answers WHERE debate_id = ?1 AND user_id = ?2`).bind(id, user.id).first(),
            env.DB.prepare(`SELECT * FROM answer_versions WHERE debate_id = ?1 ORDER BY version_number DESC`).bind(id).all(),
            env.DB.prepare(`SELECT * FROM debate_runs WHERE debate_id = ?1 AND user_id = ?2 ORDER BY created_at DESC`).bind(id, user.id).all(),
            env.DB.prepare(`SELECT * FROM run_steps WHERE debate_id = ?1 AND user_id = ?2 ORDER BY created_at ASC, step_order ASC`).bind(id, user.id).all(),
            env.DB.prepare(`SELECT id, filename, mime_type, size_bytes, excerpt, created_at FROM documents WHERE debate_id = ?1 AND user_id = ?2 ORDER BY created_at DESC`).bind(id, user.id).all(),
            getUsageSnapshot(env, user.id),
          ]);

          return json(
            {
              debate,
              messages: messages.results ?? [],
              finalAnswer,
              versions: versions.results ?? [],
              runs: runs.results ?? [],
              steps: steps.results ?? [],
              files: files.results ?? [],
              usage,
            },
            200,
            { "Cache-Control": "private, no-store" }
          );
        }

        // Debate files upload/delete (strict owner check)
        const filesMatch = path.match(/^\/api\/debates\/([^/]+)\/files$/);
        if (filesMatch && req.method === "POST") {
          const id = filesMatch[1];
          const debate = await env.DB.prepare(`SELECT id FROM debates WHERE id = ?1 AND user_id = ?2`)
            .bind(id, user.id)
            .first();
          if (!debate) return errorResponse("not_found", "Debate not found.", 404, "Select your own debate.", false, requestId);
          const body = (await req.json()) as { filename?: string; mimeType?: string; content?: string };
          const filename = String(body.filename || "file.txt").slice(0, 120);
          const content = String(body.content || "");
          const sizeBytes = new TextEncoder().encode(content).byteLength;
          if (sizeBytes > 200_000) {
            return errorResponse("validation_error", "File exceeds 200 KB limit.", 400, "Upload a smaller text file.", false, requestId);
          }
          const fid = `doc_${crypto.randomUUID().slice(0, 12)}`;
          await env.DB.prepare(
            `INSERT INTO documents (id, user_id, debate_id, filename, mime_type, size_bytes, excerpt)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)`
          )
            .bind(fid, user.id, id, filename, String(body.mimeType || "text/plain").slice(0, 80), sizeBytes, content.slice(0, 4000))
            .run();
          return json({ file: { id: fid, filename, size_bytes: sizeBytes } }, 201);
        }

        // Idempotent commands endpoint (replaces overloaded stream execution)
        const cmdMatch = path.match(/^\/api\/debates\/([^/]+)\/(command|control)$/);
        if (cmdMatch && req.method === "POST") {
          const id = cmdMatch[1];
          const debate = await env.DB.prepare(
            `SELECT id, task_prompt, extra_instructions, mode, status FROM debates WHERE id = ?1 AND user_id = ?2`
          )
            .bind(id, user.id)
            .first<{ id: string; task_prompt: string; extra_instructions: string | null; mode: string; status: string }>();
          if (!debate) return errorResponse("not_found", "Debate not found.", 404, "Check your debate list.", false, requestId);

          const body = (await req.json()) as {
            action?: string;
            runId?: string;
            stepId?: string;
            instruction?: string;
            idempotencyKey?: string;
            force?: boolean;
          };
          const action = String(body.action || "").trim();
          const idemKey = req.headers.get("Idempotency-Key") || body.idempotencyKey || null;

          const latestRun = body.runId
            ? await env.DB.prepare(`SELECT id, status, run_kind FROM debate_runs WHERE id = ?1 AND debate_id = ?2 AND user_id = ?3`)
                .bind(body.runId, id, user.id)
                .first<{ id: string; status: string; run_kind: string }>()
            : await env.DB.prepare(`SELECT id, status, run_kind FROM debate_runs WHERE debate_id = ?1 AND user_id = ?2 ORDER BY created_at DESC LIMIT 1`)
                .bind(id, user.id)
                .first<{ id: string; status: string; run_kind: string }>();

          if (action === "save") {
            await env.DB.prepare(`UPDATE debates SET is_saved = 1 WHERE id = ?1 AND user_id = ?2`).bind(id, user.id).run();
            return json({ ok: true, is_saved: 1 });
          }

          if (action === "add_instruction") {
            const instr = String(body.instruction || "").trim().slice(0, 4000);
            if (!instr) return errorResponse("validation_error", "Instruction cannot be empty.", 400, "Type an instruction first.", false, requestId);
            await env.DB.prepare(`UPDATE debates SET extra_instructions = ?1 WHERE id = ?2 AND user_id = ?3`).bind(instr, id, user.id).run();
            await appendEvent(env, id, user.id, "instruction_added", { preview: instr.slice(0, 120) }, latestRun?.id);
            return json({ ok: true });
          }

          if (action === "pause") {
            if (latestRun) {
              await env.DB.prepare(`UPDATE debate_runs SET status = 'paused', updated_at = datetime('now') WHERE id = ?1 AND user_id = ?2`)
                .bind(latestRun.id, user.id)
                .run();
            }
            await env.DB.prepare(`UPDATE debates SET status = 'paused' WHERE id = ?1 AND user_id = ?2`).bind(id, user.id).run();
            await appendEvent(env, id, user.id, "status", { status: "paused", runId: latestRun?.id }, latestRun?.id);
            return json({ ok: true, status: "paused", runId: latestRun?.id || null });
          }

          if (action === "stop") {
            if (latestRun) {
              await env.DB.prepare(`UPDATE debate_runs SET status = 'stopped', updated_at = datetime('now') WHERE id = ?1 AND user_id = ?2`)
                .bind(latestRun.id, user.id)
                .run();
              await env.DB.prepare(
                `UPDATE usage_reservations SET status = 'released', updated_at = datetime('now') WHERE run_id = ?1 AND user_id = ?2 AND status = 'reserved'`
              )
                .bind(latestRun.id, user.id)
                .run();
            }
            await env.DB.prepare(`UPDATE debates SET status = 'stopped' WHERE id = ?1 AND user_id = ?2`).bind(id, user.id).run();
            await appendEvent(env, id, user.id, "status", { status: "stopped", runId: latestRun?.id }, latestRun?.id);
            return json({ ok: true, status: "stopped", runId: latestRun?.id || null });
          }

          if (action === "start" || action === "resume") {
            if (!latestRun) return errorResponse("not_found", "No run found for this debate.", 404, "Start a new debate.", false, requestId);
            await env.DB.prepare(`UPDATE debate_runs SET status = 'running', updated_at = datetime('now') WHERE id = ?1 AND user_id = ?2`)
              .bind(latestRun.id, user.id)
              .run();
            const outcome = await advanceRun(env, user, debate, latestRun.id, requestId);
            const usage = await getUsageSnapshot(env, user.id);
            return json(
              { ok: outcome.status === "completed" || outcome.status === "partial" || outcome.status === "paused", status: outcome.status, runId: latestRun.id, error: outcome.error || null, usage },
              outcome.error && outcome.status === "failed" ? outcome.httpStatus || 502 : 200
            );
          }

          if (action === "retry_step") {
            if (!body.stepId) return errorResponse("validation_error", "Missing stepId.", 400, "Choose a failed step to retry.", false, requestId);
            const step = await env.DB.prepare(
              `SELECT id, run_id, step_order, agent_slug, agent_name, agent_role, model, phase, status, attempt_count
               FROM run_steps WHERE id = ?1 AND debate_id = ?2 AND user_id = ?3`
            )
              .bind(body.stepId, id, user.id)
              .first<{
                id: string;
                run_id: string;
                step_order: number;
                agent_slug: string;
                agent_name: string;
                agent_role: string;
                model: string;
                phase: string;
                status: string;
                attempt_count: number;
              }>();
            if (!step) return errorResponse("not_found", "Step not found.", 404, "Refresh the debate.", false, requestId);
            if (step.status === "unknown" && !body.force) {
              return errorResponse(
                "conflict",
                "This step timed out with an unknown provider outcome. Retrying could duplicate spend.",
                409,
                "Confirm explicitly to force-retry this step.",
                false,
                requestId
              );
            }
            await env.DB.prepare(`UPDATE run_steps SET status = 'pending', updated_at = datetime('now') WHERE id = ?1 AND user_id = ?2`)
              .bind(step.id, user.id)
              .run();
            const res = await executeSingleStep(env, user, debate, step.run_id, { ...step, status: "pending" }, step.agent_slug === "judge", requestId);
            const usage = await getUsageSnapshot(env, user.id);
            return json({ ok: res.ok, error: res.error || null, usage }, res.ok ? 200 : res.status || 502);
          }

          if (action === "synthesize_now") {
            // Creates a synthesis-only run using existing responses (NEVER re-runs prior agents)
            const synth = await createRunWithSteps(env, {
              debateId: id,
              userId: user.id,
              runKind: "synthesize",
              parentRunId: latestRun?.id || null,
              idempotencyKey: idemKey,
              agents: [DEFAULT_AGENTS[4]],
            });
            if (synth.reused) {
              return json({ ok: true, reused: true, runId: synth.runId });
            }
            const outcome = await advanceRun(env, user, debate, synth.runId, requestId);
            const usage = await getUsageSnapshot(env, user.id);
            return json({ ok: !outcome.error, runId: synth.runId, status: outcome.status, error: outcome.error || null, usage }, outcome.error ? outcome.httpStatus || 502 : 200);
          }

          if (action === "rerun") {
            // Creates a NEW child run preserving the parent run and history
            const usage = await getUsageSnapshot(env, user.id);
            const agents = buildPlanAgents(debate.mode, [], debate.task_prompt, usage.user.remainingNeurons);
            const child = await createRunWithSteps(env, {
              debateId: id,
              userId: user.id,
              runKind: "rerun",
              parentRunId: latestRun?.id || null,
              idempotencyKey: idemKey,
              agents,
            });
            if (child.reused) {
              return json({ ok: true, reused: true, runId: child.runId });
            }
            const outcome = await advanceRun(env, user, debate, child.runId, requestId);
            const updatedUsage = await getUsageSnapshot(env, user.id);
            return json({ ok: !outcome.error, runId: child.runId, parentRunId: latestRun?.id || null, status: outcome.status, error: outcome.error || null, usage: updatedUsage }, outcome.error ? outcome.httpStatus || 502 : 200);
          }

          return errorResponse("validation_error", `Unsupported command '${action}'.`, 400, "Use pause, resume, stop, retry_step, synthesize_now, or rerun.", false, requestId);
        }

        // OBSERVER-ONLY SSE STREAM: replays persisted run_events after Last-Event-ID.
        // NEVER triggers inference or spend!
        const streamMatch = path.match(/^\/api\/debates\/([^/]+)\/stream$/);
        if (streamMatch && req.method === "GET") {
          const id = streamMatch[1];
          const debate = await env.DB.prepare(`SELECT id, status FROM debates WHERE id = ?1 AND user_id = ?2`)
            .bind(id, user.id)
            .first<{ id: string; status: string }>();
          if (!debate) return errorResponse("not_found", "Debate not found.", 404, "Select one of your debates.", false, requestId);

          const rawLastId = req.headers.get("Last-Event-ID") || url.searchParams.get("lastEventId") || "0";
          const lastEventId = Number.isFinite(Number(rawLastId)) ? Math.max(0, Number(rawLastId)) : 0;

          const eventsRes = await env.DB.prepare(
            `SELECT event_id, run_id, step_id, event_type, payload_json, created_at
             FROM run_events WHERE debate_id = ?1 AND user_id = ?2 AND event_id > ?3
             ORDER BY event_id ASC LIMIT 200`
          )
            .bind(id, user.id, lastEventId)
            .all<{
              event_id: number;
              run_id: string | null;
              step_id: string | null;
              event_type: string;
              payload_json: string;
              created_at: string;
            }>();

          const encoder = new TextEncoder();
          const lines: string[] = [];
          for (const ev of eventsRes.results ?? []) {
            let parsed: Record<string, unknown> = {};
            try {
              parsed = JSON.parse(ev.payload_json) as Record<string, unknown>;
            } catch {}
            lines.push(
              `id: ${ev.event_id}\ndata: ${JSON.stringify({
                eventId: ev.event_id,
                debateId: id,
                runId: ev.run_id,
                stepId: ev.step_id,
                type: ev.event_type,
                timestamp: ev.created_at,
                ...parsed,
              })}\n\n`
            );
          }
          lines.push(`data: ${JSON.stringify({ type: "sync_complete", debateId: id, status: debate.status, lastEventId })}\n\n`);

          return new Response(encoder.encode(lines.join("")), {
            headers: {
              "Content-Type": "text/event-stream; charset=utf-8",
              "Cache-Control": "no-cache, no-transform",
              "X-Content-Type-Options": "nosniff",
            },
          });
        }

        return errorResponse("not_found", "API route not found.", 404, "Check the request path.", false, requestId);
      }

      // ---- Static Assets (SPA) with no-store for HTML/JS/CSS ----
      const assetRes = await env.ASSETS.fetch(req);
      const outRes =
        assetRes.status !== 404
          ? assetRes
          : await env.ASSETS.fetch(new Request(new URL("/index.html", url.origin)));
      if (path === "/" || /\.(html|js|css)$/.test(path) || outRes.headers.get("content-type")?.includes("text/html")) {
        const hdrs = new Headers(outRes.headers);
        hdrs.set("Cache-Control", "no-store, must-revalidate");
        return new Response(outRes.body, { status: outRes.status, statusText: outRes.statusText, headers: hdrs });
      }
      return outRes;
    } catch (err) {
      const c = classifyProviderError(err, requestId);
      return errorResponse(c.code, c.error, 500, c.action, c.retryable, requestId);
    }
  },
};
