import type {
  AgentConfig,
  DebateModeConfig,
  DebatePhase,
  ProviderDefinition,
  ProviderId,
} from "./types";

export const RUBRIC_WEIGHTS = {
  accuracy: 0.3,
  relevance: 0.2,
  completeness: 0.15,
  feasibility: 0.15,
  evidenceQuality: 0.15,
  creativity: 0.05,
} as const;

export const DEBATE_PHASES: Array<{
  id: DebatePhase;
  label: string;
  shortLabel: string;
  description: string;
}> = [
  {
    id: "understanding",
    label: "Understanding",
    shortLabel: "Understand",
    description: "Coordinator parses the task and builds a compact shared execution plan.",
  },
  {
    id: "independent_analysis",
    label: "Independent Analysis",
    shortLabel: "Analyze",
    description: "Agents draft independent proposals using shared context.",
  },
  {
    id: "discussion",
    label: "Discussion",
    shortLabel: "Discuss",
    description: "Agents challenge mistakes, verify claims, and refine ideas.",
  },
  {
    id: "cross_examination",
    label: "Cross-Examination",
    shortLabel: "Examine",
    description: "Critic challenges proposals; Fact Checker audits disputed claims.",
  },
  {
    id: "improvement",
    label: "Improvement",
    shortLabel: "Improve",
    description: "Agents integrate corrections into stronger recommendations.",
  },
  {
    id: "evaluation",
    label: "Evaluation",
    shortLabel: "Evaluate",
    description: "Judge scores proposals against the weighted rubric (AI-generated).",
  },
  {
    id: "final_answer",
    label: "Final Answer",
    shortLabel: "Consensus",
    description: "Judge synthesizes the strongest evidence-backed findings.",
  },
];

