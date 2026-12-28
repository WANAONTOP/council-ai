// Council AI — Minimal Team Workspace Client
// CSRF-protected mutations, observer-only Last-Event-ID SSE replay,
// sanitized Markdown rendering, cross-tab logout/switch isolation,
// independent Local Mode (never silently sends data to cloud).

const $ = (id) => document.getElementById(id);

const PROMINENT_PROVIDERS = [
  { id: "chatgpt", name: "ChatGPT", short: "OA", color: "#10B981", url: "https://chatgpt.com/" },
  { id: "claude", name: "Claude", short: "CL", color: "#F59E0B", url: "https://claude.ai/" },
  { id: "gemini", name: "Google Gemini", short: "GM", color: "#3B82F6", url: "https://gemini.google.com/" },
  { id: "perplexity", name: "Perplexity", short: "PX", color: "#14B8A6", url: "https://www.perplexity.ai/" },
  { id: "genspark", name: "Genspark", short: "GS", color: "#EC4899", url: "https://www.genspark.ai/" },
  { id: "deepseek", name: "DeepSeek", short: "DS", color: "#6366F1", url: "https://chat.deepseek.com/" },
  { id: "grok", name: "Grok", short: "GK", color: "#E4E4E7", url: "https://grok.com/" },
];

const MAX_TASK_CHARS = 100000;

let state = {
  user: null,
  csrfToken: "",
  localMode: false,
  localModels: [],
  models: [],
  teams: [],
  debates: [],
  googleAccounts: [],
  providerChoices: {},
  usage: null,
  activeDebate: null,
  activeRunId: null,
  runs: [],
  steps: [],
  messages: [],
  files: [],
  finalAnswer: null,
  stream: null,
  lastEventId: 0,
  pickerSelected: new Set(),
  pickerReturnFocus: null,
  attachments: [],
};

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

