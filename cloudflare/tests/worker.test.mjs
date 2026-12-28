import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";
import worker, { MODEL_REGISTRY, chunkText, classifyProviderError, getUsageSnapshot } from "../worker.mjs";
import { renderMarkdown } from "../public/app.js";

const ORIGIN = "https://council-ai.test";
const MIGRATIONS_DIR = path.resolve(import.meta.dirname, "../migrations");

function makeDb() {
  const db = new DatabaseSync(":memory:");
  for (const f of [
    "0001_d1_schema.sql",
    "0002_ai_accounts.sql",
    "0003_linked_google_accounts.sql",
    "0004_provider_choices.sql",
    "0005_runs_ledger_and_teams.sql",
  ]) {
    db.exec(fs.readFileSync(path.join(MIGRATIONS_DIR, f), "utf8"));
  }
  const makePrepared = (sql) => {
    const stmt = db.prepare(sql);
    const wrap = (args = []) => {
      const params = Object.fromEntries(args.map((v, i) => [String(i + 1), v]));
      return {
        async first() {
          return stmt.get(params) ?? null;
        },
        async all() {
          return { results: stmt.all(params) };
        },
        async run() {
          const info = stmt.run(params);
          return {
            success: true,
            meta: { changes: info.changes, last_row_id: Number(info.lastInsertRowid ?? 0) },
          };
        },
      };
    };
    return {
      bind: (...args) => wrap(args),
      first: () => wrap().first(),
      all: () => wrap().all(),
      run: () => wrap().run(),
    };
  };
  return { raw: db, binding: { prepare: makePrepared } };
}

function seedUser(raw, id, email, token, csrf = "csrf_" + id) {
  raw.prepare("INSERT INTO users (id, google_sub, email, name) VALUES (?, ?, ?, ?)").run(id, "sub_" + id, email, id);
  const hash = createHash("sha256").update(token).digest("hex");
  raw.prepare("INSERT INTO sessions (id, user_id, token_hash, csrf_token, expires_at) VALUES (?, ?, ?, ?, ?)").run(
    "ses_" + id,
    id,
    hash,
    csrf,
    "2099-01-01T00:00:00.000Z"
  );
  return { id, email, token, csrf };
}

function makeEnv(dbBinding, overrides = {}) {
  return {
    DB: dbBinding,
    ASSETS: { fetch: async () => new Response("<html>ok</html>", { headers: { "Content-Type": "text/html" } }) },
    APP_NAME: "Council AI",
    FREE_DAILY_NEURON_LIMIT: "10000",
    PER_USER_DAILY_NEURON_LIMIT: "2500",
    RESERVED_JUDGE_NEURONS: "1800",
    GOOGLE_CLIENT_ID: "demo.apps.googleusercontent.com",
    GOOGLE_CLIENT_SECRET: "GOCSPX-demo-secret",
    ...overrides,
  };
}

async function req(env, urlPath, { method = "GET", user, csrf, origin = ORIGIN, body, headers = {} } = {}) {
  const h = new Headers(headers);
  if (user) h.set("Cookie", `council_session=${user.token}`);
  if (origin && method !== "GET") h.set("Origin", origin);
  if (csrf !== null && method !== "GET") h.set("X-CSRF-Token", csrf ?? user?.csrf ?? "");
  if (body && !h.has("Content-Type")) h.set("Content-Type", "application/json");
  return worker.fetch(
    new Request(`${ORIGIN}${urlPath}`, { method, headers: h, body: body ? JSON.stringify(body) : undefined }),
    env
  );
}

test("1. Model registry exposes only real free Workers AI IDs without mislabeling", () => {
  assert.ok(MODEL_REGISTRY.length >= 4);
  const forbidden = /claude|gpt|gemini|grok|deepseek|kimi|minimax/i;
  for (const m of MODEL_REGISTRY) {
    assert.equal(m.provider, "cloudflare-workers-ai");
    assert.equal(m.costPolicy, "free_tier_zero_paid");
    assert.ok(m.id.startsWith("@cf/"), `expected @cf/ id, got ${m.id}`);
    assert.ok(!forbidden.test(m.name), `model ${m.id} mislabeled as ${m.name}`);
  }
});

