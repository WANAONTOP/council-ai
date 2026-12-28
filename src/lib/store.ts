import fs from "fs";
import path from "path";
import { v4 as uuidv4 } from "uuid";
import { ALL_PRESET_AGENTS, PROVIDER_MAP, PROVIDERS } from "./constants";
import { decryptSecret, encryptSecret, getKeyLast4 } from "./crypto";
import { freeOnly } from "./providers/free";
import type {
  AgentConfig,
  ApiConnectionStatus,
  DebateSession,
  DiscoveredModel,
  ModelBadge,
  ProviderId,
  UploadedDocument,
  UsageLogEntry,
} from "./types";

interface StoredConnection {
  provider: ProviderId;
  encryptedApiKey?: string;
  keyLast4?: string;
  baseUrl?: string;
  selectedModel: string;
  isEnabled: boolean;
  freeConfirmed?: boolean;
  lastTestStatus: "untested" | "ok" | "error";
  lastTestMessage?: string;
  lastTestedAt?: string;
  discoveredModels?: DiscoveredModel[];
  updatedAt: string;
}

export interface ProjectRecord {
  id: string;
  name: string;
  description: string;
  color: string;
  createdAt: string;
}

export interface SharedReportRecord {
  token: string;
  debateId: string;
  isRevoked: boolean;
  createdAt: string;
}

interface PersistedState {
  debates: Record<string, DebateSession>;
  connections: Record<string, StoredConnection>;
  customAgents: AgentConfig[];
  projects: ProjectRecord[];
  documents: Record<string, UploadedDocument>;
  usageLogs: UsageLogEntry[];
  sharedReports: Record<string, SharedReportRecord>;
  preferences: {
    theme: "dark" | "light";
    monthlyBudgetUsd: number;
    defaultMaxBudgetUsd: number;
    defaultMode: string;
  };
}

const DATA_DIR = path.join(process.cwd(), ".council-data");
const STATE_FILE = path.join(DATA_DIR, "state.json");

const defaultState = (): PersistedState => ({
  debates: {},
  connections: {},
  customAgents: [],
  projects: [
    {
      id: "proj-default",
      name: "General Research",
      description: "Default workspace for cross-disciplinary debates.",
      color: "#8B5CF6",
      createdAt: new Date().toISOString(),
    },
    {
      id: "proj-engineering",
      name: "Architecture & Code",
      description: "System design, security reviews, and implementation specs.",
      color: "#22D3EE",
      createdAt: new Date().toISOString(),
    },
  ],
  documents: {},
  usageLogs: [],
  sharedReports: {},
  preferences: {
    theme: "dark",
    monthlyBudgetUsd: 0,
    defaultMaxBudgetUsd: 0,
    defaultMode: "auto_free",
  },
});

const globalForStore = globalThis as unknown as {
  __councilState?: PersistedState;
  __councilControllers?: Map<
    string,
    { paused: boolean; stopped: boolean; abortController: AbortController; forceFinal: boolean }
  >;
};

function loadState(): PersistedState {
  if (globalForStore.__councilState) {
    return globalForStore.__councilState;
  }
  try {
    if (fs.existsSync(STATE_FILE)) {
      const raw = fs.readFileSync(STATE_FILE, "utf8");
      const parsed = JSON.parse(raw) as Partial<PersistedState>;
      globalForStore.__councilState = { ...defaultState(), ...parsed };
      return globalForStore.__councilState;
    }
  } catch {
    // Fallback to clean in-memory state if disk read fails
  }
  globalForStore.__councilState = defaultState();
  return globalForStore.__councilState;
}

let persistTimer: NodeJS.Timeout | null = null;
function schedulePersist(): void {
  if (persistTimer) return;
  persistTimer = setTimeout(() => {
    persistTimer = null;
    try {
      const state = loadState();
      fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2), "utf8");
    } catch {
      // Read-only filesystems continue in-memory safely
    }
  }, 150);
}

export function getDebateController(debateId: string) {
  if (!globalForStore.__councilControllers) {
    globalForStore.__councilControllers = new Map();
  }
  let ctrl = globalForStore.__councilControllers.get(debateId);
  if (!ctrl) {
    ctrl = {
      paused: false,
      stopped: false,
      forceFinal: false,
      abortController: new AbortController(),
    };
    globalForStore.__councilControllers.set(debateId, ctrl);
  }
  return ctrl;
}

