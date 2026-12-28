import test from "node:test";
import assert from "node:assert/strict";
import {
  checkRoute,
  discoverOpenRouterFreeModels,
  isModelOnCooldown,
  markModelCooldown,
  pickFree,
} from "../src/lib/providers/free.ts";

test("Auto Free blocks paid providers and remote local endpoints", () => {
  for (const p of ["openai", "anthropic", "deepseek", "xai", "mistral", "custom"]) {
    assert.throws(() => checkRoute(p), `Expected ${p} to be blocked in Auto Free`);
  }
  assert.throws(() => checkRoute("openrouter", undefined, "openai/gpt-4.1"));
  assert.doesNotThrow(() => checkRoute("openrouter", undefined, "meta-llama/llama-3.3-70b-instruct:free"));
  assert.throws(() => checkRoute("ollama", "https://example.org", "llama3.2"));
  assert.throws(() => checkRoute("ollama", "http://localhost:11434", "model:cloud"));
  assert.doesNotThrow(() => checkRoute("ollama", "http://localhost:11434", "llama3.2"));
  assert.doesNotThrow(() => checkRoute("lmstudio", "http://127.0.0.1:1234/v1", "local-model"));
  assert.doesNotThrow(() => checkRoute("gemini"));
  assert.doesNotThrow(() => checkRoute("groq"));
  assert.doesNotThrow(() => checkRoute("cerebras"));
});

test("Dynamic Gemini discovery ignores discontinued gemini-2.5-pro and handles quota", async () => {
  const original = global.fetch;
  try {
    global.fetch = async () =>
      Response.json({
        models: [
          { name: "models/gemini-2.5-pro", supportedGenerationMethods: ["generateContent"] },
          { name: "models/gemini-3.8-flash", supportedGenerationMethods: ["generateContent"] },
        ],
      });
    assert.equal(await pickFree("fake", "gemini-2.5-pro"), "gemini-3.8-flash");

    global.fetch = async () => Response.json({ models: [] });
    await assert.rejects(pickFree("fake", "auto-free"), /No approved Gemini free-tier/);

    global.fetch = async () => new Response(null, { status: 429 });
    await assert.rejects(pickFree("fake", "auto-free"), /quota/i);
  } finally {
    global.fetch = original;
  }
});

test("Rate-limit cooldown marks and checks models correctly", () => {
  markModelCooldown("gemini", "gemini-3.5-flash-lite", 5000);
  assert.equal(isModelOnCooldown("gemini", "gemini-3.5-flash-lite"), true);
  assert.equal(isModelOnCooldown("gemini", "gemini-3.8-flash"), false);
});

test("OpenRouter discovery strictly filters to zero-priced free models", async () => {
  const original = global.fetch;
  try {
    global.fetch = async () =>
      Response.json({
        data: [
          { id: "paid/model", pricing: { prompt: "0.001", completion: "0.002" } },
          { id: "vendor/model:free", pricing: { prompt: "0", completion: "0" } },
        ],
      });
    const models = await discoverOpenRouterFreeModels();
    assert.equal(models.length, 1);
    assert.equal(models[0].id, "vendor/model:free");
    assert.equal(models[0].badge, "FREE");
  } finally {
    global.fetch = original;
  }
});