// Strict sanitized Markdown renderer (HTML-escapes FIRST so untrusted markup can never execute).
export function renderMarkdown(raw) {
  const escaped = esc(raw || "");
  const codeBlocks = [];
  let text = escaped.replace(/```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g, (_, lang, code) => {
    const idx = codeBlocks.length;
    codeBlocks.push(`<pre><code class="lang-${esc(lang)}">${code}</code></pre>`);
    return `\u0000CB${idx}\u0000`;
  });

  // Tables
  text = text.replace(/(?:^|\n)((?:\|.*\|\n)+\|[-| :]+\|\n(?:\|.*\|(?:\n|$))+)/g, (_, tbl) => {
    const lines = tbl.trim().split("\n");
    const head = lines[0].split("|").filter((c) => c.trim() !== "");
    const body = lines.slice(2).map((l) => l.split("|").filter((c) => c.trim() !== ""));
    return `<table><thead><tr>${head.map((h) => `<th>${h.trim()}</th>`).join("")}</tr></thead><tbody>${body
      .map((r) => `<tr>${r.map((c) => `<td>${c.trim()}</td>`).join("")}</tr>`)
      .join("")}</tbody></table>`;
  });

  // Inline code, bold, italic, safe links
  text = text
    .replace(/`([^`\n]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/\*([^*\n]+)\*/g, "<em>$1</em>")
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');

  // Block-level
  const lines = text.split("\n");
  const out = [];
  let inUl = false;
  let inOl = false;
  const closeLists = () => {
    if (inUl) { out.push("</ul>"); inUl = false; }
    if (inOl) { out.push("</ol>"); inOl = false; }
  };

  for (const line of lines) {
    if (/^\u0000CB\d+\u0000$/.test(line.trim())) {
      closeLists();
      out.push(line.trim());
    } else if (/^###\s+(.+)/.test(line)) {
      closeLists();
      out.push(`<h4>${line.replace(/^###\s+/, "")}</h4>`);
    } else if (/^##\s+(.+)/.test(line)) {
      closeLists();
      out.push(`<h3>${line.replace(/^##\s+/, "")}</h3>`);
    } else if (/^#\s+(.+)/.test(line)) {
      closeLists();
      out.push(`<h3>${line.replace(/^#\s+/, "")}</h3>`);
    } else if (/^&gt;\s?(.*)/.test(line)) {
      closeLists();
      out.push(`<blockquote>${line.replace(/^&gt;\s?/, "")}</blockquote>`);
    } else if (/^[-*]\s+(.+)/.test(line)) {
      if (inOl) { out.push("</ol>"); inOl = false; }
      if (!inUl) { out.push("<ul>"); inUl = true; }
      out.push(`<li>${line.replace(/^[-*]\s+/, "")}</li>`);
    } else if (/^\d+\.\s+(.+)/.test(line)) {
      if (inUl) { out.push("</ul>"); inUl = false; }
      if (!inOl) { out.push("<ol>"); inOl = true; }
      out.push(`<li>${line.replace(/^\d+\.\s+/, "")}</li>`);
    } else if (line.trim() === "") {
      closeLists();
    } else if (line.startsWith("<table>")) {
      closeLists();
      out.push(line);
    } else {
      closeLists();
      out.push(`<p>${line}</p>`);
    }
  }
  closeLists();
  return out.join("\n").replace(/\u0000CB(\d+)\u0000/g, (_, i) => codeBlocks[Number(i)] || "");
}

function toast(msg, type = "info") {
  const root = $("toast-root");
  if (!root) return;
  const el = document.createElement("div");
  el.className = `toast ${type}`;
  el.textContent = msg;
  root.appendChild(el);
  setTimeout(() => el.remove(), 3500);
}

function setBanner(id, msg, isError = false) {
  const el = $(id);
  if (!el) return;
  if (!msg) { el.classList.add("hidden"); el.textContent = ""; return; }
  el.textContent = msg;
  el.className = `banner${isError ? " error" : ""}${id === "room-banner" ? " room-banner" : ""}`;
}

function closeActiveStream() {
  if (state.stream) {
    state.stream.close();
    state.stream = null;
  }
}

function clearPerUserState() {
  closeActiveStream();
  state.user = null;
  state.csrfToken = "";
  state.teams = [];
  state.debates = [];
  state.googleAccounts = [];
  state.providerChoices = {};
  state.usage = null;
  state.activeDebate = null;
  state.activeRunId = null;
  state.runs = [];
  state.steps = [];
  state.messages = [];
  state.files = [];
  state.finalAnswer = null;
  state.lastEventId = 0;
}

async function apiFetch(url, opts = {}) {
  const headers = { ...(opts.headers || {}) };
  if (opts.body && !headers["Content-Type"]) headers["Content-Type"] = "application/json";
  if (state.csrfToken && ["POST", "PUT", "PATCH", "DELETE"].includes((opts.method || "GET").toUpperCase())) {
    headers["X-CSRF-Token"] = state.csrfToken;
  }
  const res = await fetch(url, { ...opts, headers, cache: "no-store" });
  return res;
}

function formatMetric(val, unit = "") {
  if (val === null || val === undefined) return "Unknown";
  return `${Number(val).toLocaleString("en-US")}${unit ? ` ${unit}` : ""}`;
}

function switchView(name) {
  document.querySelectorAll(".view-section").forEach((s) => s.classList.add("hidden"));
  $(`view-${name}`)?.classList.remove("hidden");
  document.querySelectorAll(".nav-item[data-view]").forEach((b) => {
    b.classList.toggle("active", b.dataset.view === name);
  });
  $("left-sidebar")?.classList.remove("open");
  $("sidebar-backdrop")?.classList.add("hidden");
  if (name === "accounts") renderAccountsView();
  if (name === "usage") loadUsage();
}

function updateTaskCount() {
  const input = $("task-input");
  const counter = $("task-count");
  if (!input || !counter) return 0;
  const count = Array.from(input.value.trim()).length;
  const excess = count - MAX_TASK_CHARS;
  counter.textContent =
    excess > 0
      ? `Remove ${excess.toLocaleString("en-US")}${excess === 1 ? " character" : " characters"}`
      : `${count.toLocaleString("en-US")} / 100,000 characters`;
  counter.style.color = excess > 0 ? "var(--danger)" : "";
  input.setAttribute("aria-invalid", String(excess > 0));
  return count;
}

function updateControlsFromState() {
  const status = state.activeDebate?.status || "";
  const pauseBtn = $("cmd-pause");
  const resumeBtn = $("cmd-resume");
  const stopBtn = $("followup-stop-btn");
  if (pauseBtn && resumeBtn) {
    const isPaused = status === "paused";
    pauseBtn.classList.toggle("hidden", isPaused || status === "completed" || status === "stopped");
    resumeBtn.classList.toggle("hidden", !isPaused);
  }
  if (stopBtn) stopBtn.classList.toggle("hidden", status !== "running");
}

function renderSidebarLists(query = "") {
  const q = query.trim().toLowerCase();
  const pinned = state.teams.filter((t) => (!q || t.name.toLowerCase().includes(q)));
  const pinnedEl = $("pinned-teams-list");
  if (pinnedEl) {
    pinnedEl.innerHTML = pinned.length
      ? pinned
          .map(
            (t) => `<button type="button" class="nav-item" data-team-id="${esc(t.id)}">${t.is_pinned ? "★ " : ""}${esc(t.name)}</button>`
          )
          .join("")
      : `<div class="muted" style="padding:4px 8px;font-size:12px">No teams yet</div>`;
    pinnedEl.querySelectorAll("[data-team-id]").forEach((b) =>
      b.addEventListener("click", () => {
        const team = state.teams.find((t) => t.id === b.dataset.teamId);
        if (!team) return;
        const members = JSON.parse(team.members_json || "[]");
        state.pickerSelected = new Set(members);
        $("mode-select").value = team.chat_type === "direct" ? "direct" : "group";
        switchView("home");
        toast(`Selected ${team.name} (${members.length} model${members.length === 1 ? "" : "s"}).`, "info");
      })
    );
  }

  const chats = state.debates.filter((d) => (!q || d.title.toLowerCase().includes(q)));
  const listEl = $("recent-chats-list");
  if (listEl) {
    listEl.innerHTML = chats.length
      ? chats
          .map(
            (d) => `<button type="button" class="nav-item ${state.activeDebate?.id === d.id ? "active" : ""}" data-debate-id="${esc(d.id)}">${esc(d.title)}</button>`
          )
          .join("")
      : `<div class="muted" style="padding:4px 8px;font-size:12px">No chats yet</div>`;
    listEl.querySelectorAll("[data-debate-id]").forEach((b) => b.addEventListener("click", () => openDebate(b.dataset.debateId)));
  }
}

function renderDebateView() {
  const d = state.activeDebate;
  if (!d) return;
  $("debate-title").textContent = d.title || "Conversation";
  $("debate-meta").textContent = `${String(d.mode || "debate").toUpperCase()} · ${d.status || "queued"}`;
  $("member-count").textContent = String(state.steps.length || state.pickerSelected.size || 0);
  updateControlsFromState();

  const q = ($("room-search-input")?.value || "").trim().toLowerCase();
  const visibleMsgs = state.messages.filter((m) =>
    !q || m.content.toLowerCase().includes(q) || m.agent_name.toLowerCase().includes(q)
  );
  const failedSteps = state.steps.filter((s) => s.status === "failed" || s.status === "unknown");

  const msgHtml = visibleMsgs
    .map(
      (m) => `<article class="msg">
      <div class="msg-head">
        <span class="msg-sender">${esc(m.agent_name)} <span class="muted">· ${esc(m.agent_role)}</span></span>
        <span class="msg-meta">${esc(m.model)} · ${esc(String(m.created_at || "").slice(11, 16))}</span>
      </div>
      ${m.reply_to_agent ? `<div class="msg-reply">↳ replying to ${esc(m.reply_to_agent)}</div>` : ""}
      <div class="msg-body">${renderMarkdown(m.content)}</div>
      <div class="msg-actions">
        <button type="button" class="btn-secondary sm" data-copy-msg="${esc(m.id)}">Copy</button>
      </div>
    </article>`
    )
    .join("");

  const errHtml = failedSteps
    .map(
      (s) => `<article class="msg failed">
      <div class="msg-head">
        <span class="msg-sender">${esc(s.agent_name)} · ${esc(s.status)}</span>
        <span class="msg-meta">${esc(s.error_code || "")} ${s.request_id ? `· ${esc(s.request_id)}` : ""}</span>
      </div>
      <p class="muted">${esc(s.error_message || "Step did not complete.")}</p>
      <div class="msg-actions">
        <button type="button" class="btn-secondary sm" data-retry-step="${esc(s.id)}" data-step-status="${esc(s.status)}">Retry step</button>
      </div>
    </article>`
    )
    .join("");

  $("messages-list").innerHTML =
    msgHtml + errHtml || `<div class="panel muted">${d.status === "running" ? "Waiting for model responses…" : "No messages yet."}</div>`;

  $("messages-list").querySelectorAll("[data-copy-msg]").forEach((b) =>
    b.addEventListener("click", () => {
      const m = state.messages.find((x) => x.id === b.dataset.copyMsg);
      if (m) { navigator.clipboard.writeText(m.content); toast("Copied message.", "success"); }
    })
  );
  $("messages-list").querySelectorAll("[data-retry-step]").forEach((b) =>
    b.addEventListener("click", () => retryStep(b.dataset.retryStep, b.dataset.stepStatus === "unknown"))
  );

  const fa = state.finalAnswer;
  const faBox = $("final-answer-box");
  if (!fa) {
    faBox.classList.add("hidden");
  } else {
    faBox.classList.remove("hidden");
    const exec = fa.executiveSummary || fa.executive_summary || "";
    const best = fa.bestSolution || fa.best_solution || "";
    const rec = fa.finalRecommendation || fa.final_recommendation || "";
    const lims = Array.isArray(fa.limitations) ? fa.limitations : JSON.parse(fa.limitations || "[]");
    faBox.innerHTML = `<div class="row between wrap">
        <h3>Final Answer ${fa.partial ? `<span class="muted">(Partial)</span>` : ""}</h3>
        <button type="button" class="btn-secondary sm" id="copy-final-btn">Copy</button>
      </div>
      <div class="msg-body mt">${renderMarkdown(`${exec}\n\n${best}\n\n${rec ? `**Recommendation:** ${rec}` : ""}`)}</div>
      ${lims.length ? `<div class="mt muted"><strong>Disclosures:</strong><ul>${lims.map((l) => `<li>${esc(l)}</li>`).join("")}</ul></div>` : ""}`;
    $("copy-final-btn")?.addEventListener("click", () => {
      navigator.clipboard.writeText(`${exec}\n\n${best}\n\n${rec}`);
      toast("Final answer copied.", "success");
    });
  }

  $("room-files-list").innerHTML = state.files.length
    ? state.files.map((f) => `<div class="file-row"><span>${esc(f.filename)}</span><span class="mono-muted">${Math.round((f.size_bytes || 0) / 1024)} KB</span></div>`).join("")
    : `<div class="muted">No files uploaded to this conversation yet.</div>`;
}

// OBSERVER-ONLY SSE connection (replays persisted events after Last-Event-ID; NEVER triggers inference).
function openObserverStream(debateId) {
  closeActiveStream();
  if (!state.user) return;
  const es = new EventSource(`/api/debates/${encodeURIComponent(debateId)}/stream?lastEventId=${state.lastEventId}`);
  state.stream = es;
  es.onmessage = (ev) => {
    try {
      const e = JSON.parse(ev.data);
      if (typeof e.eventId === "number") state.lastEventId = Math.max(state.lastEventId, e.eventId);
      if (e.type === "message" && e.message && !state.messages.some((m) => m.id === e.message.id)) {
        state.messages.push(e.message);
      } else if (e.type === "final_answer" && e.finalAnswer) {
        state.finalAnswer = e.finalAnswer;
      } else if (e.type === "status" && e.status && state.activeDebate) {
        state.activeDebate.status = e.status;
      } else if (e.type === "sync_complete") {
        es.close();
        state.stream = null;
      }
      renderDebateView();
    } catch {}
  };
  es.onerror = () => { es.close(); state.stream = null; };
}

async function openDebate(id) {
  closeActiveStream();
  setBanner("room-banner", "");
  state.lastEventId = 0;
  const r = await apiFetch(`/api/debates/${encodeURIComponent(id)}`);
  if (!r.ok) {
    const err = await r.json().catch(() => ({}));
    return toast(err.error || "Could not load conversation.", "error");
  }
  const d = await r.json();
  state.activeDebate = d.debate;
  state.messages = d.messages || [];
  state.finalAnswer = d.finalAnswer || null;
  state.runs = d.runs || [];
  state.activeRunId = state.runs[0]?.id || null;
  state.steps = d.steps || [];
  state.files = d.files || [];
  state.usage = d.usage || state.usage;
  const savedDraft = localStorage.getItem(`draft:${id}`) || "";
  $("followup-input").value = savedDraft;
  renderSidebarLists($("sidebar-search-input")?.value || "");
  renderDebateView();
  switchView("debate");
  openObserverStream(id);
}

async function runCommand(action, extra = {}) {
  const d = state.activeDebate;
  if (!d) return;
  setBanner("room-banner", "");
  const idem = `${action}:${crypto.randomUUID().slice(0, 12)}`;
  const r = await apiFetch(`/api/debates/${encodeURIComponent(d.id)}/command`, {
    method: "POST",
    headers: { "Idempotency-Key": idem },
    body: JSON.stringify({ action, runId: state.activeRunId, idempotencyKey: idem, ...extra }),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    setBanner("room-banner", `${data.error || "Action failed."} ${data.action || ""} ${data.requestId ? `(${data.requestId})` : ""}`, true);
    toast(data.error || "Action failed.", "error");
    return;
  }
  await openDebate(d.id);
  if (action === "save") toast("Report saved.", "success");
  if (action === "pause") toast("Paused.", "info");
  if (action === "stop") toast("Stopped.", "info");
  if (action === "synthesize_now") toast("Synthesized from existing answers.", "success");
  if (action === "rerun") toast("Started new child run.", "success");
}

async function retryStep(stepId, isUnknown) {
  if (isUnknown && !confirm("This step timed out with an unknown provider outcome. Retrying may duplicate usage. Continue?")) return;
  await runCommand("retry_step", { stepId, force: isUnknown });
}

async function startLocalChat(prompt) {
  const model = state.localModels[0];
  if (!model) {
    return setBanner("global-banner", "Local Ollama companion is offline or has no installed models (http://127.0.0.1:11434).", true);
  }
  state.activeDebate = { id: `local_${Date.now()}`, title: prompt.slice(0, 72), mode: "direct", status: "running" };
  state.messages = [];
  state.finalAnswer = null;
  state.steps = [];
  state.files = [];
  renderDebateView();
  switchView("debate");
  try {
    const r = await fetch("http://127.0.0.1:11434/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model, stream: false, messages: [{ role: "user", content: prompt }] }),
    });
    const d = await r.json();
    state.messages.push({
      id: `lm_${Date.now()}`,
      agent_name: model,
      agent_role: "Local Ollama",
      model,
      content: d.message?.content || "Empty response from local model.",
      created_at: new Date().toISOString(),
    });
    state.activeDebate.status = "completed";
  } catch {
    state.activeDebate.status = "failed";
    setBanner("room-banner", "Could not reach local Ollama companion at http://127.0.0.1:11434.", true);
  }
  renderDebateView();
}

async function startTask() {
  setBanner("global-banner", "");
  const raw = $("task-input").value.trim();
  const len = updateTaskCount();
  if (len < 3) return toast("Enter at least 3 characters.", "error");
  if (len > MAX_TASK_CHARS) return setBanner("global-banner", `Remove ${(len - MAX_TASK_CHARS).toLocaleString("en-US")} characters.`, true);

  if (state.localMode) return startLocalChat(raw);
  if (!state.user) return toast("Sign in with Google or switch to Local Mode.", "error");

  $("start-debate-btn").disabled = true;
  try {
    const res = await apiFetch("/api/debates", {
      method: "POST",
      headers: { "Idempotency-Key": `create:${crypto.randomUUID().slice(0, 12)}` },
      body: JSON.stringify({
        taskPrompt: raw,
        mode: $("mode-select").value,
        selectedModels: Array.from(state.pickerSelected),
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return setBanner("global-banner", `${data.error || "Could not start."} ${data.action || ""} ${data.requestId ? `(${data.requestId})` : ""}`, true);
    }
    state.activeDebate = data.debate;
    state.activeRunId = data.runId;
    state.messages = [];
    state.finalAnswer = null;
    renderDebateView();
    switchView("debate");
    await runCommand("start", { runId: data.runId });
    await loadSidebarData();
  } finally {
    $("start-debate-btn").disabled = false;
  }
}

async function loadUsage() {
  if (!state.user) {
    $("usage-cards").innerHTML = `<div class="panel muted">Sign in with Google to view your cloud usage ledger. Local Mode uses ₹0 offline inference.</div>`;
    return;
  }
  const r = await apiFetch("/api/usage");
  if (!r.ok) return toast("Could not load usage ledger.", "error");
  const { usage, reservations } = await r.json();
  state.usage = usage;
  $("usage-cards").innerHTML = `
    <div class="panel">
      <div class="muted">Your Personal Allowance (${esc(usage.user.measurementType)})</div>
      <div style="font-size:20px;font-weight:600;margin-top:4px">${formatMetric(usage.user.usedNeurons)} / ${formatMetric(usage.user.limitNeurons)} neurons</div>
      <div class="muted mt-xs">Reserved: ${formatMetric(usage.user.reservedNeurons)} · Input tok: ${formatMetric(usage.user.inputTokens)} · Output tok: ${formatMetric(usage.user.outputTokens)}</div>
    </div>
    <div class="panel">
      <div class="muted">Shared Account Allowance (${esc(usage.sharedAccount.measurementType)})</div>
      <div style="font-size:20px;font-weight:600;margin-top:4px">${formatMetric(usage.sharedAccount.usedNeurons)} / ${formatMetric(usage.sharedAccount.limitNeurons)} neurons</div>
      <div class="muted mt-xs">Reserved: ${formatMetric(usage.sharedAccount.reservedNeurons)} · Resets: ${esc(usage.resetAtUtc)}</div>
    </div>`;
  $("reservations-list").innerHTML = reservations.length
    ? `<table class="ledger-table"><thead><tr><th>Model</th><th>Status</th><th>Measurement</th><th>Reserved</th><th>Settled</th><th>In/Out Tok</th></tr></thead><tbody>${reservations
        .map(
          (x) => `<tr><td>${esc(String(x.model).split("/").pop())}</td><td>${esc(x.status)}</td><td>${esc(x.measurement_type)}</td><td>${formatMetric(x.reserved_neurons)}</td><td>${formatMetric(x.measured_neurons ?? x.settled_neurons)}</td><td>${formatMetric(x.input_tokens)}/${formatMetric(x.output_tokens)}</td></tr>`
        )
        .join("")}</tbody></table>`
    : `<div class="muted">No usage reservations recorded yet.</div>`;
}

function renderAccountsView() {
  const accounts = state.googleAccounts;
  $("external-providers-grid").innerHTML = PROMINENT_PROVIDERS.map((p) => {
    const acc = accounts.find((a) => a.id === state.providerChoices[p.id]);
    const link = state.user ? `/auth/google/link?provider=${p.id}` : "/auth/google/start";
    return `<article class="identity-card" data-provider-card="${p.id}">
      <div class="identity-row">
        <strong><span class="identity-mark" style="color:${p.color};background:${p.color}20">${p.short}</span>${esc(p.name)}</strong>
        <a href="${p.url}" target="_blank" rel="noopener noreferrer" class="muted">Open ↗</a>
      </div>
      <a href="${link}" class="identity-google">${acc ? "Change Google account" : "Continue with Google"}</a>
      <div class="identity-row">
        <span class="identity-mail">${esc(acc?.email || "No email selected")}</span>
        ${acc ? `<button type="button" class="btn-secondary sm" data-rm-prov="${p.id}">Remove</button>` : ""}
      </div>
      <div class="identity-row identity-bottom">
        ${accounts.length ? `<select class="select sm" data-prov-select="${p.id}" aria-label="Use saved email for ${esc(p.name)}"><option value="">Use saved email</option>${accounts.map((a) => `<option value="${esc(a.id)}">${esc(a.email)}</option>`).join("")}</select>` : `<span class="muted">Sign in first</span>`}
        <button type="button" class="btn-secondary sm" data-test-prov="${p.id}" ${acc ? "" : "disabled"}>Test link</button>
      </div>
    </article>`;
  }).join("");

  document.querySelectorAll("[data-prov-select]").forEach((s) =>
    s.addEventListener("change", () => saveProviderChoice(s.dataset.provSelect, s.value))
  );
  document.querySelectorAll("[data-rm-prov]").forEach((b) =>
    b.addEventListener("click", () => saveProviderChoice(b.dataset.rmProv, ""))
  );
  document.querySelectorAll("[data-test-prov]").forEach((b) =>
    b.addEventListener("click", async () => {
      const r = await apiFetch("/api/google-accounts");
      if (!r.ok) return toast("Could not verify link.", "error");
      const { choices } = await r.json();
      const ok = choices.some((c) => c.provider === b.dataset.testProv && c.account_id === state.providerChoices[b.dataset.testProv]);
      toast(ok ? "Google email preference verified." : "Preference changed; refresh.", ok ? "success" : "error");
    })
  );

  $("google-accounts-list").innerHTML = accounts.length
    ? accounts
        .map(
          (a) => `<article class="identity-card"><strong>${esc(a.name)} ${a.is_primary ? "(Primary)" : "(Linked)"}</strong><span class="identity-mail">${esc(a.email)}</span>${!a.is_primary ? `<button type="button" class="btn-secondary sm danger" data-unlink="${esc(a.id)}">Remove</button>` : ""}</article>`
        )
        .join("")
    : `<div class="panel muted">Sign in with Google to view linked accounts.</div>`;
  document.querySelectorAll("[data-unlink]").forEach((b) =>
    b.addEventListener("click", async () => {
      if (!confirm("Remove this linked Google identity?")) return;
      const r = await apiFetch(`/auth/google/unlink?accountId=${encodeURIComponent(b.dataset.unlink)}`, { method: "DELETE" });
      if (r.ok) { await loadGoogleData(); renderAccountsView(); toast("Removed linked account.", "success"); }
    })
  );

  $("cloud-models-list").innerHTML = state.models
    .map(
      (m) => `<article class="identity-card">
      <strong>${esc(m.name)}</strong>
      <span class="mono-muted">${esc(m.id)}</span>
      <span class="muted">${esc(m.capabilities.join(" · "))} · ${esc(m.availability)}</span>
      ${m.unavailableReason ? `<span class="muted">${esc(m.unavailableReason)}</span>` : ""}
    </article>`
    )
    .join("");
}

async function saveProviderChoice(provider, accountId) {
  const r = await apiFetch("/api/provider-choices", { method: "POST", body: JSON.stringify({ provider, accountId }) });
  if (!r.ok) return toast("Could not save preference.", "error");
  state.providerChoices[provider] = accountId;
  renderAccountsView();
  toast(accountId ? "Saved Google preference." : "Removed preference.", "success");
}

function renderPicker() {
  const q = ($("picker-search").value || "").toLowerCase();
  const filtered = state.models.filter((m) => !q || m.name.toLowerCase().includes(q) || m.capabilities.join(" ").toLowerCase().includes(q));
  $("picker-agents-list").innerHTML = filtered
    .map(
      (m) => `<label class="picker-item">
      <input type="checkbox" data-pick="${esc(m.id)}" ${state.pickerSelected.has(m.id) ? "checked" : ""} />
      <div><strong>${esc(m.name)}</strong><div class="muted">${esc(m.capabilities.join(" · "))}</div></div>
    </label>`
    )
    .join("");
  $("picker-agents-list").querySelectorAll("[data-pick]").forEach((cb) =>
    cb.addEventListener("change", () => {
      if (cb.checked) state.pickerSelected.add(cb.dataset.pick);
      else state.pickerSelected.delete(cb.dataset.pick);
      renderPicker();
    })
  );
  const sel = Array.from(state.pickerSelected).map((id) => state.models.find((m) => m.id === id)).filter(Boolean);
  $("picker-selected").innerHTML = sel.length
    ? sel.map((m) => `<div class="file-row"><span>${esc(m.name)}</span><button type="button" data-unpick="${esc(m.id)}">✕</button></div>`).join("")
    : `<div class="muted">No models selected yet.</div>`;
  $("picker-selected").querySelectorAll("[data-unpick]").forEach((b) =>
    b.addEventListener("click", () => { state.pickerSelected.delete(b.dataset.unpick); renderPicker(); })
  );
  const btn = $("picker-submit-btn");
  btn.disabled = sel.length === 0;
  btn.textContent = sel.length === 0 ? "Select at least 1 model" : sel.length === 1 ? "Start Direct Chat" : `Create Group (${sel.length} models)`;
}

async function loadGoogleData() {
  if (!state.user) return;
  const r = await apiFetch("/api/google-accounts");
  if (!r.ok) return;
  const d = await r.json();
  state.googleAccounts = d.accounts || [];
  state.providerChoices = Object.fromEntries((d.choices || []).map((c) => [c.provider, c.account_id]));
}

async function loadSidebarData() {
  if (!state.user) return;
  const [dr, tr] = await Promise.all([apiFetch("/api/debates"), apiFetch("/api/teams")]);
  if (dr.ok) state.debates = (await dr.json()).debates || [];
  if (tr.ok) state.teams = (await tr.json()).teams || [];
  renderSidebarLists($("sidebar-search-input")?.value || "");
}

async function probeLocalOllama() {
  try {
    const r = await fetch("http://127.0.0.1:11434/api/tags");
    if (!r.ok) return;
    const d = await r.json();
    state.localModels = (d.models || []).map((m) => m.name);
  } catch {
    state.localModels = [];
  }
}

async function init() {
  const params = new URLSearchParams(location.search);
  if (params.get("auth_error")) {
    setBanner("auth-error", `Google sign-in could not complete (${params.get("auth_error")}).`, true);
  }
  try {
    const status = await fetch("/api/status").then((r) => r.json());
    state.models = status.models || [];
    const me = await fetch("/api/auth/me").then((r) => r.json());
    if (me.authenticated) {
      state.user = me.user;
      state.csrfToken = me.csrfToken || "";
      state.usage = me.usage;
      $("user-name").textContent = me.user.name;
      $("user-email").textContent = me.user.email;
      if (me.user.avatarUrl) {
        $("user-avatar-img").src = me.user.avatarUrl;
        $("user-avatar-img").classList.remove("hidden");
        $("user-avatar").classList.add("hidden");
      } else {
        $("user-avatar").textContent = (me.user.name || "U").slice(0, 1).toUpperCase();
      }
      $("auth-screen").classList.add("hidden");
      $("workspace").classList.remove("hidden");
      await Promise.all([loadGoogleData(), loadSidebarData()]);
    }
  } catch {
    setBanner("auth-error", "Could not reach Council AI server. You can still use Local Mode.", true);
  }
  bindEvents();
}

function bindEvents() {
  $("open-local-mode-btn")?.addEventListener("click", async () => {
    clearPerUserState();
    state.localMode = true;
    $("runtime-label").textContent = "Local Mode (Offline)";
    $("user-name").textContent = "Local Mode";
    $("user-email").textContent = "Offline companion";
    $("auth-screen").classList.add("hidden");
    $("workspace").classList.remove("hidden");
    await probeLocalOllama();
    if (!state.localModels.length) {
      setBanner("global-banner", "Local Ollama companion not detected at http://127.0.0.1:11434. Start Ollama to chat offline.", false);
    }
  });

  $("task-input")?.addEventListener("input", updateTaskCount);
  updateTaskCount();
  $("start-debate-btn")?.addEventListener("click", startTask);
  $("sidebar-search-input")?.addEventListener("input", (e) => renderSidebarLists(e.target.value));
  $("room-search-input")?.addEventListener("input", renderDebateView);

  document.querySelectorAll(".nav-item[data-view]").forEach((b) => b.addEventListener("click", () => switchView(b.dataset.view)));
  document.querySelectorAll(".starter-card").forEach((c) =>
    c.addEventListener("click", () => { $("task-input").value = c.dataset.prompt; updateTaskCount(); $("task-input").focus(); })
  );

  // Room tabs
  document.querySelectorAll("[data-room-tab]").forEach((b) =>
    b.addEventListener("click", () => {
      document.querySelectorAll("[data-room-tab]").forEach((x) => x.classList.remove("active"));
      b.classList.add("active");
      $("room-tab-chat").classList.toggle("hidden", b.dataset.roomTab !== "chat");
      $("room-tab-files").classList.toggle("hidden", b.dataset.roomTab !== "files");
    })
  );

  // Room dropdown menu
  const menuBtn = $("room-menu-btn");
  const menu = $("room-menu");
  menuBtn?.addEventListener("click", () => {
    const open = menu.classList.toggle("hidden");
    menuBtn.setAttribute("aria-expanded", String(!open));
  });
  document.addEventListener("click", (e) => {
    if (menu && !menu.contains(e.target) && e.target !== menuBtn) {
      menu.classList.add("hidden");
      menuBtn?.setAttribute("aria-expanded", "false");
    }
  });

  $("cmd-pause")?.addEventListener("click", () => { menu.classList.add("hidden"); runCommand("pause"); });
  $("cmd-resume")?.addEventListener("click", () => { menu.classList.add("hidden"); runCommand("resume"); });
  $("cmd-stop")?.addEventListener("click", () => { menu.classList.add("hidden"); runCommand("stop"); });
  $("cmd-synthesize")?.addEventListener("click", () => { menu.classList.add("hidden"); runCommand("synthesize_now"); });
  $("cmd-rerun")?.addEventListener("click", () => { menu.classList.add("hidden"); runCommand("rerun"); });
  $("cmd-save")?.addEventListener("click", () => { menu.classList.add("hidden"); runCommand("save"); });
  $("cmd-export-md")?.addEventListener("click", () => {
    menu.classList.add("hidden");
    const md = state.messages.map((m) => `### ${m.agent_name} (${m.model})\n\n${m.content}`).join("\n\n---\n\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([md], { type: "text/markdown" }));
    a.download = `council-ai-${state.activeDebate?.id || "export"}.md`;
    a.click();
  });

  // Follow-up composer with @mention autocomplete & Shift+Enter
  const fi = $("followup-input");
  const mm = $("mention-menu");
  fi?.addEventListener("input", () => {
    if (state.activeDebate?.id) localStorage.setItem(`draft:${state.activeDebate.id}`, fi.value);
    const m = fi.value.match(/@([a-z0-9_-]*)$/i);
    if (!m) { mm.classList.add("hidden"); return; }
    const term = m[1].toLowerCase();
    const opts = [{ id: "all", label: "@all — Everyone" }, ...state.models.map((x) => ({ id: x.name.toLowerCase().replace(/\s+/g, "-"), label: `@${x.name}` }))].filter((o) => o.label.toLowerCase().includes(term));
    if (!opts.length) { mm.classList.add("hidden"); return; }
    mm.innerHTML = opts.map((o) => `<button type="button" class="mention-item" data-ins="${esc(o.label.split(" ")[0])}">${esc(o.label)}</button>`).join("");
    mm.classList.remove("hidden");
    mm.querySelectorAll("[data-ins]").forEach((b) =>
      b.addEventListener("click", () => {
        fi.value = fi.value.replace(/@[a-z0-9_-]*$/i, `${b.dataset.ins} `);
        mm.classList.add("hidden");
        fi.focus();
      })
    );
  });
  fi?.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      $("followup-form").requestSubmit();
    }
  });
  $("followup-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const val = fi.value.trim();
    if (!val || !state.activeDebate) return;
    fi.value = "";
    localStorage.removeItem(`draft:${state.activeDebate.id}`);
    await runCommand("add_instruction", { instruction: val });
    await runCommand("rerun");
  });
  $("followup-stop-btn")?.addEventListener("click", () => runCommand("stop"));

  // File upload in room
  $("room-upload-btn")?.addEventListener("click", () => $("room-file-input").click());
  $("room-file-input")?.addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    if (!file || !state.activeDebate || !state.user) return;
    const text = await file.text();
    const r = await apiFetch(`/api/debates/${encodeURIComponent(state.activeDebate.id)}/files`, {
      method: "POST",
      body: JSON.stringify({ filename: file.name, mimeType: file.type || "text/plain", content: text }),
    });
    if (r.ok) { toast("File uploaded.", "success"); await openDebate(state.activeDebate.id); }
    else toast("Could not upload file.", "error");
    e.target.value = "";
  });

  // Home attachment
  $("attach-file-btn")?.addEventListener("click", () => $("file-input").click());
  $("file-input")?.addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    state.attachments.push({ name: file.name, text: await file.text() });
    const bar = $("attached-files-bar");
    bar.classList.remove("hidden");
    bar.innerHTML = state.attachments.map((f, i) => `<span class="chip">${esc(f.name)} <button type="button" data-rm-f="${i}">✕</button></span>`).join("");
    bar.querySelectorAll("[data-rm-f]").forEach((b) =>
      b.addEventListener("click", () => { state.attachments.splice(Number(b.dataset.rmF), 1); if (!state.attachments.length) bar.classList.add("hidden"); })
    );
    e.target.value = "";
  });

  // Two-column team picker modal
  const openPicker = () => {
    state.pickerReturnFocus = document.activeElement;
    $("picker-modal").classList.remove("hidden");
    renderPicker();
    $("picker-search").focus();
  };
  const closePicker = () => {
    $("picker-modal").classList.add("hidden");
    state.pickerReturnFocus?.focus?.();
  };
  $("open-picker-btn")?.addEventListener("click", openPicker);
  $("close-picker-btn")?.addEventListener("click", closePicker);
  $("picker-search")?.addEventListener("input", renderPicker);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !$("picker-modal").classList.contains("hidden")) closePicker();
    if (e.key === "Escape" && !$("member-drawer").classList.contains("hidden")) $("member-drawer").classList.add("hidden");
  });
  $("picker-submit-btn")?.addEventListener("click", async () => {
    const members = Array.from(state.pickerSelected);
    if (!members.length) return;
    const mode = members.length === 1 ? "direct" : "group";
    $("mode-select").value = mode;
    if (state.user) {
      const r = await apiFetch("/api/teams", {
        method: "POST",
        body: JSON.stringify({ name: $("picker-group-name").value.trim() || undefined, members }),
      });
      if (r.ok) { await loadSidebarData(); toast(mode === "direct" ? "Direct chat ready." : "Group created.", "success"); }
    }
    closePicker();
    switchView("home");
    $("task-input").focus();
  });

  // Member drawer
  $("open-members-btn")?.addEventListener("click", () => {
    $("drawer-name").value = state.activeDebate?.title || "";
    $("drawer-members").innerHTML = state.models
      .map((m) => `<label class="picker-item"><input type="checkbox" data-dr-m="${esc(m.id)}" ${state.pickerSelected.has(m.id) ? "checked" : ""} /><span>${esc(m.name)}</span></label>`)
      .join("");
    $("member-drawer").classList.remove("hidden");
  });
  $("close-drawer-btn")?.addEventListener("click", () => $("member-drawer").classList.add("hidden"));
  $("drawer-save-btn")?.addEventListener("click", () => {
    const next = new Set();
    document.querySelectorAll("[data-dr-m]:checked").forEach((c) => next.add(c.dataset.drM));
    state.pickerSelected = next;
    $("member-drawer").classList.add("hidden");
    toast("Membership updated for future turns.", "success");
  });

  // Auth / Logout / Cross-tab sync
  $("logout-btn")?.addEventListener("click", async () => {
    if (state.user) await apiFetch("/api/auth/logout", { method: "POST" });
    localStorage.setItem("council_auth_event", `logout:${Date.now()}`);
    clearPerUserState();
    location.reload();
  });
  $("delete-account-btn")?.addEventListener("click", async () => {
    if (!confirm("Delete your Council AI account and all saved data?")) return;
    const r = await apiFetch("/api/auth/account", { method: "DELETE" });
    if (r.ok) { clearPerUserState(); location.reload(); }
  });
  window.addEventListener("storage", (e) => {
    if (e.key === "council_auth_event") {
      clearPerUserState();
      location.reload();
    }
  });

  // Theme & mobile sidebar
  $("theme-toggle-btn")?.addEventListener("click", () => {
    const next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
  });
  ["open-sidebar-btn-home", "open-sidebar-btn-accounts", "open-sidebar-btn-usage", "open-sidebar-btn-settings"].forEach((id) =>
    $(id)?.addEventListener("click", () => {
      $("left-sidebar").classList.add("open");
      $("sidebar-backdrop").classList.remove("hidden");
    })
  );
  $("close-sidebar-btn")?.addEventListener("click", () => { $("left-sidebar").classList.remove("open"); $("sidebar-backdrop").classList.add("hidden"); });
  $("sidebar-backdrop")?.addEventListener("click", () => { $("left-sidebar").classList.remove("open"); $("sidebar-backdrop").classList.add("hidden"); });
  $("mobile-back-btn")?.addEventListener("click", () => { closeActiveStream(); switchView("home"); });
  $("refresh-usage-btn")?.addEventListener("click", loadUsage);
}

if (typeof document !== "undefined") init();