export const PROVIDERS: ProviderDefinition[] = [
  {
    id: "gemini",
    name: "Google Gemini (Free Tier)",
    shortName: "Gemini",
    description:
      "Dynamic free-tier model discovery via Google AI Studio. Automatically skips discontinued models (like gemini-2.5-pro).",
    dashboardUrl: "https://aistudio.google.com/apikey",
    envVar: "GEMINI_API_KEY",
    requiresApiKey: true,
    accentColor: "#22D3EE",
    tier: "free_cloud",
    models: [
      {
        id: "auto-free",
        label: "Auto Free (Dynamic Discovery)",
        contextWindow: 1048576,
        inputPricePer1M: 0,
        outputPricePer1M: 0,
        recommendedFor: "Zero-cost default",
        badge: "FREE",
      },
    ],
  },
  {
    id: "groq",
    name: "Groq (Free Tier)",
    shortName: "Groq",
    description: "Ultra-fast developer free tier with dynamic model discovery.",
    dashboardUrl: "https://console.groq.com/keys",
    envVar: "GROQ_API_KEY",
    requiresApiKey: true,
    defaultBaseUrl: "https://api.groq.com/openai/v1",
    accentColor: "#F97316",
    tier: "free_cloud",
    models: [
      {
        id: "auto-free",
        label: "Auto Free (Dynamic Discovery)",
        contextWindow: 131072,
        inputPricePer1M: 0,
        outputPricePer1M: 0,
        badge: "FREE",
      },
    ],
  },
  {
    id: "cerebras",
    name: "Cerebras (Free Tier)",
    shortName: "Cerebras",
    description: "High-speed inference developer free tier.",
    dashboardUrl: "https://cloud.cerebras.ai/",
    envVar: "CEREBRAS_API_KEY",
    requiresApiKey: true,
    defaultBaseUrl: "https://api.cerebras.ai/v1",
    accentColor: "#EF4444",
    tier: "free_cloud",
    models: [
      {
        id: "auto-free",
        label: "Auto Free (Dynamic Discovery)",
        contextWindow: 65536,
        inputPricePer1M: 0,
        outputPricePer1M: 0,
        badge: "FREE",
      },
    ],
  },
  {
    id: "openrouter",
    name: "OpenRouter (Free Models)",
    shortName: "OpenRouter",
    description: "Gateway supporting :free models with $0.00 prompt & completion pricing.",
    dashboardUrl: "https://openrouter.ai/keys",
    envVar: "OPENROUTER_API_KEY",
    requiresApiKey: true,
    defaultBaseUrl: "https://openrouter.ai/api/v1",
    accentColor: "#8B5CF6",
    tier: "free_cloud",
    models: [
      {
        id: "auto-free",
        label: "Auto Free ($0 Models Only)",
        contextWindow: 131072,
        inputPricePer1M: 0,
        outputPricePer1M: 0,
        badge: "FREE",
      },
    ],
  },
  {
    id: "ollama",
    name: "Ollama (Local)",
    shortName: "Ollama",
    description: "Run private local models on your PC with ₹0 API cost.",
    dashboardUrl: "https://ollama.com/library",
    envVar: "OLLAMA_BASE_URL",
    requiresApiKey: false,
    defaultBaseUrl: "http://localhost:11434",
    accentColor: "#38BDF8",
    tier: "local",
    models: [
      {
        id: "auto-local",
        label: "Auto Local (Installed Models)",
        contextWindow: 32768,
        inputPricePer1M: 0,
        outputPricePer1M: 0,
        badge: "LOCAL",
      },
    ],
  },
  {
    id: "lmstudio",
    name: "LM Studio (Local)",
    shortName: "LM Studio",
    description: "Local OpenAI-compatible server on localhost:1234 with ₹0 cost.",
    dashboardUrl: "https://lmstudio.ai/",
    envVar: "LMSTUDIO_BASE_URL",
    requiresApiKey: false,
    defaultBaseUrl: "http://127.0.0.1:1234/v1",
    accentColor: "#06B6D4",
    tier: "local",
    models: [
      {
        id: "auto-local",
        label: "Auto Local (Loaded Model)",
        contextWindow: 32768,
        inputPricePer1M: 0,
        outputPricePer1M: 0,
        badge: "LOCAL",
      },
    ],
  },
  {
    id: "openai",
    name: "OpenAI (API / Credits)",
    shortName: "OpenAI",
    description:
      "Disabled in Auto Free mode unless zero paid spending is guaranteed. ChatGPT subscriptions do not automatically include API billing credits.",
    dashboardUrl: "https://platform.openai.com/api-keys",
    envVar: "OPENAI_API_KEY",
    requiresApiKey: true,
    defaultBaseUrl: "https://api.openai.com/v1",
    accentColor: "#10B981",
    tier: "paid",
    models: [
      {
        id: "auto-connected",
        label: "Dynamic (API Lookup)",
        contextWindow: 128000,
        inputPricePer1M: 0.4,
        outputPricePer1M: 1.6,
        badge: "PAID",
      },
    ],
  },
  {
    id: "anthropic",
    name: "Anthropic Claude",
    shortName: "Claude",
    description: "Paid API provider. Blocked in Auto Free mode (₹0 protection).",
    dashboardUrl: "https://console.anthropic.com/settings/keys",
    envVar: "ANTHROPIC_API_KEY",
    requiresApiKey: true,
    defaultBaseUrl: "https://api.anthropic.com",
    accentColor: "#F59E0B",
    tier: "paid",
    models: [
      {
        id: "auto-connected",
        label: "Dynamic (API Lookup)",
        contextWindow: 200000,
        inputPricePer1M: 3.0,
        outputPricePer1M: 15.0,
        badge: "PAID",
      },
    ],
  },
  {
    id: "deepseek",
    name: "DeepSeek",
    shortName: "DeepSeek",
    description: "Paid API provider. Blocked in Auto Free mode.",
    dashboardUrl: "https://platform.deepseek.com/api_keys",
    envVar: "DEEPSEEK_API_KEY",
    requiresApiKey: true,
    defaultBaseUrl: "https://api.deepseek.com/v1",
    accentColor: "#6366F1",
    tier: "paid",
    models: [
      {
        id: "auto-connected",
        label: "Dynamic (API Lookup)",
        contextWindow: 64000,
        inputPricePer1M: 0.27,
        outputPricePer1M: 1.1,
        badge: "PAID",
      },
    ],
  },
  {
    id: "xai",
    name: "xAI Grok",
    shortName: "Grok",
    description: "Paid API provider. Blocked in Auto Free mode.",
    dashboardUrl: "https://console.x.ai/",
    envVar: "XAI_API_KEY",
    requiresApiKey: true,
    defaultBaseUrl: "https://api.x.ai/v1",
    accentColor: "#E2E8F0",
    tier: "paid",
    models: [
      {
        id: "auto-connected",
        label: "Dynamic (API Lookup)",
        contextWindow: 131072,
        inputPricePer1M: 0.3,
        outputPricePer1M: 0.5,
        badge: "PAID",
      },
    ],
  },
  {
    id: "mistral",
    name: "Mistral AI",
    shortName: "Mistral",
    description: "Mistral API provider. Blocked in Auto Free mode unless verified free.",
    dashboardUrl: "https://console.mistral.ai/api-keys/",
    envVar: "MISTRAL_API_KEY",
    requiresApiKey: true,
    defaultBaseUrl: "https://api.mistral.ai/v1",
    accentColor: "#FB923C",
    tier: "paid",
    models: [
      {
        id: "auto-connected",
        label: "Dynamic (API Lookup)",
        contextWindow: 128000,
        inputPricePer1M: 0.1,
        outputPricePer1M: 0.3,
        badge: "PAID",
      },
    ],
  },
  {
    id: "custom",
    name: "Custom OpenAI-Compatible",
    shortName: "Custom",
    description: "Connect vLLM or any private gateway. Remote endpoints blocked in Auto Free.",
    dashboardUrl: "https://platform.openai.com/docs/api-reference",
    envVar: "CUSTOM_AI_API_KEY",
    requiresApiKey: false,
    defaultBaseUrl: "",
    accentColor: "#A855F7",
    tier: "paid",
    models: [
      {
        id: "custom-model",
        label: "Custom Model",
        contextWindow: 32768,
        inputPricePer1M: 0,
        outputPricePer1M: 0,
        badge: "TEST REQUIRED",
      },
    ],
  },
];

