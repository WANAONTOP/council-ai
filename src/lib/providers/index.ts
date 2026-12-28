import Anthropic from "@anthropic-ai/sdk";
import { GoogleGenAI } from "@google/genai";
import OpenAI from "openai";
import { estimateModelCost, PROVIDER_MAP } from "../constants";
import { redactErrorMessage, validateOutboundUrl } from "../security";
import { resolveProviderCredentials } from "../store";
import type { DiscoveredModel, ProviderId } from "../types";
import { estimateTokensFromText } from "../utils";
import {
  checkRoute,
  discoverProviderModels,
  markModelCooldown,
  pickFree,
} from "./free";

export interface GenerateCompletionOptions {
  provider: ProviderId;
  model: string;
  systemPrompt: string;
  userPrompt: string;
  temperature?: number;
  maxTokens?: number;
  signal?: AbortSignal;
  onDelta?: (chunk: string) => void;
}

export interface GenerateCompletionResult {
  text: string;
  inputTokens: number;
  outputTokens: number;
  estimatedCostUsd: number;
  latencyMs: number;
  provider: ProviderId;
  model: string;
}

const OPENAI_COMPATIBLE_PROVIDERS = new Set<ProviderId>([
  "openai",
  "groq",
  "cerebras",
  "deepseek",
  "xai",
  "mistral",
  "openrouter",
  "ollama",
  "lmstudio",
  "custom",
]);

function normalizeOpenAIBaseUrl(provider: ProviderId, baseUrl?: string): string | undefined {
  if (!baseUrl) {
    if (provider === "ollama") return "http://localhost:11434/v1";
    if (provider === "lmstudio") return "http://127.0.0.1:1234/v1";
    return PROVIDER_MAP[provider].defaultBaseUrl;
  }
  const trimmed = baseUrl.replace(/\/+$/, "");
  if ((provider === "ollama" || provider === "lmstudio") && !trimmed.endsWith("/v1")) {
    return `${trimmed}/v1`;
  }
  return trimmed;
}

async function resolveDynamicModel(
  provider: ProviderId,
  requestedModel: string,
  apiKey?: string,
  baseUrl?: string,
  signal?: AbortSignal
): Promise<string> {
  if (provider === "gemini") {
    return pickFree(apiKey || "", requestedModel, signal);
  }
  if (
    requestedModel === "auto-free" ||
    requestedModel === "auto-local" ||
    requestedModel === "auto-connected"
  ) {
    const models = await discoverProviderModels(provider, apiKey, baseUrl, signal);
    const first = models.find((m) => m.isFree || m.isLocal) ?? models[0];
    if (!first) {
      throw new Error(
        `No available models discovered for ${PROVIDER_MAP[provider].name}. Check your connection and test again.`
      );
    }
    return first.id;
  }
  return requestedModel;
}

async function withRetry<T>(
  fn: () => Promise<T>,
  provider: ProviderId,
  model: string,
  signal?: AbortSignal,
  maxAttempts = 2
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    if (signal?.aborted) {
      throw new Error("Request cancelled by user");
    }
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      if (/429|quota|rate.?limit/i.test(msg)) {
        markModelCooldown(provider, model, 60_000);
        throw new Error(
          `${PROVIDER_MAP[provider].name} free quota reached (429) for ${model}. Cooldown enabled.`
        );
      }
      const isRetryable = /timeout|ECONNRESET|502|503|504|overloaded/i.test(msg);
      if (!isRetryable || attempt === maxAttempts) {
        throw err;
      }
      const backoffMs = Math.min(3000, 450 * Math.pow(2, attempt - 1));
      await new Promise((resolve) => setTimeout(resolve, backoffMs));
    }
  }
  throw lastError;
}

