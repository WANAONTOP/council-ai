export type ProviderId =
  | "gemini"
  | "openrouter"
  | "groq"
  | "cerebras"
  | "ollama"
  | "lmstudio"
  | "openai"
  | "anthropic"
  | "deepseek"
  | "xai"
  | "mistral"
  | "custom";

export type ModelBadge =
  | "FREE"
  | "LOCAL"
  | "AVAILABLE"
  | "QUOTA REACHED"
  | "UNAVAILABLE"
  | "PAID"
  | "TEST REQUIRED";

export interface DiscoveredModel {
  id: string;
  label: string;
  provider: ProviderId;
  badge: ModelBadge;
  isFree: boolean;
  isLocal: boolean;
  contextWindow?: number;
  inputPricePer1M?: number;
  outputPricePer1M?: number;
}

export type DebatePhase =
  | "understanding"
  | "independent_analysis"
  | "discussion"
  | "cross_examination"
  | "improvement"
  | "evaluation"
  | "final_answer";

export type DebateModeId =
  | "auto_free"
  | "quick"
  | "balanced"
  | "deep"
  | "research"
  | "coding"
  | "business"
  | "custom";

export type DebateStatus =
  | "pending"
  | "running"
  | "paused"
  | "stopped"
  | "completed"
  | "failed";

export type AgentStatus =
  | "waiting"
  | "analysing"
  | "researching"
  | "responding"
  | "reviewing"
  | "challenging"
  | "completed"
  | "failed";

export type MessageStance =
  | "agree"
  | "disagree"
  | "info"
  | "improve"
  | "verify"
  | "neutral";

export interface ModelInfo {
  id: string;
  label: string;
  contextWindow: number;
  inputPricePer1M: number;
  outputPricePer1M: number;
  recommendedFor?: string;
  badge?: ModelBadge;
}

export interface ProviderDefinition {
  id: ProviderId;
  name: string;
  shortName: string;
  description: string;
  dashboardUrl: string;
  envVar: string;
  requiresApiKey: boolean;
  defaultBaseUrl?: string;
  accentColor: string;
  tier: "free_cloud" | "local" | "paid";
  models: ModelInfo[];
}

export interface AgentConfig {
  id: string;
  slug: string;
  name: string;
  role: string;
  avatar: string;
  color: string;
  provider: ProviderId;
  model: string;
  systemInstructions: string;
  temperature: number;
  maxTokens: number;
  enabledTools: string[];
  isDefault?: boolean;
}

export interface DebateAgentState {
  agent: AgentConfig;
  status: AgentStatus;
  tokensUsed: number;
  estimatedCostUsd: number;
  assignedTask?: string;
  error?: string;
}

export interface SourceCitation {
  id: string;
  title: string;
  url?: string;
  snippet?: string;
  sourceType: "web" | "document" | "calculation" | "model";
  verificationStatus:
    | "verified"
    | "partially_verified"
    | "unverified"
    | "disputed";
  pageNumber?: number;
}

export interface DebateMessage {
  id: string;
  debateId: string;
  roundNumber: number;
  phase: DebatePhase;
  agentKey: string;
  agentName: string;
  agentRole: string;
  agentAvatar: string;
  agentColor: string;
  provider: ProviderId;
  model: string;
  content: string;
  reasoningSummary?: string;
  replyToMessageId?: string;
  replyToAgentKey?: string;
  stance: MessageStance;
  inputTokens: number;
  outputTokens: number;
  estimatedCostUsd: number;
  sources: SourceCitation[];
  createdAt: string;
  isStreaming?: boolean;
}

export interface AgentEvaluation {
  targetAgentKey: string;
  agentName: string;
  agentRole: string;
  agentColor: string;
  accuracy: number;
  relevance: number;
  completeness: number;
  feasibility: number;
  evidenceQuality: number;
  creativity: number;
  weightedTotal: number;
  strengths: string[];
  weaknesses: string[];
  verdict: string;
}

export interface FinalAnswer {
  executiveSummary: string;
  bestSolution: string;
  detailedExplanation: string;
  implementationSteps: string[];
  supportingEvidence: string[];
  risksAndLimitations: string[];
  alternativeSolutions: string[];
  unresolvedDisagreements: string[];
  acceptedSuggestions: string[];
  rejectedSuggestions: Array<{ suggestion: string; reason: string }>;
  finalRecommendation: string;
  sources: SourceCitation[];
  version: number;
  generatedAt: string;
  reviewerProvider?: string;
  reviewerModel?: string;
}

export interface AnswerVersion {
  versionNumber: number;
  changeSummary: string;
  reviewerProvider?: string;
  reviewerModel?: string;
  createdAt: string;
  answer: FinalAnswer;
}

export interface NetworkEdgeEvent {
  id: string;
  source: string;
  target: string;
  stance: MessageStance;
  phase: DebatePhase;
  label: string;
  timestamp: string;
}

export interface UploadedDocument {
  id: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  chunkCount: number;
  charCount: number;
  createdAt: string;
  chunks: Array<{
    id: string;
    index: number;
    pageNumber?: number;
    content: string;
  }>;
}

export interface DebateSession {
  id: string;
  title: string;
  taskPrompt: string;
  mode: DebateModeId;
  status: DebateStatus;
  currentPhase: DebatePhase;
  maxRounds: number;
  currentRound: number;
  webSearchEnabled: boolean;
  maxBudgetUsd: number;
  maxDurationSeconds: number;
  isDemoMode: boolean;
  projectId?: string;
  totalTokens: number;
  estimatedCostUsd: number;
  extraInstructions?: string;
  agents: DebateAgentState[];
  messages: DebateMessage[];
  evaluations: AgentEvaluation[];
  networkEvents: NetworkEdgeEvent[];
  citations: SourceCitation[];
  finalAnswer?: FinalAnswer;
  answerVersions: AnswerVersion[];
  documents: UploadedDocument[];
  startedAt: string;
  completedAt?: string;
  durationMs?: number;
  activeFallbackProvider?: string;
}

export interface DebateModeConfig {
  id: DebateModeId;
  name: string;
  description: string;
  badge: string;
  defaultRounds: number;
  agentSlugs: string[];
  webSearchDefault?: boolean;
}

export interface ApiConnectionStatus {
  provider: ProviderId;
  connected: boolean;
  source: "ui" | "env" | "none";
  maskedKey?: string;
  baseUrl?: string;
  selectedModel: string;
  isEnabled: boolean;
  freeConfirmed?: boolean;
  healthBadge: ModelBadge;
  lastTestStatus: "untested" | "ok" | "error";
  lastTestMessage?: string;
  lastTestedAt?: string;
  discoveredModels?: DiscoveredModel[];
}

export interface UsageLogEntry {
  id: string;
  debateId?: string;
  debateTitle?: string;
  agentKey?: string;
  provider: ProviderId;
  model: string;
  inputTokens: number;
  outputTokens: number;
  estimatedCostUsd: number;
  latencyMs?: number;
  status: "success" | "error" | "cancelled";
  createdAt: string;
}

export interface StreamEvent {
  type:
    | "debate_status"
    | "phase_change"
    | "agent_status"
    | "message_start"
    | "message_delta"
    | "message_complete"
    | "network_event"
    | "citation_added"
    | "evaluation_complete"
    | "final_answer"
    | "budget_warning"
    | "error"
    | "done";
  debateId: string;
  timestamp: string;
  payload: Record<string, unknown>;
}