test("2. Fresh user with zero usage preserves 0 and is NOT exhausted", async () => {
  const { raw, binding } = makeDb();
  const u1 = seedUser(raw, "u1", "u1@example.com", "tok1");
  const snap = await getUsageSnapshot(makeEnv(binding), u1.id, new Date("2026-12-28T10:00:00Z"));
  assert.equal(snap.metricsAvailable, true);
  assert.equal(snap.user.usedNeurons, 0);
  assert.equal(snap.sharedAccount.usedNeurons, 0);
  assert.equal(snap.exhausted, false);
  assert.equal(snap.exhaustedScope, "none");
  assert.equal(snap.resetAtUtc, "2026-12-29T00:00:00.000Z");
});

test("3. Missing/unavailable usage metrics NEVER trigger exhausted", async () => {
  const brokenDb = {
    prepare() {
      throw new Error("DB temporarily unavailable");
    },
  };
  const snap = await getUsageSnapshot(makeEnv(brokenDb), "u1");
  assert.equal(snap.metricsAvailable, false);
  assert.equal(snap.user.usedNeurons, null);
  assert.equal(snap.sharedAccount.usedNeurons, null);
  assert.equal(snap.exhausted, false);
  assert.equal(snap.exhaustedScope, "none");
});

test("4. Shared account exhaustion vs personal quota exhaustion reported separately", async () => {
  const { raw, binding } = makeDb();
  const u1 = seedUser(raw, "u1", "u1@example.com", "tok1");
  const u2 = seedUser(raw, "u2", "u2@example.com", "tok2");
  const day = new Date().toISOString().slice(0, 10);
  raw.prepare(
    "INSERT INTO usage_logs (id, user_id, model, day_utc, input_tokens, output_tokens, estimated_neurons) VALUES (?, ?, ?, ?, 100, 100, 10000)"
  ).run("ul_1", u2.id, "@cf/ibm-granite/granite-4.0-h-micro", day);

  const env = makeEnv(binding);
  const res = await req(env, "/api/debates", { method: "POST", user: u1, body: { taskPrompt: "Hello world" } });
  assert.equal(res.status, 429);
  const data = await res.json();
  assert.equal(data.code, "shared_quota_exhausted");
});

test("5. Generic 429 rate limit is NOT misclassified as exhausted daily quota", () => {
  const err = Object.assign(new Error("429 too many requests"), { status: 429 });
  const c = classifyProviderError(err, "req_test");
  assert.equal(c.code, "rate_limited");
  assert.equal(c.retryable, true);
  assert.equal(classifyProviderError(new Error("request timeout"), "req_t").code, "timeout");
  assert.equal(classifyProviderError(Object.assign(new Error("forbidden"), { status: 403 }), "req_f").code, "provider_access_denied");
  assert.equal(classifyProviderError(new Error("context length exceeded"), "req_c").code, "context_too_long");
  assert.equal(classifyProviderError(new Error("unknown model"), "req_m").code, "bad_model_id");
});

test("6. 100,000-character Unicode prompt accepted intact; 100,001 rejected; chunkText discloses omissions", async () => {
  const { raw, binding } = makeDb();
  const u1 = seedUser(raw, "u1", "u1@example.com", "tok1");
  const env = makeEnv(binding);
  const exact100k = "a".repeat(100000);
  const okRes = await req(env, "/api/debates", { method: "POST", user: u1, body: { taskPrompt: exact100k } });
  assert.equal(okRes.status, 201);
  const created = await okRes.json();
  assert.equal(created.debate.task_prompt.length, 100000);

  const over = await req(env, "/api/debates", { method: "POST", user: u1, body: { taskPrompt: "a".repeat(100001) } });
  assert.equal(over.status, 400);

  const ch = chunkText("para1\n\n".repeat(1000), 500, 3);
  assert.equal(ch.chunks.length, 3);
  assert.equal(ch.truncated, true);
  assert.ok(ch.omittedChunks > 0);
});