export async function generateCompletion(
  options: GenerateCompletionOptions
): Promise<GenerateCompletionResult> {
  const startedAt = Date.now();
  const creds = resolveProviderCredentials(options.provider);
  const def = PROVIDER_MAP[options.provider];

  // Enforce strict Auto Free / ₹0 route protection BEFORE any outbound call
  checkRoute(options.provider, creds.baseUrl, options.model);

  if (def.requiresApiKey && !creds.apiKey) {
    throw new Error(`No API key configured for ${def.name}. Add one in API Connections.`);
  }

  if (creds.baseUrl) {
    const check = validateOutboundUrl(creds.baseUrl, {
      allowLocalhost:
        options.provider === "ollama" ||
        options.provider === "lmstudio" ||
        options.provider === "custom",
    });
    if (!check.ok) {
      throw new Error(`Blocked endpoint for ${def.name}: ${check.error}`);
    }
  }

  // Dynamically resolve live supported model (permanently prevents 404 on discontinued models)
  const resolvedModel = await resolveDynamicModel(
    options.provider,
    options.model,
    creds.apiKey,
    creds.baseUrl,
    options.signal
  );

  // Double-check resolved model against Auto Free rules
  checkRoute(options.provider, creds.baseUrl, resolvedModel);

  const temperature = options.temperature ?? 0.5;
  const maxTokens = options.maxTokens ?? 900;

  return withRetry(
    async () => {
      let text = "";
      let inputTokens = 0;
      let outputTokens = 0;

      if (options.provider === "anthropic") {
        const client = new Anthropic({ apiKey: creds.apiKey! });
        const resp = await client.messages.create(
          {
            model: resolvedModel,
            max_tokens: maxTokens,
            system: options.systemPrompt,
            messages: [{ role: "user", content: options.userPrompt }],
          },
          { signal: options.signal }
        );
        text = resp.content
          .map((block) => (block.type === "text" ? block.text : ""))
          .join("");
        if (options.onDelta && text) options.onDelta(text);
        inputTokens = resp.usage?.input_tokens ?? 0;
        outputTokens = resp.usage?.output_tokens ?? 0;
      } else if (options.provider === "gemini") {
        const ai = new GoogleGenAI({ apiKey: creds.apiKey! });
        try {
          if (options.onDelta) {
            const stream = await ai.models.generateContentStream({
              model: resolvedModel,
              contents: options.userPrompt,
              config: {
                systemInstruction: options.systemPrompt,
                temperature,
                maxOutputTokens: maxTokens,
                abortSignal: options.signal,
              },
            });
            for await (const chunk of stream) {
              const piece = chunk.text ?? "";
              if (piece) {
                text += piece;
                options.onDelta(piece);
              }
            }
          } else {
            const resp = await ai.models.generateContent({
              model: resolvedModel,
              contents: options.userPrompt,
              config: {
                systemInstruction: options.systemPrompt,
                temperature,
                maxOutputTokens: maxTokens,
                abortSignal: options.signal,
              },
            });
            text = resp.text ?? "";
            inputTokens = resp.usageMetadata?.promptTokenCount ?? 0;
            outputTokens = resp.usageMetadata?.candidatesTokenCount ?? 0;
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          if (/404|not found|no longer available/i.test(msg)) {
            markModelCooldown("gemini", resolvedModel, 300_000);
            throw new Error(
              `Gemini model "${resolvedModel}" is discontinued or unavailable (404). Council AI put it on cooldown — click Test Connection in API Connections to refresh live free-tier models.`
            );
          }
          throw err;
        }
      } else if (OPENAI_COMPATIBLE_PROVIDERS.has(options.provider)) {
        const baseURL = normalizeOpenAIBaseUrl(options.provider, creds.baseUrl);
        const client = new OpenAI({
          apiKey: creds.apiKey || "local",
          baseURL,
          defaultHeaders:
            options.provider === "openrouter"
              ? {
                  "HTTP-Referer": process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000",
                  "X-Title": "Council AI",
                }
              : undefined,
        });

        if (options.onDelta) {
          const stream = await client.chat.completions.create(
            {
              model: resolvedModel,
              messages: [
                { role: "system", content: options.systemPrompt },
                { role: "user", content: options.userPrompt },
              ],
              temperature,
              max_tokens: maxTokens,
              stream: true,
            },
            { signal: options.signal }
          );
          for await (const part of stream) {
            const piece = part.choices[0]?.delta?.content ?? "";
            if (piece) {
              text += piece;
              options.onDelta(piece);
            }
          }
        } else {
          const resp = await client.chat.completions.create(
            {
              model: resolvedModel,
              messages: [
                { role: "system", content: options.systemPrompt },
                { role: "user", content: options.userPrompt },
              ],
              temperature,
              max_tokens: maxTokens,
            },
            { signal: options.signal }
          );
          text = resp.choices[0]?.message?.content ?? "";
          inputTokens = resp.usage?.prompt_tokens ?? 0;
          outputTokens = resp.usage?.completion_tokens ?? 0;
        }
      } else {
        throw new Error(`Unsupported provider: ${options.provider}`);
      }

      if (inputTokens === 0) {
        inputTokens = estimateTokensFromText(options.systemPrompt + options.userPrompt);
      }
      if (outputTokens === 0) {
        outputTokens = estimateTokensFromText(text);
      }

      const latencyMs = Date.now() - startedAt;
      const estimatedCostUsd = estimateModelCost(
        options.provider,
        resolvedModel,
        inputTokens,
        outputTokens
      );

      return {
        text: text.trim(),
        inputTokens,
        outputTokens,
        estimatedCostUsd,
        latencyMs,
        provider: options.provider,
        model: resolvedModel,
      };
    },
    options.provider,
    resolvedModel,
    options.signal
  );
}

export async function testProviderConnection(
  provider: ProviderId,
  override?: { apiKey?: string; baseUrl?: string; model?: string }
): Promise<{
  ok: boolean;
  message: string;
  latencyMs: number;
  discoveredModels?: DiscoveredModel[];
}> {
  const startedAt = Date.now();
  const def = PROVIDER_MAP[provider];
  const creds = resolveProviderCredentials(provider);
  const apiKey = override?.apiKey || creds.apiKey;
  const baseUrl = override?.baseUrl || creds.baseUrl || def.defaultBaseUrl;

  if (def.requiresApiKey && !apiKey) {
    return {
      ok: false,
      message: `Missing API key for ${def.name}. Save your key first.`,
      latencyMs: Date.now() - startedAt,
    };
  }

  if (baseUrl) {
    const check = validateOutboundUrl(baseUrl, {
      allowLocalhost:
        provider === "ollama" || provider === "lmstudio" || provider === "custom",
    });
    if (!check.ok) {
      return {
        ok: false,
        message: check.error || "Invalid base URL.",
        latencyMs: Date.now() - startedAt,
      };
    }
  }

  try {
    // 1. Dynamically discover live models from official API
    const discoveredModels = await discoverProviderModels(provider, apiKey, baseUrl);

    if (provider === "ollama" || provider === "lmstudio") {
      if (discoveredModels.length === 0) {
        return {
          ok: false,
          message: `Connected to ${def.name}, but no local models are currently installed/loaded.`,
          latencyMs: Date.now() - startedAt,
          discoveredModels: [],
        };
      }
      return {
        ok: true,
        message: `Connected to ${def.name} (${discoveredModels.length} local model${discoveredModels.length === 1 ? "" : "s"} ready).`,
        latencyMs: Date.now() - startedAt,
        discoveredModels,
      };
    }

    if (provider === "gemini") {
      const chosen = await pickFree(apiKey!, override?.model || creds.selectedModel);
      const ai = new GoogleGenAI({ apiKey: apiKey! });
      await ai.models.generateContent({
        model: chosen,
        contents: "Reply with OK.",
        config: { maxOutputTokens: 16 },
      });
      return {
        ok: true,
        message: `Verified live Free Tier access using ${chosen} (${discoveredModels.length} models discovered).`,
        latencyMs: Date.now() - startedAt,
        discoveredModels,
      };
    }

    // For other OpenAI-compatible or Anthropic providers
    const modelToTest =
      override?.model && !override.model.startsWith("auto-")
        ? override.model
        : discoveredModels[0]?.id;

    if (!modelToTest) {
      return {
        ok: false,
        message: `No compatible models discovered for ${def.name}.`,
        latencyMs: Date.now() - startedAt,
        discoveredModels,
      };
    }

    if (provider === "anthropic") {
      const client = new Anthropic({ apiKey: apiKey! });
      await client.messages.create({
        model: modelToTest,
        max_tokens: 16,
        messages: [{ role: "user", content: "Reply with OK." }],
      });
    } else {
      const client = new OpenAI({
        apiKey: apiKey || "local",
        baseURL: normalizeOpenAIBaseUrl(provider, baseUrl),
      });
      await client.chat.completions.create({
        model: modelToTest,
        max_tokens: 16,
        messages: [{ role: "user", content: "Reply with OK." }],
      });
    }

    return {
      ok: true,
      message: `Connected successfully using ${modelToTest} (${discoveredModels.length} models discovered).`,
      latencyMs: Date.now() - startedAt,
      discoveredModels,
    };
  } catch (err) {
    return {
      ok: false,
      message: redactErrorMessage(err, provider),
      latencyMs: Date.now() - startedAt,
    };
  }
}