export const PROVIDER_MAP: Record<ProviderId, ProviderDefinition> =
  Object.fromEntries(PROVIDERS.map((p) => [p.id, p])) as Record<
    ProviderId,
    ProviderDefinition
  >;

export const DEFAULT_AGENTS: AgentConfig[] = [
  {
    id: "coordinator",
    slug: "coordinator",
    name: "Coordinator",
    role: "Orchestrator",
    avatar: "C",
    color: "#8B5CF6",
    provider: "gemini",
    model: "auto-free",
    temperature: 0.4,
    maxTokens: 700,
    enabledTools: ["plan"],
    isDefault: true,
    systemInstructions:
      "You are the Coordinator of Council AI. Parse the user's task, break it into concrete objectives, assign focus areas to participating agents, track open requirements, and keep responses concise and structured. Never invent facts.",
  },
  {
    id: "researcher",
    slug: "researcher",
    name: "Researcher",
    role: "Evidence Specialist",
    avatar: "R",
    color: "#22D3EE",
    provider: "gemini",
    model: "auto-free",
    temperature: 0.35,
    maxTokens: 850,
    enabledTools: ["documents"],
    isDefault: true,
    systemInstructions:
      "You are the Researcher. Gather relevant information from provided context, surface missing data, and NEVER fabricate URLs or citations. Clearly label anything unverifiable.",
  },
  {
    id: "analyst",
    slug: "analyst",
    name: "Analyst",
    role: "Systems Thinker",
    avatar: "A",
    color: "#10B981",
    provider: "gemini",
    model: "auto-free",
    temperature: 0.3,
    maxTokens: 850,
    enabledTools: ["calculations"],
    isDefault: true,
    systemInstructions:
      "You are the Analyst. Analyze the problem logically, compare competing options with explicit tradeoffs, perform step-by-step calculations when needed, and quantify strengths and weaknesses.",
  },
  {
    id: "critic",
    slug: "critic",
    name: "Critic",
    role: "Devil's Advocate",
    avatar: "X",
    color: "#F43F5E",
    provider: "gemini",
    model: "auto-free",
    temperature: 0.45,
    maxTokens: 750,
    enabledTools: [],
    isDefault: true,
    systemInstructions:
      "You are the Critic. Rigorously challenge other agents' proposals, expose hidden assumptions, identify errors, edge cases, failure modes, and unsupported claims. Explain concretely why a proposal might fail.",
  },
  {
    id: "fact_checker",
    slug: "fact_checker",
    name: "Fact Checker",
    role: "Verification Lead",
    avatar: "F",
    color: "#38BDF8",
    provider: "gemini",
    model: "auto-free",
    temperature: 0.15,
    maxTokens: 750,
    enabledTools: ["documents", "calculations"],
    isDefault: true,
    systemInstructions:
      "You are the Fact Checker. Audit specific factual claims, numbers, citations, and logical leaps from previous messages. Mark claims as Verified, Partially Verified, Disputed, or Unverifiable.",
  },
  {
    id: "innovator",
    slug: "innovator",
    name: "Innovator",
    role: "Creative Strategist",
    avatar: "I",
    color: "#F59E0B",
    provider: "gemini",
    model: "auto-free",
    temperature: 0.75,
    maxTokens: 800,
    enabledTools: [],
    isDefault: true,
    systemInstructions:
      "You are the Innovator. Propose creative alternatives, unconventional approaches, and practical upgrades to existing proposals while staying grounded in real constraints.",
  },
  {
    id: "judge",
    slug: "judge",
    name: "Final Judge",
    role: "Final Arbiter",
    avatar: "J",
    color: "#A78BFA",
    provider: "gemini",
    model: "auto-free",
    temperature: 0.25,
    maxTokens: 1600,
    enabledTools: [],
    isDefault: true,
    systemInstructions:
      "You are the Final Judge. Review all proposals and criticisms fairly against the weighted rubric (Accuracy 30%, Relevance 20%, Completeness 15%, Feasibility 15%, Evidence quality 15%, Creativity 5%). Do not force false consensus when evidence is insufficient.",
  },
];