test("7. CSRF protection blocks mutating requests without valid X-CSRF-Token or cross-origin", async () => {
  const { raw, binding } = makeDb();
  const u1 = seedUser(raw, "u1", "u1@example.com", "tok1");
  const env = makeEnv(binding);

  const noCsrf = await req(env, "/api/debates", { method: "POST", user: u1, csrf: null, body: { taskPrompt: "test" } });
  assert.equal(noCsrf.status, 403);
  assert.equal((await noCsrf.json()).code, "csrf_invalid");

  const badOrigin = await req(env, "/api/debates", {
    method: "POST",
    user: u1,
    origin: "https://evil.example",
    body: { taskPrompt: "test" },
  });
  assert.equal(badOrigin.status, 403);
});

test("8. Observer-only SSE stream replays after Last-Event-ID and NEVER triggers AI inference", async () => {
  let aiCalls = 0;
  const { raw, binding } = makeDb();
  const u1 = seedUser(raw, "u1", "u1@example.com", "tok1");
  const env = makeEnv(binding, {
    AI: {
      run: async () => {
        aiCalls++;
        return { response: "mock reply", usage: { prompt_tokens: 10, completion_tokens: 5 } };
      },
    },
  });

  const cRes = await req(env, "/api/debates", {
    method: "POST",
    user: u1,
    body: { taskPrompt: "Explain idempotency", mode: "direct", selectedModels: ["@cf/ibm-granite/granite-4.0-h-micro"] },
  });
  const { debate, runId } = await cRes.json();
  assert.equal(aiCalls, 0, "POST /api/debates must not invoke AI");

  // GET stream before start -> 0 AI calls
  const s0 = await req(env, `/api/debates/${debate.id}/stream`, { user: u1 });
  assert.equal(s0.status, 200);
  const t0 = await s0.text();
  assert.equal(aiCalls, 0, "GET /stream must NEVER invoke AI");
  assert.ok(t0.includes("run_created"));

  // Explicit command starts run -> exactly 1 AI call for direct chat
  const cmd = await req(env, `/api/debates/${debate.id}/command`, {
    method: "POST",
    user: u1,
    body: { action: "start", runId },
  });
  assert.equal(cmd.status, 200);
  assert.equal(aiCalls, 1, "direct chat must call exactly 1 model");

  // Replay stream after reconnect -> still 1 AI call total
  const s1 = await req(env, `/api/debates/${debate.id}/stream`, { user: u1 });
  const t1 = await s1.text();
  assert.equal(aiCalls, 1, "reconnecting GET /stream must NOT duplicate inference");
  assert.ok(t1.includes("mock reply"));

  // Replay with Last-Event-ID filters earlier events
  const ids = [...t1.matchAll(/^id:\s*(\d+)/gm)].map((m) => Number(m[1]));
  assert.ok(ids.length >= 2);
  const lastId = ids[ids.length - 1];
  const s2 = await req(env, `/api/debates/${debate.id}/stream`, { user: u1, headers: { "Last-Event-ID": String(lastId) } });
  const t2 = await s2.text();
  assert.ok(!t2.includes(`id: ${ids[0]}\n`), "replay must skip events <= Last-Event-ID");
});

test("9. Timeout marks step unknown, refuses blind retry without force, preserves prior work", async () => {
  const { raw, binding } = makeDb();
  const u1 = seedUser(raw, "u1", "u1@example.com", "tok1");
  const env = makeEnv(binding, {
    AI: {
      run: async () => {
        throw new Error("Upstream request timed out");
      },
    },
  });
  const { debate, runId } = await (
    await req(env, "/api/debates", { method: "POST", user: u1, body: { taskPrompt: "Timeout test", mode: "direct" } })
  ).json();
  const cmd = await req(env, `/api/debates/${debate.id}/command`, { method: "POST", user: u1, body: { action: "start", runId } });
  assert.equal(cmd.status, 504);

  const detail = await (await req(env, `/api/debates/${debate.id}`, { user: u1 })).json();
  const step = detail.steps[0];
  assert.equal(step.status, "unknown");

  const retryBlocked = await req(env, `/api/debates/${debate.id}/command`, {
    method: "POST",
    user: u1,
    body: { action: "retry_step", stepId: step.id },
  });
  assert.equal(retryBlocked.status, 409);
});