export function resetDebateController(debateId: string) {
  if (!globalForStore.__councilControllers) {
    globalForStore.__councilControllers = new Map();
  }
  const ctrl = {
    paused: false,
    stopped: false,
    forceFinal: false,
    abortController: new AbortController(),
  };
  globalForStore.__councilControllers.set(debateId, ctrl);
  return ctrl;
}

// Debates
export function listDebates(): DebateSession[] {
  const state = loadState();
  return Object.values(state.debates).sort(
    (a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime()
  );
}

export function getDebate(id: string): DebateSession | undefined {
  return loadState().debates[id];
}

export function saveDebate(debate: DebateSession): DebateSession {
  const state = loadState();
  state.debates[debate.id] = debate;
  schedulePersist();
  return debate;
}

export function deleteDebate(id: string): boolean {
  const state = loadState();
  if (!state.debates[id]) return false;
  delete state.debates[id];
  schedulePersist();
  return true;
}

// Agents
export function listAgents(): AgentConfig[] {
  const state = loadState();
  return [...ALL_PRESET_AGENTS, ...state.customAgents];
}

export function listCustomAgents(): AgentConfig[] {
  return loadState().customAgents;
}

export function upsertCustomAgent(agent: AgentConfig): AgentConfig {
  const state = loadState();
  const idx = state.customAgents.findIndex((a) => a.id === agent.id || a.slug === agent.slug);
  if (idx >= 0) {
    state.customAgents[idx] = agent;
  } else {
    state.customAgents.push({ ...agent, id: agent.id || `custom-${uuidv4().slice(0, 8)}` });
  }
  schedulePersist();
  return agent;
}

export function deleteCustomAgent(id: string): boolean {
  const state = loadState();
  const before = state.customAgents.length;
  state.customAgents = state.customAgents.filter((a) => a.id !== id && a.slug !== id);
  if (state.customAgents.length !== before) {
    schedulePersist();
    return true;
  }
  return false;
}

// Connections (Encrypted API Keys)
export function getEnvApiKey(provider: ProviderId): string | undefined {
  const def = PROVIDER_MAP[provider];
  if (!def) return undefined;
  const val = process.env[def.envVar];
  return val && val.trim().length > 0 ? val.trim() : undefined;
}

function sanitizeStoredModel(provider: ProviderId, model?: string): string {
  const def = PROVIDER_MAP[provider];
  const fallback = def.models[0]?.id ?? "auto-free";
  if (!model) return fallback;
  // Permanently migrate discontinued Gemini models to dynamic auto-free discovery
  if (provider === "gemini" && /^gemini-(2\.5-pro|2\.5-flash|2\.0-flash|1\.5|1\.0)$/i.test(model)) {
    return "auto-free";
  }
  return model;
}

export function resolveProviderCredentials(provider: ProviderId): {
  apiKey?: string;
  baseUrl?: string;
  selectedModel: string;
  source: "ui" | "env" | "none";
  isEnabled: boolean;
  freeConfirmed?: boolean;
} {
  const state = loadState();
  const stored = state.connections[provider];
  const def = PROVIDER_MAP[provider];

  if (stored) {
    let apiKey: string | undefined;
    if (stored.encryptedApiKey) {
      try {
        apiKey = decryptSecret(stored.encryptedApiKey);
      } catch {
        apiKey = undefined;
      }
    }
    if (!apiKey) {
      apiKey = getEnvApiKey(provider);
    }
    return {
      apiKey,
      baseUrl: stored.baseUrl || def.defaultBaseUrl,
      selectedModel: sanitizeStoredModel(provider, stored.selectedModel),
      source: stored.encryptedApiKey ? "ui" : apiKey ? "env" : "none",
      isEnabled: stored.isEnabled,
      freeConfirmed: stored.freeConfirmed,
    };
  }

  const envKey = getEnvApiKey(provider);
  const baseUrl =
    provider === "ollama"
      ? process.env.OLLAMA_BASE_URL || def.defaultBaseUrl
      : provider === "lmstudio"
      ? process.env.LMSTUDIO_BASE_URL || def.defaultBaseUrl
      : provider === "custom"
      ? process.env.CUSTOM_AI_BASE_URL || ""
      : def.defaultBaseUrl;

  return {
    apiKey: envKey,
    baseUrl,
    selectedModel: sanitizeStoredModel(
      provider,
      provider === "custom" && process.env.CUSTOM_AI_MODEL
        ? process.env.CUSTOM_AI_MODEL
        : def.models[0]?.id
    ),
    source: envKey ? "env" : "none",
    isEnabled: Boolean(envKey) || (provider === "custom" && Boolean(baseUrl)),
  };
}

function computeHealthBadge(
  def: (typeof PROVIDERS)[number],
  hasCreds: boolean,
  stored?: StoredConnection
): ModelBadge {
  if (stored?.lastTestStatus === "error") {
    if (/429|quota|cooldown/i.test(stored.lastTestMessage || "")) return "QUOTA REACHED";
    return "UNAVAILABLE";
  }
  if (def.tier === "local") {
    return stored?.lastTestStatus === "ok" ? "LOCAL" : "TEST REQUIRED";
  }
  if (def.tier === "paid") {
    return "PAID";
  }
  if (!hasCreds) return "UNAVAILABLE";
  if (stored?.lastTestStatus === "ok") return "FREE";
  return "TEST REQUIRED";
}

export function listApiConnectionStatuses(): ApiConnectionStatus[] {
  const state = loadState();
  return PROVIDERS.map((def) => {
    const stored = state.connections[def.id];
    const envKey = getEnvApiKey(def.id);
    const hasUiKey = Boolean(stored?.encryptedApiKey);
    const hasEnvKey = Boolean(envKey);
    const hasCreds =
      def.id === "ollama" || def.id === "lmstudio"
        ? true
        : def.id === "custom"
        ? Boolean(stored?.baseUrl || process.env.CUSTOM_AI_BASE_URL)
        : hasUiKey || hasEnvKey;

    // FIX: Never show "Connected" unless the API test actually succeeded!
    const connected = Boolean(hasCreds && stored?.lastTestStatus === "ok");

    return {
      provider: def.id,
      connected,
      source: hasUiKey ? "ui" : hasEnvKey ? "env" : "none",
      maskedKey: stored?.keyLast4
        ? `••••••••${stored.keyLast4}`
        : envKey
        ? `••••••••${getKeyLast4(envKey)}`
        : undefined,
      baseUrl:
        stored?.baseUrl ||
        (def.id === "ollama"
          ? process.env.OLLAMA_BASE_URL || def.defaultBaseUrl
          : def.id === "lmstudio"
          ? process.env.LMSTUDIO_BASE_URL || def.defaultBaseUrl
          : def.id === "custom"
          ? process.env.CUSTOM_AI_BASE_URL || ""
          : def.defaultBaseUrl),
      selectedModel: sanitizeStoredModel(def.id, stored?.selectedModel),
      isEnabled: stored?.isEnabled ?? (freeOnly ? def.tier !== "paid" && hasCreds : hasCreds),
      freeConfirmed: stored?.freeConfirmed,
      healthBadge: computeHealthBadge(def, hasCreds, stored),
      lastTestStatus: stored?.lastTestStatus ?? "untested",
      lastTestMessage: stored?.lastTestMessage,
      lastTestedAt: stored?.lastTestedAt,
      discoveredModels: stored?.discoveredModels,
    };
  });
}

export function saveApiConnection(input: {
  provider: ProviderId;
  apiKey?: string;
  baseUrl?: string;
  selectedModel: string;
  isEnabled?: boolean;
  freeConfirmed?: boolean;
}): ApiConnectionStatus {
  const state = loadState();
  const existing = state.connections[input.provider];
  const updated: StoredConnection = {
    provider: input.provider,
    encryptedApiKey: existing?.encryptedApiKey,
    keyLast4: existing?.keyLast4,
    baseUrl: input.baseUrl ?? existing?.baseUrl ?? PROVIDER_MAP[input.provider].defaultBaseUrl,
    selectedModel: sanitizeStoredModel(input.provider, input.selectedModel),
    isEnabled: input.isEnabled ?? existing?.isEnabled ?? true,
    freeConfirmed: input.freeConfirmed ?? existing?.freeConfirmed,
    lastTestStatus: existing?.lastTestStatus ?? "untested",
    lastTestMessage: existing?.lastTestMessage,
    lastTestedAt: existing?.lastTestedAt,
    discoveredModels: existing?.discoveredModels,
    updatedAt: new Date().toISOString(),
  };

  if (input.apiKey && input.apiKey.trim().length > 0) {
    updated.encryptedApiKey = encryptSecret(input.apiKey.trim());
    updated.keyLast4 = getKeyLast4(input.apiKey.trim());
    updated.lastTestStatus = "untested";
    updated.lastTestMessage = undefined;
    updated.discoveredModels = undefined;
  }

  state.connections[input.provider] = updated;
  schedulePersist();
  return listApiConnectionStatuses().find((c) => c.provider === input.provider)!;
}

export function recordConnectionTestResult(
  provider: ProviderId,
  ok: boolean,
  message: string,
  discoveredModels?: DiscoveredModel[]
): void {
  const state = loadState();
  const def = PROVIDER_MAP[provider];
  const existing = state.connections[provider];
  state.connections[provider] = {
    provider,
    encryptedApiKey: existing?.encryptedApiKey,
    keyLast4: existing?.keyLast4,
    baseUrl: existing?.baseUrl ?? def.defaultBaseUrl,
    selectedModel: sanitizeStoredModel(provider, existing?.selectedModel),
    isEnabled: existing?.isEnabled ?? ok,
    freeConfirmed: existing?.freeConfirmed,
    lastTestStatus: ok ? "ok" : "error",
    lastTestMessage: message,
    lastTestedAt: new Date().toISOString(),
    discoveredModels: discoveredModels ?? existing?.discoveredModels,
    updatedAt: new Date().toISOString(),
  };
  schedulePersist();
}

export function removeApiConnection(provider: ProviderId): void {
  const state = loadState();
  delete state.connections[provider];
  schedulePersist();
}

export function getAvailableLiveProviders(): ProviderId[] {
  return listApiConnectionStatuses()
    .filter((c) => {
      if (!c.connected || !c.isEnabled) return false;
      if (freeOnly) {
        const def = PROVIDER_MAP[c.provider];
        return def.tier === "local" || def.tier === "free_cloud";
      }
      return true;
    })
    .map((c) => c.provider);
}

// Documents
export function saveDocument(doc: UploadedDocument): UploadedDocument {
  const state = loadState();
  state.documents[doc.id] = doc;
  schedulePersist();
  return doc;
}

export function getDocumentsByIds(ids: string[]): UploadedDocument[] {
  const state = loadState();
  return ids.map((id) => state.documents[id]).filter(Boolean);
}

export function listDocuments(): UploadedDocument[] {
  return Object.values(loadState().documents);
}

// Projects
export function listProjects(): ProjectRecord[] {
  return loadState().projects;
}

export function createProject(name: string, description: string, color = "#8B5CF6"): ProjectRecord {
  const state = loadState();
  const proj: ProjectRecord = {
    id: `proj-${uuidv4().slice(0, 8)}`,
    name,
    description,
    color,
    createdAt: new Date().toISOString(),
  };
  state.projects.push(proj);
  schedulePersist();
  return proj;
}

// Usage Logs
export function appendUsageLog(entry: UsageLogEntry): void {
  const state = loadState();
  state.usageLogs.unshift(entry);
  if (state.usageLogs.length > 500) {
    state.usageLogs = state.usageLogs.slice(0, 500);
  }
  schedulePersist();
}

export function listUsageLogs(): UsageLogEntry[] {
  return loadState().usageLogs;
}

export function getMonthlySpendUsd(): number {
  const now = new Date();
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();
  return listUsageLogs()
    .filter((l) => {
      const d = new Date(l.createdAt);
      return d.getUTCFullYear() === year && d.getUTCMonth() === month;
    })
    .reduce((sum, l) => sum + l.estimatedCostUsd, 0);
}

// Preferences
export function getPreferences() {
  return loadState().preferences;
}

export function updatePreferences(partial: Partial<PersistedState["preferences"]>) {
  const state = loadState();
  state.preferences = { ...state.preferences, ...partial };
  schedulePersist();
  return state.preferences;
}

// Shared Reports (revocable links)
export function createSharedReport(debateId: string): SharedReportRecord {
  const state = loadState();
  const token = uuidv4().replace(/-/g, "");
  const record: SharedReportRecord = {
    token,
    debateId,
    isRevoked: false,
    createdAt: new Date().toISOString(),
  };
  state.sharedReports[token] = record;
  schedulePersist();
  return record;
}

export function getSharedReport(token: string): SharedReportRecord | undefined {
  return loadState().sharedReports[token];
}

export function revokeSharedReport(token: string): boolean {
  const state = loadState();
  if (!state.sharedReports[token]) return false;
  state.sharedReports[token].isRevoked = true;
  schedulePersist();
  return true;
}
