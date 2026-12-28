const VERIFIED_MODELS = {
fast: "@cf/ibm-granite/granite-4.0-h-micro",
flash: "@cf/zai-org/glm-4.7-flash",
strong: "@cf/google/gemma-4-26b-a4b-it",
judge: "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
};
const NEURONS_PER_100_TOKENS = {
[VERIFIED_MODELS.fast]: 6,
[VERIFIED_MODELS.flash]: 14,
[VERIFIED_MODELS.strong]: 22,
[VERIFIED_MODELS.judge]: 36,
};
const DEFAULT_AGENTS = [
{
slug: "coordinator",
name: "Coordinator",
role: "Orchestrator",
color: "#8B5CF6",
model: VERIFIED_MODELS.fast,
maxTokens: 280,
instructions: "You are the Coordinator. Break the user task into 2-4 concrete objectives, list constraints, and set clear focus areas. Be concise and structured. Do not invent facts.",
},
{
slug: "researcher",
name: "Researcher",
role: "Evidence Specialist",
color: "#22D3EE",
model: VERIFIED_MODELS.flash,
maxTokens: 360,
instructions: "You are the Researcher. Highlight key facts, relevant principles, and missing information. Never fabricate URLs or fake citations. Label uncertainties clearly.",
},
{
slug: "analyst",
name: "Analyst",
role: "Systems Thinker",
color: "#10B981",
model: VERIFIED_MODELS.strong,
maxTokens: 360,
instructions: "You are the Analyst. Compare options logically with concrete tradeoffs, feasibility notes, and clear reasoning.",
},
{
slug: "critic",
name: "Critic",
role: "Devil's Advocate",
color: "#F43F5E",
model: VERIFIED_MODELS.flash,
maxTokens: 320,
instructions: "You are the Critic. Challenge assumptions in earlier proposals, point out flaws, edge cases, risks, and unsupported claims. Be specific and constructive.",
},
{
slug: "innovator",
name: "Innovator",
role: "Creative Strategist",
color: "#F59E0B",
model: VERIFIED_MODELS.strong,
maxTokens: 320,
instructions: "You are the Innovator. Suggest creative, practical alternatives and upgrades that solve weaknesses raised during the debate.",
},
{
slug: "fact_checker",
name: "Fact Checker",
role: "Verification Lead",
color: "#38BDF8",
model: VERIFIED_MODELS.fast,
maxTokens: 300,
instructions: "You are the Fact Checker. Audit claims from previous agents. Mark each important point as Supported, Unverified, or Needs Caution. Flag any leaps of logic.",
},
{
slug: "judge",
name: "Final Judge",
role: "Final Arbiter",
color: "#A78BFA",
model: VERIFIED_MODELS.judge,
maxTokens: 700,
instructions: "You are the Final Judge. Synthesize the strongest, best-supported findings into ONE clear final answer. Do not force agreement where uncertainty remains. Output strictly valid JSON with keys: executiveSummary (string), bestSolution (string), implementationSteps (string[]), supportingEvidence (string[]), disagreements (string[]), weaknesses (string[]), corrections (string[]), limitations (string[]), finalRecommendation (string).",
},
];
const SESSION_COOKIE = "council_session";
const OAUTH_STATE_COOKIE = "council_oauth_state";
const LIMIT_EXHAUSTED_MSG = "Cloud AI usage limit reached. Switch to Local AI or wait until the free allowance resets.";
function securityHeaders(contentType = "application/json; charset=utf-8") {
return {
"Content-Type": contentType,
"X-Content-Type-Options": "nosniff",
"X-Frame-Options": "DENY",
"Referrer-Policy": "strict-origin-when-cross-origin",
"Permissions-Policy": "camera=(), microphone=(), geolocation=()",
"Content-Security-Policy": "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: https://*.googleusercontent.com; connect-src 'self' http://localhost:11434 http://127.0.0.1:11434 http://127.0.0.1:1234;",
};
}
function json(data, status = 200, extraHeaders) {
return new Response(JSON.stringify(data), {
status,
headers: { ...securityHeaders(), ...(extraHeaders || {}) },
});
}
function utcDay() {
return new Date().toISOString().slice(0, 10);
}
function randomToken(bytes = 32) {
const arr = new Uint8Array(bytes);
crypto.getRandomValues(arr);
return Array.from(arr, (b) => b.toString(16).padStart(2, "0")).join("");
}
async function sha256Hex(value) {
const data = new TextEncoder().encode(value);
const digest = await crypto.subtle.digest("SHA-256", data);
return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}
function parseCookies(req) {
const raw = req.headers.get("Cookie") || "";
const out = {};
for (const part of raw.split(";")) {
const idx = part.indexOf("=");
if (idx === -1)
continue;
const k = part.slice(0, idx).trim();
const v = part.slice(idx + 1).trim();
if (k)
out[k] = decodeURIComponent(v);
}
return out;
}
function cookieStr(name, value, maxAge, isHttps) {
return [
`${name}=${encodeURIComponent(value)}`,
`Path=/`,
`HttpOnly`,
`SameSite=Lax`,
`Max-Age=${maxAge}`,
isHttps ? "Secure" : "",
]
.filter(Boolean)
.join("; ");
}
function estimateTokens(text) {
return Math.max(1, Math.ceil((text || "").length / 4));
}
function estimateNeurons(model, totalTokens) {
const rate = NEURONS_PER_100_TOKENS[model] ?? 18;
return Math.max(1, Math.ceil((totalTokens / 100) * rate));
}
async function getSessionUser(req, env) {
const cookies = parseCookies(req);
const rawToken = cookies[SESSION_COOKIE];
if (!rawToken)
return null;
const tokenHash = await sha256Hex(rawToken);
const row = await env.DB.prepare(`SELECT s.id AS session_id, s.csrf_token, s.expires_at, u.id, u.email, u.name, u.avatar_url
FROM sessions s
JOIN users u ON u.id = s.user_id
WHERE s.token_hash = ?1`)
.bind(tokenHash)
.first();
if (!row)
return null;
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
async function checkRateLimitKV(env, key, maxPerMin = 30) {
const minuteBucket = Math.floor(Date.now() / 60_000);
const kvKey = `rl:${key}:${minuteBucket}`;
const current = Number((await env.CACHE.get(kvKey)) || "0");
if (current >= maxPerMin)
return false;
await env.CACHE.put(kvKey, String(current + 1), { expirationTtl: 120 });
return true;
}
async function getUsageSnapshot(env, userId) {
const day = utcDay();
const accountRow = await env.DB.prepare(`SELECT COALESCE(SUM(estimated_neurons), 0) AS neurons, COALESCE(SUM(input_tokens + output_tokens), 0) AS tokens
FROM usage_logs WHERE day_utc = ?1`)
.bind(day)
.first();
let userNeurons = 0;
let userTokens = 0;
if (userId) {
const userRow = await env.DB.prepare(`SELECT COALESCE(SUM(estimated_neurons), 0) AS neurons, COALESCE(SUM(input_tokens + output_tokens), 0) AS tokens
FROM usage_logs WHERE day_utc = ?1 AND user_id = ?2`)
.bind(day, userId)
.first();
userNeurons = Number(userRow?.neurons ?? 0);
userTokens = Number(userRow?.tokens ?? 0);
}
const accountLimit = Number(env.FREE_DAILY_NEURON_LIMIT || "10000");
const userLimit = Number(env.PER_USER_DAILY_NEURON_LIMIT || "2500");
const reservedJudge = Number(env.RESERVED_JUDGE_NEURONS || "1800");
const accountUsed = Number(accountRow?.neurons ?? 0);
return {
dayUtc: day,
isEstimate: true,
accountLimitNeurons: accountLimit,
accountUsedNeurons: accountUsed,
accountRemainingNeurons: Math.max(0, accountLimit - accountUsed),
userLimitNeurons: userLimit,
userUsedNeurons: userNeurons,
userRemainingNeurons: Math.max(0, userLimit - userNeurons),
userTokensToday: userTokens,
reservedJudgeNeurons: reservedJudge,
exhausted: accountUsed >= accountLimit || (userId ? userNeurons >= userLimit : false),
resetUtc: `${day} -> 00:00 UTC next day`,
};
}
function classifyComplexity(prompt) {
const len = prompt.length;
const complexHints = /architect|compare|strategy|research|security|tradeoff|migration|design|prove|debug|multi|plan/i;
if (len > 260 || (len > 120 && complexHints.test(prompt)))
return "complex";
if (len > 80 || complexHints.test(prompt))
return "medium";
return "simple";
}
function selectAgentsForMode(mode, prompt, remainingNeurons) {
const complexity = classifyComplexity(prompt);
const bySlug = (slug) => DEFAULT_AGENTS.find((a) => a.slug === slug);
if (mode === "eco" || remainingNeurons < 1600) {
return {
agents: [bySlug("coordinator"), bySlug("critic"), bySlug("judge")],
rounds: 1,
complexity,
};
}
if (mode === "balanced") {
return {
agents: [
bySlug("coordinator"),
bySlug("researcher"),
bySlug("analyst"),
bySlug("critic"),
bySlug("judge"),
],
rounds: 2,
complexity,
};
}
if (mode === "deep" && remainingNeurons >= 4000) {
return { agents: [...DEFAULT_AGENTS], rounds: 3, complexity };
}
if (complexity === "simple") {
return {
agents: [bySlug("coordinator"), bySlug("critic"), bySlug("judge")],
rounds: 1,
complexity,
};
}
if (complexity === "medium") {
return {
agents: [
bySlug("coordinator"),
bySlug("analyst"),
bySlug("critic"),
bySlug("judge"),
],
rounds: 1,
complexity,
};
}
return {
agents: [
bySlug("coordinator"),
bySlug("researcher"),
bySlug("analyst"),
bySlug("critic"),
bySlug("judge"),
],
rounds: remainingNeurons >= 3000 ? 2 : 1,
complexity,
};
}
function extractAiText(result) {
if (typeof result.response === "string")
return result.response.trim();
const choices = result.choices;
if (choices?.[0]?.message?.content)
return choices[0].message.content.trim();
return JSON.stringify(result).slice(0, 1200);
}
function safeParseJson(raw) {
try {
return JSON.parse(raw);
}
catch {
const match = raw.match(/```(?:json)?\s*([\s\S]*?)```/i) || raw.match(/\{[\s\S]*\}/);
if (match) {
try {
return JSON.parse(match[1] || match[0]);
}
catch {
return null;
}
}
return null;
}
}
async function runWorkersAiTurn(env, userId, debateId, agent, userPrompt) {
const startedAt = Date.now();
const inputTokens = estimateTokens(agent.instructions + userPrompt);
const usage = await getUsageSnapshot(env, userId);
if (usage.accountUsedNeurons >= usage.accountLimitNeurons || usage.userUsedNeurons >= usage.userLimitNeurons) {
throw new Error(LIMIT_EXHAUSTED_MSG);
}
const res = await env.AI.run(agent.model, {
messages: [
{ role: "system", content: agent.instructions },
{ role: "user", content: userPrompt },
],
max_tokens: agent.maxTokens,
temperature: 0.4,
});
const text = extractAiText(res);
const outputTokens = estimateTokens(text);
const neurons = estimateNeurons(agent.model, inputTokens + outputTokens);
const latencyMs = Date.now() - startedAt;
await env.DB.prepare(`INSERT INTO usage_logs (id, user_id, debate_id, agent_slug, model, day_utc, input_tokens, output_tokens, estimated_neurons, latency_ms, status)
VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, 'success')`)
.bind(`ul_${crypto.randomUUID().slice(0, 12)}`, userId, debateId, agent.slug, agent.model, utcDay(), inputTokens, outputTokens, neurons, latencyMs)
.run();
return { text, inputTokens, outputTokens, neurons, model: agent.model };
}
function detectStance(text, slug) {
const lower = text.toLowerCase();
if (slug === "fact_checker" || /unverified|supported|needs caution/.test(lower))
return "verify";
if (/disagree|flaw|risk|however|blind spot|challenge|weakness/.test(lower))
return "disagree";
if (/agree|strong point|well put/.test(lower))
return "agree";
if (/alternative|improve|instead|upgrade/.test(lower))
return "improve";
return "info";
}
function sseEncode(event) {
return new TextEncoder().encode(`data: ${JSON.stringify(event)}\n\n`);
}
function cleanOAuthValue(val) {
return (val || "").trim().replace(/^["']|["']$/g, "");
}
function getOAuthDiagnostics(env, url) {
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
const ALLOWED_PROVIDERS = new Set([
"chatgpt",
"claude",
"gemini",
"perplexity",
"genspark",
"deepseek",
"grok",
]);
function normalizeProvider(raw) {
const v = String(raw || "").trim().toLowerCase();
return ALLOWED_PROVIDERS.has(v) ? v : "";
}
async function handleGoogleAccountsAndChoices(req, env, url) {
const u = await getSessionUser(req, env);
if (!u)
return json({ error: "Please sign in with Google." }, 401);
if (req.method === "GET" && url.pathname === "/api/google-accounts") {
const [linked, prefs] = await Promise.all([
env.DB.prepare(`SELECT id, email, name, avatar_url, is_primary FROM linked_google_accounts WHERE owner_user_id = ?1 AND is_primary = 0 AND email <> ?2 ORDER BY created_at ASC`)
.bind(u.id, u.email)
.all(),
env.DB.prepare(`SELECT provider, account_id FROM council_provider_choices WHERE owner_user_id = ?1`)
.bind(u.id)
.all(),
]);
return json({
accounts: [
{ id: u.id, email: u.email, name: u.name, avatar_url: u.avatar_url, is_primary: 1 },
...(linked.results ?? []),
],
choices: prefs.results ?? [],
}, 200, { "Cache-Control": "private, no-store" });
}
if (req.method === "GET" && url.pathname === "/api/provider-choices") {
const prefs = await env.DB.prepare(`SELECT provider, account_id FROM council_provider_choices WHERE owner_user_id = ?1`)
.bind(u.id)
.all();
return json({ choices: prefs.results ?? [] }, 200, { "Cache-Control": "private, no-store" });
}
if ((req.method === "POST" && url.pathname === "/api/provider-choices") ||
(req.method === "PUT" && url.pathname === "/api/provider-choice")) {
const body = (await req.json());
const provider = normalizeProvider(body.provider);
const accountId = String(body.accountId || "").trim();
if (!provider)
return json({ error: "Invalid provider." }, 400);
if (!accountId) {
await env.DB.prepare(`DELETE FROM council_provider_choices WHERE owner_user_id = ?1 AND provider = ?2`)
.bind(u.id, provider)
.run();
return json({ ok: true, provider, accountId: "" });
}
const isPrimary = accountId === "primary" || accountId === u.id;
const storedAccountId = isPrimary ? u.id : accountId;
if (!isPrimary) {
const owned = await env.DB.prepare(`SELECT id FROM linked_google_accounts WHERE owner_user_id = ?1 AND id = ?2 AND is_primary = 0`)
.bind(u.id, accountId)
.first();
if (!owned)
return json({ error: "Choose a linked Google account." }, 403);
}
await env.DB.prepare(`INSERT INTO council_provider_choices (owner_user_id, provider, account_id, updated_at)
VALUES (?1, ?2, ?3, datetime('now'))
ON CONFLICT(owner_user_id, provider) DO UPDATE SET
account_id = excluded.account_id,
updated_at = datetime('now')`)
.bind(u.id, provider, storedAccountId)
.run();
return json({ ok: true, provider, accountId: storedAccountId });
}
if (req.method === "DELETE" && url.pathname === "/api/provider-choices") {
const provider = normalizeProvider(url.searchParams.get("provider"));
if (!provider)
return json({ error: "Invalid provider." }, 400);
await env.DB.prepare(`DELETE FROM council_provider_choices WHERE owner_user_id = ?1 AND provider = ?2`)
.bind(u.id, provider)
.run();
return json({ ok: true, provider });
}
if (req.method === "DELETE" && url.pathname === "/auth/google/unlink") {
const accountId = String(url.searchParams.get("accountId") || "").trim();
if (!accountId || accountId === "primary" || accountId === u.id) {
return json({ error: "Cannot unlink primary account." }, 400);
}
await env.DB.prepare(`DELETE FROM linked_google_accounts WHERE id = ?1 AND owner_user_id = ?2 AND is_primary = 0`)
.bind(accountId, u.id)
.run();
await env.DB.prepare(`DELETE FROM council_provider_choices WHERE owner_user_id = ?1 AND account_id = ?2`)
.bind(u.id, accountId)
.run();
return json({ ok: true });
}
if (req.method === "POST" && url.pathname === "/auth/google/switch") {
const body = (await req.json());
const accountId = String(body.accountId || "").trim();
if (!accountId)
return json({ error: "Missing accountId." }, 400);
const linked = await env.DB.prepare(`SELECT id FROM linked_google_accounts WHERE id = ?1 AND owner_user_id = ?2`)
.bind(accountId, u.id)
.first();
if (!linked && accountId !== u.id)
return json({ error: "Linked account not found." }, 404);
return json({ ok: true, switchHint: "/auth/google/start" });
}
return json({ error: "Method not allowed" }, 405);
}
async function handleGoogleStart(req, env, url) {
const diag = getOAuthDiagnostics(env, url);
if (!diag.clientId || !diag.clientSecret) {
return json({
error: "Google OAuth credentials are not configured yet on this Worker.",
setupRequired: true,
redirectUri: diag.redirectUri,
}, 503);
}
const isLink = url.pathname === "/auth/google/link";
const owner = isLink ? await getSessionUser(req, env) : null;
if (isLink && !owner)
return Response.redirect(`${url.origin}/auth/google/start`, 302);
const provider = isLink ? normalizeProvider(url.searchParams.get("provider")) : "";
const state = owner
? `link.${randomToken(16)}.${await sha256Hex(owner.session_id)}${provider ? `.${provider}` : ""}`
: randomToken(16);
const redirectUri = isLink ? `${url.origin}/auth/google/link/callback` : diag.redirectUri;
const authUrl = new URL("https://accounts.google.com/o/oauth2/v2/auth");
authUrl.searchParams.set("client_id", diag.clientId);
authUrl.searchParams.set("redirect_uri", redirectUri);
authUrl.searchParams.set("response_type", "code");
authUrl.searchParams.set("scope", "openid email profile");
authUrl.searchParams.set("state", state);
authUrl.searchParams.set("access_type", "online");
authUrl.searchParams.set("prompt", "select_account");
return new Response(null, {
status: 302,
headers: {
Location: authUrl.toString(),
"Set-Cookie": cookieStr(OAUTH_STATE_COOKIE, state, 600, url.protocol === "https:"),
},
});
}
async function handleGoogleCallback(req, env, url) {
const code = url.searchParams.get("code");
const state = url.searchParams.get("state");
const cookies = parseCookies(req);
const savedState = cookies[OAUTH_STATE_COOKIE];
if (!code || !state || !savedState || state !== savedState) {
console.error(JSON.stringify({ event: "google_oauth_invalid_state", hasCode: Boolean(code), hasState: Boolean(state), hasCookie: Boolean(savedState) }));
return Response.redirect(`${url.origin}/?auth_error=invalid_state`, 302);
}
const diag = getOAuthDiagnostics(env, url);
if (!diag.clientId || !diag.clientSecret) {
return Response.redirect(`${url.origin}/?auth_error=oauth_unconfigured`, 302);
}
const isLinking = url.pathname === "/auth/google/link/callback";
const owner = isLinking ? await getSessionUser(req, env) : null;
const stateParts = state.split(".");
if (isLinking !== state.startsWith("link.") || (isLinking && (!owner || stateParts[2] !== (await sha256Hex(owner.session_id))))) {
return Response.redirect(`${url.origin}/?auth_error=invalid_link_session`, 302);
}
const redirectUri = isLinking ? `${url.origin}/auth/google/link/callback` : diag.redirectUri;
const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
method: "POST",
headers: { "Content-Type": "application/x-www-form-urlencoded" },
body: new URLSearchParams({
code,
client_id: diag.clientId,
client_secret: diag.clientSecret,
redirect_uri: redirectUri,
grant_type: "authorization_code",
}),
});
if (!tokenRes.ok) {
let oauthError = "unknown_error";
let oauthErrorDesc = "";
try {
const errBody = (await tokenRes.json());
oauthError = String(errBody.error || "unknown_error").slice(0, 64);
oauthErrorDesc = String(errBody.error_description || "").slice(0, 160);
}
catch {
}
console.error(JSON.stringify({
event: "google_token_exchange_failed",
httpStatus: tokenRes.status,
oauthError,
oauthErrorDesc,
...diag.flags,
}));
return Response.redirect(`${url.origin}/?auth_error=token_exchange_failed&reason=${encodeURIComponent(oauthError)}`, 302);
}
const tokens = (await tokenRes.json());
if (!tokens.access_token) {
return Response.redirect(`${url.origin}/?auth_error=missing_token`, 302);
}
const userRes = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
headers: { Authorization: `Bearer ${tokens.access_token}` },
});
if (!userRes.ok) {
return Response.redirect(`${url.origin}/?auth_error=userinfo_failed`, 302);
}
const profile = (await userRes.json());
if (!profile.sub || !profile.email) {
return Response.redirect(`${url.origin}/?auth_error=invalid_profile`, 302);
}
if (isLinking && owner) {
if (profile.email_verified !== true) {
return Response.redirect(`${url.origin}/?auth_error=email_not_verified`, 302);
}
const provider = normalizeProvider(stateParts[3]);
let linkedId = owner.id;
if (profile.email !== owner.email) {
linkedId = `lga_${await sha256Hex(`${owner.id}:${profile.sub}`).then((h) => h.slice(0, 16))}`;
await env.DB.prepare(`INSERT INTO linked_google_accounts (id, owner_user_id, google_sub, email, name, avatar_url, is_primary)
VALUES (?1, ?2, ?3, ?4, ?5, ?6, 0)
ON CONFLICT(owner_user_id, google_sub) DO UPDATE SET
email = excluded.email,
name = excluded.name,
avatar_url = excluded.avatar_url`)
.bind(linkedId, owner.id, profile.sub, profile.email, profile.name || profile.email, profile.picture || null)
.run();
const row = await env.DB.prepare(`SELECT id FROM linked_google_accounts WHERE owner_user_id = ?1 AND google_sub = ?2`)
.bind(owner.id, profile.sub)
.first();
if (row?.id)
linkedId = row.id;
}
if (provider) {
await env.DB.prepare(`INSERT INTO council_provider_choices (owner_user_id, provider, account_id, updated_at)
VALUES (?1, ?2, ?3, datetime('now'))
ON CONFLICT(owner_user_id, provider) DO UPDATE SET
account_id = excluded.account_id,
updated_at = datetime('now')`)
.bind(owner.id, provider, linkedId)
.run();
}
return new Response(null, {
status: 302,
headers: {
Location: `${url.origin}/?linked=1`,
"Set-Cookie": cookieStr(OAUTH_STATE_COOKIE, "", 0, url.protocol === "https:"),
},
});
}
const userId = `usr_${await sha256Hex(profile.sub).then((h) => h.slice(0, 16))}`;
await env.DB.prepare(`INSERT INTO users (id, google_sub, email, name, avatar_url)
VALUES (?1, ?2, ?3, ?4, ?5)
ON CONFLICT(google_sub) DO UPDATE SET
email = excluded.email,
name = excluded.name,
avatar_url = excluded.avatar_url,
updated_at = datetime('now')`)
.bind(userId, profile.sub, profile.email, profile.name || profile.email, profile.picture || null)
.run();
const existingUser = await env.DB.prepare(`SELECT id FROM users WHERE google_sub = ?1`)
.bind(profile.sub)
.first();
const finalUserId = existingUser?.id || userId;
const sessionToken = randomToken(32);
const tokenHash = await sha256Hex(sessionToken);
const csrfToken = randomToken(16);
const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
await env.DB.prepare(`INSERT INTO sessions (id, user_id, token_hash, csrf_token, expires_at) VALUES (?1, ?2, ?3, ?4, ?5)`)
.bind(`ses_${crypto.randomUUID().slice(0, 12)}`, finalUserId, tokenHash, csrfToken, expiresAt)
.run();
const isHttps = url.protocol === "https:";
const headers = new Headers();
headers.set("Location", `${url.origin}/`);
headers.append("Set-Cookie", cookieStr(SESSION_COOKIE, sessionToken, 7 * 24 * 60 * 60, isHttps));
headers.append("Set-Cookie", cookieStr(OAUTH_STATE_COOKIE, "", 0, isHttps));
return new Response(null, { status: 302, headers });
}
export default {
async fetch(req, env) {
const url = new URL(req.url);
const path = url.pathname;
const isHttps = url.protocol === "https:";
try {
if (["/api/google-accounts", "/api/provider-choices", "/api/provider-choice", "/auth/google/unlink", "/auth/google/switch"].includes(path)) {
return handleGoogleAccountsAndChoices(req, env, url);
}
if ((path === "/auth/google/start" || path === "/auth/google/link") && req.method === "GET") {
return handleGoogleStart(req, env, url);
}
if ((path === "/auth/google/callback" || path === "/auth/google/link/callback") && req.method === "GET") {
return handleGoogleCallback(req, env, url);
}
if (path === "/api/auth/diagnose" && req.method === "GET") {
const diag = getOAuthDiagnostics(env, url);
let probeStatus = 0;
let probeError = "not_run";
let probeErrorDescription = "";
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
const p = (await probeRes.json());
probeError = String(p.error || "unknown");
probeErrorDescription = String(p.error_description || "").slice(0, 160);
}
catch {
probeError = "non_json";
}
}
return json({
event: "google_oauth_diagnostic",
...diag.flags,
probeStatus,
probeError,
probeErrorDescription,
interpretation: probeError === "invalid_grant"
? "GOOD: Client ID and Client Secret match and are accepted by Google."
: probeError === "invalid_client"
? "BAD: Client Secret does NOT match Client ID (or was revoked / mistyped / belongs to another OAuth client)."
: probeError === "redirect_uri_mismatch"
? "BAD: Redirect URI is not registered in Google Cloud Console."
: `Inspect probeError: ${probeError}`,
});
}
if (path === "/api/status" && req.method === "GET") {
const usage = await getUsageSnapshot(env);
return json({
app: env.APP_NAME || "Council AI",
engine: "cloudflare-workers-ai",
freeTierOnly: true,
googleOAuthConfigured: Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET),
redirectUri: `${url.origin}${env.GOOGLE_REDIRECT_PATH || "/auth/google/callback"}`,
models: Object.entries(VERIFIED_MODELS).map(([tier, id]) => ({ tier, id })),
usage,
});
}
if (path === "/api/auth/me" && req.method === "GET") {
const user = await getSessionUser(req, env);
if (!user)
return json({ authenticated: false, user: null });
const usage = await getUsageSnapshot(env, user.id);
return json({
authenticated: true,
user: {
id: user.id,
email: user.email,
name: user.name,
avatarUrl: user.avatar_url,
},
csrfToken: user.csrf_token,
usage,
});
}
if (path === "/api/auth/logout" && req.method === "POST") {
const user = await getSessionUser(req, env);
if (user) {
await env.DB.prepare(`DELETE FROM sessions WHERE id = ?1`).bind(user.session_id).run();
}
return json({ ok: true }, 200, { "Set-Cookie": cookieStr(SESSION_COOKIE, "", 0, isHttps) });
}
if (path === "/api/auth/account" && req.method === "DELETE") {
const user = await getSessionUser(req, env);
if (!user)
return json({ error: "Unauthorized" }, 401);
await env.DB.prepare(`DELETE FROM users WHERE id = ?1`).bind(user.id).run();
return json({ ok: true }, 200, { "Set-Cookie": cookieStr(SESSION_COOKIE, "", 0, isHttps) });
}
if (path.startsWith("/api/")) {
const user = await getSessionUser(req, env);
if (!user) {
return json({ error: "Please sign in with Google to use Council AI Cloud." }, 401);
}
const ip = req.headers.get("CF-Connecting-IP") || "local";
const allowed = await checkRateLimitKV(env, `${user.id}:${ip}`, 40);
if (!allowed) {
return json({ error: "Rate limit exceeded. Please wait a minute." }, 429);
}
if (path === "/api/agents" && req.method === "GET") {
const custom = await env.DB.prepare(`SELECT * FROM agents WHERE user_id = ?1 ORDER BY created_at DESC`)
.bind(user.id)
.all();
return json({ defaultAgents: DEFAULT_AGENTS, customAgents: custom.results ?? [] });
}
if (path === "/api/models/test" && req.method === "POST") {
const body = (await req.json());
const model = String(body.model || "").trim();
const allowedModels = Object.values(VERIFIED_MODELS);
if (!allowedModels.includes(model)) {
return json({ error: "Model is not in the verified free-tier allowlist." }, 400);
}
const usage = await getUsageSnapshot(env, user.id);
if (usage.exhausted)
return json({ error: LIMIT_EXHAUSTED_MSG }, 429);
const startedAt = Date.now();
const out = await env.AI.run(model, {
messages: [{ role: "user", content: "Reply with exactly: OK" }],
max_tokens: 8,
temperature: 0,
});
const latencyMs = Date.now() - startedAt;
return json({ ok: true, model, latencyMs, sample: extractAiText(out).slice(0, 40) });
}
if (path === "/api/usage" && req.method === "GET") {
const usage = await getUsageSnapshot(env, user.id);
const logs = await env.DB.prepare(`SELECT id, agent_slug, model, input_tokens, output_tokens, estimated_neurons, latency_ms, created_at
FROM usage_logs WHERE user_id = ?1 ORDER BY created_at DESC LIMIT 40`)
.bind(user.id)
.all();
return json({ usage, logs: logs.results ?? [] });
}
if (path === "/api/projects" && req.method === "GET") {
const res = await env.DB.prepare(`SELECT id, name, description, color, created_at FROM projects WHERE user_id = ?1 ORDER BY created_at DESC`)
.bind(user.id)
.all();
return json({ projects: res.results ?? [] });
}
if (path === "/api/projects" && req.method === "POST") {
const body = (await req.json());
const name = String(body.name || "").trim().slice(0, 80);
if (name.length < 2)
return json({ error: "Project name required." }, 400);
const id = `prj_${crypto.randomUUID().slice(0, 10)}`;
await env.DB.prepare(`INSERT INTO projects (id, user_id, name, description, color) VALUES (?1, ?2, ?3, ?4, ?5)`)
.bind(id, user.id, name, String(body.description || "").slice(0, 300), body.color || "#8B5CF6")
.run();
return json({ id, name }, 201);
}
if (path === "/api/debates" && req.method === "GET") {
const q = (url.searchParams.get("q") || "").trim().toLowerCase();
const res = await env.DB.prepare(`SELECT id, title, task_prompt, mode, status, current_phase, max_rounds, current_round, estimated_neurons, total_tokens, is_saved, created_at, completed_at
FROM debates WHERE user_id = ?1 ORDER BY created_at DESC LIMIT 50`)
.bind(user.id)
.all();
const list = (res.results ?? []).filter((d) => q ? d.title.toLowerCase().includes(q) || d.task_prompt.toLowerCase().includes(q) : true);
return json({ debates: list });
}
if (path === "/api/debates" && req.method === "POST") {
const body = (await req.json());
const taskPrompt = String(body.taskPrompt || "").trim();
if (taskPrompt.length < 3 || taskPrompt.length > 6000) {
return json({ error: "Enter a task between 3 and 6,000 characters." }, 400);
}
const usage = await getUsageSnapshot(env, user.id);
if (usage.exhausted) {
return json({ error: LIMIT_EXHAUSTED_MSG, usage }, 429);
}
const mode = ["auto", "eco", "balanced", "deep"].includes(body.mode || "")
? body.mode
: "auto";
const plan = selectAgentsForMode(mode, taskPrompt, Math.min(usage.accountRemainingNeurons, usage.userRemainingNeurons));
const id = `deb_${crypto.randomUUID().slice(0, 12)}`;
const title = taskPrompt.replace(/\s+/g, " ").slice(0, 72);
await env.DB.prepare(`INSERT INTO debates (id, user_id, project_id, title, task_prompt, mode, status, current_phase, max_rounds)
VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'pending', 'understanding', ?7)`)
.bind(id, user.id, body.projectId || null, title, taskPrompt, mode, plan.rounds)
.run();
return json({
debate: {
id,
title,
task_prompt: taskPrompt,
mode,
status: "pending",
current_phase: "understanding",
max_rounds: plan.rounds,
complexity: plan.complexity,
agents: plan.agents.map((a) => ({
slug: a.slug,
name: a.name,
role: a.role,
color: a.color,
model: a.model,
})),
},
usage,
}, 201);
}
const detailMatch = path.match(/^\/api\/debates\/([^/]+)$/);
if (detailMatch && req.method === "GET") {
const id = detailMatch[1];
const debate = await env.DB.prepare(`SELECT * FROM debates WHERE id = ?1 AND user_id = ?2`)
.bind(id, user.id)
.first();
if (!debate)
return json({ error: "Debate not found" }, 404);
const [messages, finalAnswer, versions] = await Promise.all([
env.DB.prepare(`SELECT * FROM messages WHERE debate_id = ?1 AND user_id = ?2 ORDER BY created_at ASC`)
.bind(id, user.id)
.all(),
env.DB.prepare(`SELECT * FROM final_answers WHERE debate_id = ?1 AND user_id = ?2`)
.bind(id, user.id)
.first(),
env.DB.prepare(`SELECT * FROM answer_versions WHERE debate_id = ?1 ORDER BY version_number DESC`)
.bind(id)
.all(),
]);
return json({
debate,
messages: messages.results ?? [],
finalAnswer,
versions: versions.results ?? [],
});
}
const ctrlMatch = path.match(/^\/api\/debates\/([^/]+)\/control$/);
if (ctrlMatch && req.method === "POST") {
const id = ctrlMatch[1];
const debate = await env.DB.prepare(`SELECT id, status, task_prompt FROM debates WHERE id = ?1 AND user_id = ?2`)
.bind(id, user.id)
.first();
if (!debate)
return json({ error: "Debate not found" }, 404);
const body = (await req.json());
const action = body.action;
if (action === "save") {
await env.DB.prepare(`UPDATE debates SET is_saved = 1 WHERE id = ?1 AND user_id = ?2`)
.bind(id, user.id)
.run();
return json({ ok: true, is_saved: 1 });
}
if (action === "stop" || action === "pause") {
const nextStatus = action === "stop" ? "stopped" : "paused";
await env.CACHE.put(`ctrl:${id}`, nextStatus, { expirationTtl: 600 });
await env.DB.prepare(`UPDATE debates SET status = ?1 WHERE id = ?2 AND user_id = ?3`)
.bind(nextStatus, id, user.id)
.run();
return json({ ok: true, status: nextStatus });
}
if (action === "resume") {
await env.CACHE.delete(`ctrl:${id}`);
await env.DB.prepare(`UPDATE debates SET status = 'running' WHERE id = ?1 AND user_id = ?2`)
.bind(id, user.id)
.run();
return json({ ok: true, status: "running" });
}
if (action === "add_instruction" && body.instruction) {
await env.DB.prepare(`UPDATE debates SET extra_instructions = ?1 WHERE id = ?2 AND user_id = ?3`)
.bind(String(body.instruction).slice(0, 2000), id, user.id)
.run();
return json({ ok: true });
}
return json({ error: "Unsupported control action" }, 400);
}
const streamMatch = path.match(/^\/api\/debates\/([^/]+)\/stream$/);
if (streamMatch && req.method === "GET") {
const id = streamMatch[1];
const debate = await env.DB.prepare(`SELECT * FROM debates WHERE id = ?1 AND user_id = ?2`)
.bind(id, user.id)
.first();
if (!debate)
return json({ error: "Debate not found" }, 404);
const stream = new ReadableStream({
async start(controller) {
const send = (ev) => {
controller.enqueue(sseEncode({ debateId: id, timestamp: new Date().toISOString(), ...ev }));
};
try {
const usage0 = await getUsageSnapshot(env, user.id);
if (usage0.exhausted) {
send({ type: "error", message: LIMIT_EXHAUSTED_MSG });
send({ type: "done" });
controller.close();
return;
}
await env.DB.prepare(`UPDATE debates SET status = 'running', current_phase = 'understanding' WHERE id = ?1 AND user_id = ?2`)
.bind(id, user.id)
.run();
const plan = selectAgentsForMode(debate.mode, debate.task_prompt, Math.min(usage0.accountRemainingNeurons, usage0.userRemainingNeurons));
send({
type: "status",
status: "running",
agents: plan.agents.map((a) => ({
slug: a.slug,
name: a.name,
role: a.role,
color: a.color,
model: a.model,
})),
});
const judge = plan.agents[plan.agents.length - 1];
const participants = plan.agents.slice(0, -1);
const sharedMemory = [];
let totalTokens = 0;
let totalNeurons = 0;
for (let i = 0; i < participants.length; i++) {
const ctrl = await env.CACHE.get(`ctrl:${id}`);
if (ctrl === "stopped") {
send({ type: "status", status: "stopped" });
send({ type: "done" });
controller.close();
return;
}
const agent = participants[i];
const phase = i === 0
? "understanding"
: agent.slug === "critic" || agent.slug === "fact_checker"
? "cross_examination"
: "discussion";
send({ type: "phase", phase, round: 1, agentSlug: agent.slug });
const compactContext = sharedMemory
.slice(-3)
.map((s) => s.slice(0, 480))
.join("\n\n");
const prompt = [
`User Task: ${debate.task_prompt}`,
debate.extra_instructions ? `Additional Instructions: ${debate.extra_instructions}` : "",
compactContext ? `Shared Council Memory:\n${compactContext}` : "",
i === 0
? "Provide a concise execution plan with 2-4 clear objectives."
: "Build on the shared memory above. Agree/disagree directly, catch mistakes, or add concrete improvements. Stay concise.",
]
.filter(Boolean)
.join("\n\n");
const out = await runWorkersAiTurn(env, user.id, id, agent, prompt);
const stance = detectStance(out.text, agent.slug);
const msgId = `msg_${crypto.randomUUID().slice(0, 12)}`;
totalTokens += out.inputTokens + out.outputTokens;
totalNeurons += out.neurons;
await env.DB.prepare(`INSERT INTO messages (id, debate_id, user_id, agent_slug, agent_name, agent_role, agent_color, model, phase, round_number, content, reply_to_agent, stance, tokens_used, neurons_est)
VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 1, ?10, ?11, ?12, ?13, ?14)`)
.bind(msgId, id, user.id, agent.slug, agent.name, agent.role, agent.color, out.model, phase, out.text, i > 0 ? participants[i - 1].slug : null, stance, out.inputTokens + out.outputTokens, out.neurons)
.run();
sharedMemory.push(`[${agent.name} — ${agent.role}]: ${out.text}`);
send({
type: "message",
message: {
id: msgId,
agent_slug: agent.slug,
agent_name: agent.name,
agent_role: agent.role,
agent_color: agent.color,
model: out.model,
phase,
round_number: 1,
content: out.text,
reply_to_agent: i > 0 ? participants[i - 1].slug : null,
stance,
tokens_used: out.inputTokens + out.outputTokens,
neurons_est: out.neurons,
},
});
}
send({ type: "phase", phase: "final_answer", round: 1, agentSlug: judge.slug });
const judgePrompt = `User Task: ${debate.task_prompt}\n\nCouncil Discussion:\n${sharedMemory
.map((s) => s.slice(0, 650))
.join("\n\n")}\n\nProduce the final consensus JSON object.`;
const judgeOut = await runWorkersAiTurn(env, user.id, id, judge, judgePrompt);
totalTokens += judgeOut.inputTokens + judgeOut.outputTokens;
totalNeurons += judgeOut.neurons;
const parsed = safeParseJson(judgeOut.text);
const finalObj = {
executiveSummary: String(parsed?.executiveSummary || judgeOut.text.slice(0, 500)),
bestSolution: String(parsed?.bestSolution || judgeOut.text),
implementationSteps: Array.isArray(parsed?.implementationSteps)
? parsed.implementationSteps.map(String)
: [],
supportingEvidence: Array.isArray(parsed?.supportingEvidence)
? parsed.supportingEvidence.map(String)
: [],
disagreements: Array.isArray(parsed?.disagreements)
? parsed.disagreements.map(String)
: [],
weaknesses: Array.isArray(parsed?.weaknesses)
? parsed.weaknesses.map(String)
: [],
corrections: Array.isArray(parsed?.corrections)
? parsed.corrections.map(String)
: [],
limitations: Array.isArray(parsed?.limitations)
? parsed.limitations.map(String)
: [],
finalRecommendation: String(parsed?.finalRecommendation || ""),
modelUsed: judgeOut.model,
version: 1,
};
await env.DB.prepare(`INSERT INTO final_answers (id, debate_id, user_id, executive_summary, best_solution, implementation_steps, supporting_evidence, disagreements, weaknesses, corrections, limitations, final_recommendation, model_used, version)
VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, 1)`)
.bind(`fa_${crypto.randomUUID().slice(0, 12)}`, id, user.id, finalObj.executiveSummary, finalObj.bestSolution, JSON.stringify(finalObj.implementationSteps), JSON.stringify(finalObj.supportingEvidence), JSON.stringify(finalObj.disagreements), JSON.stringify(finalObj.weaknesses), JSON.stringify(finalObj.corrections), JSON.stringify(finalObj.limitations), finalObj.finalRecommendation, finalObj.modelUsed)
.run();
await env.DB.prepare(`UPDATE debates SET status = 'completed', current_phase = 'final_answer', total_tokens = ?1, estimated_neurons = ?2, completed_at = datetime('now') WHERE id = ?3 AND user_id = ?4`)
.bind(totalTokens, totalNeurons, id, user.id)
.run();
const updatedUsage = await getUsageSnapshot(env, user.id);
send({
type: "final_answer",
finalAnswer: finalObj,
totalTokens,
totalNeurons,
usage: updatedUsage,
});
send({ type: "status", status: "completed" });
send({ type: "done" });
}
catch (err) {
const msg = err instanceof Error ? err.message : "Debate failed";
await env.DB.prepare(`UPDATE debates SET status = 'failed' WHERE id = ?1 AND user_id = ?2`)
.bind(id, user.id)
.run();
send({ type: "error", message: msg });
send({ type: "done" });
}
finally {
controller.close();
}
},
});
return new Response(stream, {
headers: {
"Content-Type": "text/event-stream; charset=utf-8",
"Cache-Control": "no-cache, no-transform",
Connection: "keep-alive",
},
});
}
return json({ error: "API route not found" }, 404);
}
const assetRes = await env.ASSETS.fetch(req);
const outRes = assetRes.status !== 404
? assetRes
: await env.ASSETS.fetch(new Request(new URL("/index.html", url.origin)));
if (path === "/" || /\.(html|js|css)$/.test(path) || outRes.headers.get("content-type")?.includes("text/html")) {
const hdrs = new Headers(outRes.headers);
hdrs.set("Cache-Control", "no-store, must-revalidate");
return new Response(outRes.body, { status: outRes.status, statusText: outRes.statusText, headers: hdrs });
}
return outRes;
}
catch (err) {
return json({ error: err instanceof Error ? err.message.slice(0, 200) : "Internal error" }, 500);
}
},
};