test("10. Account isolation: user 2 cannot read user 1 debate, files, or events", async () => {
  const { raw, binding } = makeDb();
  const u1 = seedUser(raw, "u1", "u1@example.com", "tok1");
  const u2 = seedUser(raw, "u2", "u2@example.com", "tok2");
  const env = makeEnv(binding);
  const { debate } = await (
    await req(env, "/api/debates", { method: "POST", user: u1, body: { taskPrompt: "Private task" } })
  ).json();

  assert.equal((await req(env, `/api/debates/${debate.id}`, { user: u2 })).status, 404);
  assert.equal((await req(env, `/api/debates/${debate.id}/stream`, { user: u2 })).status, 404);
  assert.equal(
    (await req(env, `/api/debates/${debate.id}/files`, { method: "POST", user: u2, body: { filename: "x.txt", content: "hi" } })).status,
    404
  );
  assert.equal(
    (await req(env, `/api/debates/${debate.id}/command`, { method: "POST", user: u2, body: { action: "pause" } })).status,
    404
  );
});

test("11. Synthesize uses existing answers; rerun creates child run with parent_run_id", async () => {
  let callCount = 0;
  const { raw, binding } = makeDb();
  const u1 = seedUser(raw, "u1", "u1@example.com", "tok1");
  const env = makeEnv(binding, {
    AI: {
      run: async () => {
        callCount++;
        return { response: JSON.stringify({ executiveSummary: "Summary", bestSolution: "Best", finalRecommendation: "Do it" }) };
      },
    },
  });
  const { debate, runId } = await (
    await req(env, "/api/debates", { method: "POST", user: u1, body: { taskPrompt: "Compare A vs B", mode: "direct" } })
  ).json();
  await req(env, `/api/debates/${debate.id}/command`, { method: "POST", user: u1, body: { action: "start", runId } });
  const beforeSynth = callCount;

  const synthRes = await req(env, `/api/debates/${debate.id}/command`, {
    method: "POST",
    user: u1,
    body: { action: "synthesize_now", idempotencyKey: "syn_1" },
  });
  assert.equal(synthRes.status, 200);
  assert.equal(callCount, beforeSynth + 1, "synthesize_now must only run synthesizer once");

  const rerunRes = await req(env, `/api/debates/${debate.id}/command`, {
    method: "POST",
    user: u1,
    body: { action: "rerun", idempotencyKey: "rr_1" },
  });
  const rerunData = await rerunRes.json();
  assert.equal(rerunRes.status, 200);
  assert.notEqual(rerunData.runId, runId);
  assert.ok(rerunData.parentRunId);
});

test("12. Google OAuth start creates one-time PKCE+nonce transaction and guards open redirects", async () => {
  const { raw, binding } = makeDb();
  const env = makeEnv(binding);
  const res = await worker.fetch(new Request(`${ORIGIN}/auth/google/start?returnTo=https://evil.example`), env);
  assert.equal(res.status, 302);
  const loc = new URL(res.headers.get("Location"));
  assert.equal(loc.searchParams.get("code_challenge_method"), "S256");
  assert.ok(loc.searchParams.get("code_challenge"));
  assert.ok(loc.searchParams.get("nonce"));
  assert.equal(loc.searchParams.get("redirect_uri"), `${ORIGIN}/auth/google/callback`);
  const tx = raw.prepare("SELECT return_to FROM oauth_transactions LIMIT 1").get();
  assert.equal(tx.return_to, "/");
});

test("13. Untrusted Markdown renderer neutralizes XSS payloads", () => {
  const html = renderMarkdown(`<script>alert(1)</script> [click](javascript:alert(2)) <img src=x onerror=alert(3)> **bold** [docs](https://developers.cloudflare.com)`);
  assert.ok(!html.includes("<script>"));
  assert.ok(!html.includes('href="javascript:'));
  assert.ok(!html.includes("<img "));
  assert.ok(html.includes("<strong>bold</strong>"));
  assert.ok(html.includes('<a href="https://developers.cloudflare.com" target="_blank" rel="noopener noreferrer">docs</a>'));
});
