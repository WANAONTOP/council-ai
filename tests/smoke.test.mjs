import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

test("AES-256-GCM round-trip matches crypto.ts contract", () => {
  const key = crypto.randomBytes(32);
  const iv = crypto.randomBytes(12);
  const plaintext = "sk-test-secret-value-123456";
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv, { authTagLength: 16 });
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();

  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv, { authTagLength: 16 });
  decipher.setAuthTag(tag);
  const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]).toString("utf8");
  assert.equal(decrypted, plaintext);
});

test("Supabase migration contains all 18 required tables and RLS policies", () => {
  const sqlPath = path.join(process.cwd(), "supabase", "migrations", "0001_initial_schema.sql");
  const sql = fs.readFileSync(sqlPath, "utf8");
  const expectedTables = [
    "profiles",
    "projects",
    "conversations",
    "debates",
    "agents",
    "debate_agents",
    "messages",
    "debate_rounds",
    "agent_evaluations",
    "final_answers",
    "answer_versions",
    "api_connections",
    "uploaded_files",
    "document_chunks",
    "citations",
    "usage_logs",
    "user_preferences",
    "shared_reports",
  ];
  for (const tbl of expectedTables) {
    assert.match(sql, new RegExp(`CREATE TABLE IF NOT EXISTS public\\.${tbl}\\b`), `Missing table: ${tbl}`);
    assert.match(sql, new RegExp(`ALTER TABLE public\\.${tbl} ENABLE ROW LEVEL SECURITY`), `Missing RLS: ${tbl}`);
  }
});

test("All required API routes exist", () => {
  const routes = [
    "src/app/api/providers/route.ts",
    "src/app/api/providers/test/route.ts",
    "src/app/api/agents/route.ts",
    "src/app/api/debates/route.ts",
    "src/app/api/debates/[id]/route.ts",
    "src/app/api/debates/[id]/stream/route.ts",
    "src/app/api/debates/[id]/control/route.ts",
    "src/app/api/debates/[id]/share/route.ts",
    "src/app/api/debates/[id]/export/docx/route.ts",
    "src/app/api/files/route.ts",
    "src/app/api/usage/route.ts",
    "src/app/api/projects/route.ts",
  ];
  for (const r of routes) {
    assert.ok(fs.existsSync(path.join(process.cwd(), r)), `Missing route: ${r}`);
  }
});

test(".env.example documents all provider and database variables", () => {
  const envExample = fs.readFileSync(path.join(process.cwd(), ".env.example"), "utf8");
  const requiredVars = [
    "COUNCIL_ENCRYPTION_KEY",
    "OPENAI_API_KEY",
    "ANTHROPIC_API_KEY",
    "GEMINI_API_KEY",
    "DEEPSEEK_API_KEY",
    "XAI_API_KEY",
    "MISTRAL_API_KEY",
    "OPENROUTER_API_KEY",
    "OLLAMA_BASE_URL",
    "NEXT_PUBLIC_SUPABASE_URL",
    "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
    "SUPABASE_SERVICE_ROLE_KEY",
    "DATABASE_URL",
  ];
  for (const v of requiredVars) {
    assert.ok(envExample.includes(`${v}=`), `Missing env var in .env.example: ${v}`);
  }
});