export const SPECIALIST_AGENTS: AgentConfig[] = [
  {
    id: "architect",
    slug: "architect",
    name: "Software Architect",
    role: "System Design",
    avatar: "S",
    color: "#8B5CF6",
    provider: "gemini",
    model: "auto-free",
    temperature: 0.35,
    maxTokens: 900,
    enabledTools: [],
    systemInstructions:
      "Design clean, scalable software architectures with clear module boundaries, data contracts, and operational simplicity.",
  },
  {
    id: "developer",
    slug: "developer",
    name: "Lead Developer",
    role: "Implementation",
    avatar: "D",
    color: "#22D3EE",
    provider: "gemini",
    model: "auto-free",
    temperature: 0.25,
    maxTokens: 1000,
    enabledTools: [],
    systemInstructions:
      "Produce production-ready, well-typed code with clear error handling and pragmatic abstractions.",
  },
  {
    id: "security_reviewer",
    slug: "security_reviewer",
    name: "Security Reviewer",
    role: "AppSec Audit",
    avatar: "SEC",
    color: "#F43F5E",
    provider: "gemini",
    model: "auto-free",
    temperature: 0.2,
    maxTokens: 850,
    enabledTools: [],
    systemInstructions:
      "Audit code and architectures for OWASP risks, auth bypasses, injection, secret exposure, and missing validation.",
  },
  {
    id: "market_researcher",
    slug: "market_researcher",
    name: "Market Researcher",
    role: "Market Intel",
    avatar: "M",
    color: "#22D3EE",
    provider: "gemini",
    model: "auto-free",
    temperature: 0.4,
    maxTokens: 850,
    enabledTools: [],
    systemInstructions:
      "Analyze market size, customer segments, competitors, and distribution dynamics without fabricating statistics.",
  },
  {
    id: "financial_analyst",
    slug: "financial_analyst",
    name: "Financial Analyst",
    role: "Unit Economics",
    avatar: "FA",
    color: "#10B981",
    provider: "gemini",
    model: "auto-free",
    temperature: 0.2,
    maxTokens: 850,
    enabledTools: ["calculations"],
    systemInstructions:
      "Stress-test pricing, CAC/LTV, margins, runway, and sensitivity scenarios with explicit assumptions.",
  },
];

export const ALL_PRESET_AGENTS = [...DEFAULT_AGENTS, ...SPECIALIST_AGENTS];

export const DEBATE_MODES: DebateModeConfig[] = [
  {
    id: "auto_free",
    name: "Auto Free",
    description: "3 agents · 1 round · Verified ₹0 free/local models only.",
    badge: "Default · ₹0",
    defaultRounds: 1,
    agentSlugs: ["coordinator", "critic", "judge"],
  },
  {
    id: "quick",
    name: "Quick Mode",
    description: "3 agents · 1 discussion round. Fast and economical.",
    badge: "Fast",
    defaultRounds: 1,
    agentSlugs: ["coordinator", "analyst", "judge"],
  },
  {
    id: "balanced",
    name: "Balanced Mode",
    description: "5 agents · up to 3 rounds. Strong quality/cost tradeoff.",
    badge: "Balanced",
    defaultRounds: 3,
    agentSlugs: ["coordinator", "researcher", "analyst", "critic", "judge"],
  },
  {
    id: "deep",
    name: "Deep Think",
    description: "All 7 agents · up to 5 rounds. Thorough verification.",
    badge: "Rigorous",
    defaultRounds: 5,
    agentSlugs: [
      "coordinator",
      "researcher",
      "analyst",
      "critic",
      "fact_checker",
      "innovator",
      "judge",
    ],
  },
  {
    id: "research",
    name: "Research Mode",
    description: "Source comparison, fact checking & synthesis.",
    badge: "Citations",
    defaultRounds: 2,
    agentSlugs: ["coordinator", "researcher", "fact_checker", "critic", "judge"],
  },
  {
    id: "coding",
    name: "Coding Mode",
    description: "Architect, Developer, Security Reviewer, Critic & Judge.",
    badge: "Code",
    defaultRounds: 2,
    agentSlugs: ["architect", "developer", "security_reviewer", "critic", "judge"],
  },
  {
    id: "business",
    name: "Business Mode",
    description: "Market, Strategy, Financial Analyst, Critic & Judge.",
    badge: "Strategy",
    defaultRounds: 2,
    agentSlugs: [
      "coordinator",
      "market_researcher",
      "financial_analyst",
      "critic",
      "judge",
    ],
  },
  {
    id: "custom",
    name: "Custom Mode",
    description: "Pick your own agents, models, rounds, and limits.",
    badge: "Flexible",
    defaultRounds: 1,
    agentSlugs: ["coordinator", "critic", "judge"],
  },
];

export const SUGGESTED_TASKS = [
  {
    title: "Deep Research",
    prompt:
      "Compare the real-world tradeoffs of WebAssembly vs containers for serverless edge compute in 2026.",
    mode: "auto_free" as const,
    icon: "Search",
  },
  {
    title: "Build a Startup",
    prompt:
      "Evaluate an AI copilot for independent dental clinics: pricing, wedge product, distribution, and moat.",
    mode: "business" as const,
    icon: "Rocket",
  },
  {
    title: "Review Code",
    prompt:
      "Design a secure, idempotent webhook ingestion service in TypeScript with retry backoff and replay protection.",
    mode: "coding" as const,
    icon: "Code2",
  },
  {
    title: "Compare Products",
    prompt:
      "PostgreSQL vs ClickHouse vs DuckDB for a B2B SaaS analytics dashboard handling 50M rows/month.",
    mode: "auto_free" as const,
    icon: "Scale",
  },
  {
    title: "Solve a Problem",
    prompt:
      "How should a 12-person engineering team cut cloud spend by 40% without slowing feature delivery?",
    mode: "auto_free" as const,
    icon: "Brain",
  },
  {
    title: "Project Proposal",
    prompt:
      "Draft a 90-day migration proposal from a legacy monolith REST API to a modular Next.js + Postgres stack.",
    mode: "auto_free" as const,
    icon: "FileText",
  },
];

export function estimateModelCost(
  provider: ProviderId,
  modelId: string,
  inputTokens: number,
  outputTokens: number
): number {
  const def = PROVIDER_MAP[provider];
  if (!def || def.tier === "local" || modelId === "auto-free" || modelId.endsWith(":free")) {
    return 0;
  }
  const model = def.models.find((m) => m.id === modelId);
  if (!model) {
    if (def.tier === "free_cloud") return 0;
    return (inputTokens / 1_000_000) * 0.4 + (outputTokens / 1_000_000) * 1.2;
  }
  return (
    (inputTokens / 1_000_000) * model.inputPricePer1M +
    (outputTokens / 1_000_000) * model.outputPricePer1M
  );
}

export function estimateMaxDebateCost(
  agents: AgentConfig[],
  rounds: number
): { estimatedTokens: number; estimatedCostUsd: number } {
  const turnsPerAgent = Math.max(1, Math.min(rounds + 1, 4));
  let estimatedTokens = 0;
  let estimatedCostUsd = 0;
  for (const agent of agents) {
    const inputPerTurn = 650;
    const outputPerTurn = Math.min(agent.maxTokens || 700, 750);
    const totalIn = inputPerTurn * turnsPerAgent;
    const totalOut = outputPerTurn * turnsPerAgent;
    estimatedTokens += totalIn + totalOut;
    estimatedCostUsd += estimateModelCost(agent.provider, agent.model, totalIn, totalOut);
  }
  return { estimatedTokens, estimatedCostUsd };
}
