// The assistant's main-process half. The page (app/agent/) runs the conversation and the tools
// (they drive the app itself); this side talks to the model, wherever it runs:
//   - Ollama on this computer (a Qwen picked for the GPU, or any model already pulled),
//   - Claude (Anthropic SDK), ChatGPT (OpenAI), Gemini (its OpenAI-compatible endpoint),
//   - any OpenAI-compatible server (LM Studio, vLLM, OpenRouter...).
// API keys never reach the page: they're kept here, encrypted with the OS keychain (safeStorage).
// It also serves the MCP bridge: /agent/tools and /agent/call on the app's loopback server, behind
// a per-install token, for synthforge-mcp.cjs (so Claude Desktop, Claude Code or any MCP client
// can drive SynthForge too).
const { app, ipcMain, safeStorage, BrowserWindow } = require("electron");
const { execFile, spawn } = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const file = (n) => path.join(app.getPath("userData"), n);
const readJson = (n, d) => { try { return JSON.parse(fs.readFileSync(file(n), "utf8")); } catch { return d; } };
const writeJson = (n, v) => { fs.mkdirSync(path.dirname(file(n)), { recursive: true }); fs.writeFileSync(file(n), JSON.stringify(v, null, 2)); };

// ---------------------------------------------------------------- settings and keys
const PROVIDERS = {
  ollama: { name: "Ollama (on this computer)", base: "http://127.0.0.1:11434" },
  anthropic: { name: "Claude (Anthropic)", model: "claude-opus-5-5" },
  openai: { name: "ChatGPT (OpenAI)", base: "https://api.openai.com/v1" },
  gemini: { name: "Gemini (Google)", base: "https://generativelanguage.googleapis.com/v1beta/openai" },
  compat: { name: "OpenAI-compatible server", base: "http://127.0.0.1:1234/v1" },
};
function config() {
  const c = readJson("agent.json", {});
  return { provider: c.provider || "ollama", models: c.models || {}, bases: c.bases || {}, keys: c.keys || {} };
}
const key = (c, p) => {
  const k = c.keys[p]; if (!k) return "";
  try { return safeStorage.isEncryptionAvailable() && k.enc ? safeStorage.decryptString(Buffer.from(k.enc, "base64")) : k.plain || ""; } catch { return ""; }
};
const seal = (v) => safeStorage.isEncryptionAvailable() ? { enc: safeStorage.encryptString(v).toString("base64") } : { plain: v };
const baseOf = (c, p) => (c.bases[p] || PROVIDERS[p].base || "").replace(/\/+$/, "");
// what the page may see: never the keys, only whether there is one (and its last 4)
function publicConfig() {
  const c = config();
  const out = { provider: c.provider, models: c.models, bases: {}, keys: {}, providers: {} };
  for (const p of Object.keys(PROVIDERS)) {
    out.providers[p] = PROVIDERS[p].name;
    out.bases[p] = baseOf(c, p);
    const k = key(c, p); out.keys[p] = k ? "…" + k.slice(-4) : "";
  }
  return out;
}
function setConfig(patch) {
  const c = config();
  if (patch.provider && PROVIDERS[patch.provider]) c.provider = patch.provider;
  if (patch.model && PROVIDERS[patch.model.provider]) c.models[patch.model.provider] = String(patch.model.id || "").slice(0, 200);
  if (patch.base && PROVIDERS[patch.base.provider]) {
    const u = String(patch.base.url || "").trim();
    if (u && !/^https?:\/\//.test(u)) throw new Error("The server address must start with http:// or https://");
    c.bases[patch.base.provider] = u;
  }
  if (patch.key && PROVIDERS[patch.key.provider]) {
    const v = String(patch.key.value || "").trim();
    if (v) c.keys[patch.key.provider] = seal(v); else delete c.keys[patch.key.provider];
  }
  writeJson("agent.json", c);
  return publicConfig();
}

// ---------------------------------------------------------------- the GPU, and which Qwen fits it
const run = (cmd, args, timeout = 6000) => new Promise((ok) => execFile(cmd, args, { windowsHide: true, timeout }, (err, out) => ok(err ? "" : String(out))));
async function gpu() {
  const ram = Math.round(os.totalmem() / 2 ** 30);
  // NVIDIA: the driver's own tool knows the real VRAM
  const smi = await run("nvidia-smi", ["--query-gpu=name,memory.total", "--format=csv,noheader,nounits"]);
  const best = smi.split(/\r?\n/).map((l) => l.split(",").map((s) => s.trim())).filter((r) => r[0] && +r[1])
    .map(([name, mb]) => ({ name, vram: +mb / 1024, vendor: "nvidia" })).sort((a, b) => b.vram - a.vram)[0];
  if (best) return { ...best, ram };
  if (process.platform === "darwin") return { name: "Apple silicon (shared memory)", vram: ram * 0.65, vendor: "apple", ram };
  if (process.platform === "win32") {
    // AMD / Intel: the display driver's registry entry has the full size (WMI caps it at 4 GB)
    const ps = `$k='HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}';`
      + `Get-ChildItem $k -ErrorAction SilentlyContinue | ForEach-Object { $p = Get-ItemProperty $_.PSPath -ErrorAction SilentlyContinue;`
      + ` if ($p.DriverDesc) { '{0}|{1}' -f $p.DriverDesc, $p.'HardwareInformation.qwMemorySize' } }`;
    const rows = (await run("powershell", ["-NoProfile", "-NonInteractive", "-Command", ps], 10000)).split(/\r?\n/)
      .map((l) => l.trim().split("|")).filter((r) => r[0]).map(([name, b]) => ({ name, vram: (+b || 0) / 2 ** 30, vendor: /amd|radeon/i.test(name) ? "amd" : /intel/i.test(name) ? "intel" : "other" }))
      .sort((a, b) => b.vram - a.vram);
    if (rows[0]) return { ...rows[0], ram };
  }
  return { name: "no dedicated GPU found", vram: 0, vendor: "none", ram };
}
// Qwen models with tool calling in Ollama's library (download sizes, q4): the biggest that fits
// with room left for the conversation. A GPU too small for any: the CPU with system memory.
const QWEN = [
  { id: "qwen3.8:27b", size: 18, need: 22 },
  { id: "qwen3.5:9b", size: 6.6, need: 9 },
  { id: "qwen3.5:4b", size: 3.3, need: 5 },
  { id: "qwen3.5:2b", size: 2.7, need: 3.5 },
  { id: "qwen3.5:0.8b", size: 1.2, need: 0 },
];
function recommend(g) {
  const gpuPick = g.vram >= 3.5 && QWEN.find((q) => q.need && g.vram >= q.need);
  if (gpuPick) return { ...gpuPick, why: `fits in ${g.name}'s ${g.vram.toFixed(0)} GB with room to spare` };
  const cpu = g.ram >= 24 ? QWEN[2] : g.ram >= 12 ? QWEN[3] : QWEN[4];
  return { ...cpu, why: `runs on the CPU (${g.vram ? g.name + " is too small" : "no dedicated GPU"}): slower, but it works` };
}

// ---------------------------------------------------------------- Ollama
function ollamaExe() {
  const c = [path.join(process.env.LOCALAPPDATA || "", "Programs", "Ollama", "ollama.exe"), "/usr/local/bin/ollama", "/opt/homebrew/bin/ollama", "/usr/bin/ollama",
    "/Applications/Ollama.app/Contents/Resources/ollama"];
  return c.find((p) => p && fs.existsSync(p)) || null;
}
async function ollamaStatus() {
  const base = baseOf(config(), "ollama");
  try {
    const v = await (await fetch(base + "/api/version", { signal: AbortSignal.timeout(2000) })).json();
    const tags = await (await fetch(base + "/api/tags", { signal: AbortSignal.timeout(4000) })).json();
    // only models that can call tools can drive the app (not embedding or base models)
    const models = (tags.models || []).filter((m) => !m.capabilities || m.capabilities.includes("tools"))
      .map((m) => ({ id: m.name, size: m.size, family: m.details?.family, params: m.details?.parameter_size }));
    return { installed: true, running: true, version: v.version, models, base };
  } catch {
    const exe = ollamaExe() || (await run(process.platform === "win32" ? "where" : "which", ["ollama"])).split(/\r?\n/)[0].trim() || null;
    return { installed: !!exe, running: false, exe, models: [], base };
  }
}
async function ollamaStart() {
  const s = await ollamaStatus();
  if (s.running) return s;
  if (!s.exe) return { ...s, error: "Ollama isn't installed" };
  spawn(s.exe, ["serve"], { detached: true, stdio: "ignore", windowsHide: true }).unref();
  for (let i = 0; i < 30; i++) { await new Promise((r) => setTimeout(r, 500)); const t = await ollamaStatus(); if (t.running) return t; }
  return { ...(await ollamaStatus()), error: "Ollama didn't start" };
}
const pulls = new Map();
async function ollamaPull(wc, model) {
  if (!/^[\w.\-/:]+$/.test(model)) return { ok: false, error: "bad model name" };
  if (pulls.has(model)) return { ok: false, error: "already downloading" };
  const ctl = new AbortController(); pulls.set(model, ctl);
  const send = (m) => { if (!wc.isDestroyed()) wc.send("agent-pull", { model, ...m }); };
  try {
    const r = await fetch(baseOf(config(), "ollama") + "/api/pull", { method: "POST", body: JSON.stringify({ model, stream: true }), signal: ctl.signal });
    if (!r.ok) throw new Error("Ollama said " + r.status);
    const dec = new TextDecoder(); let buf = "";
    for await (const chunk of r.body) {
      buf += dec.decode(chunk, { stream: true });
      let i; while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
        if (!line) continue;
        const m = JSON.parse(line);
        if (m.error) throw new Error(m.error);
        send({ status: m.status, completed: m.completed, total: m.total });
      }
    }
    send({ status: "success", done: true });
    return { ok: true };
  } catch (e) {
    send({ status: ctl.signal.aborted ? "cancelled" : "error", error: e.message, done: true });
    return { ok: false, error: ctl.signal.aborted ? "cancelled" : e.message };
  } finally { pulls.delete(model); }
}

// ---------------------------------------------------------------- models each provider offers
async function listModels(p) {
  const c = config();
  if (p === "ollama") return (await ollamaStatus()).models.map((m) => m.id);
  const k = key(c, p);
  if (p === "anthropic") {
    if (!k) return ["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5"];
    const out = [];
    for await (const m of anthropic(k).models.list()) out.push(m.id);
    return out;
  }
  if (!k && p !== "compat") return [];
  const r = await fetch(baseOf(c, p) + "/models", { headers: k ? { Authorization: "Bearer " + k } : {}, signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error(`${PROVIDERS[p].name} said ${r.status}`);
  const j = await r.json();
  return (j.data || j.models || []).map((m) => String(m.id || m.name).replace(/^models\//, "")).sort();
}

// ---------------------------------------------------------------- one model turn
// The page sends the conversation in one neutral shape:
//   { role: "user", text } | { role: "assistant", text, calls: [{id, name, args}], raw? } | { role: "tool", id, name, result }
// and gets back { text, calls, raw, stop }. `raw` keeps a provider's own message (Claude's
// thinking blocks must go back exactly as they came).
let Anthropic = null;
const anthropic = (k) => { Anthropic ||= require("@anthropic-ai/sdk").default; return new Anthropic({ apiKey: k }); };

async function chat({ system, messages, tools }, signal) {
  const c = config(), p = c.provider, model = c.models[p] || PROVIDERS[p].model;
  if (!model) throw new Error(`Pick a model for ${PROVIDERS[p].name} in the assistant's settings.`);
  if (p === "anthropic") return chatAnthropic(c, model, { system, messages, tools }, signal);
  if (p === "ollama") return chatOllama(c, model, { system, messages, tools }, signal);
  return chatOpenAI(c, p, model, { system, messages, tools }, signal);
}

async function chatAnthropic(c, model, { system, messages, tools }, signal) {
  const k = key(c, "anthropic");
  if (!k) throw new Error("Add your Anthropic API key in the assistant's settings.");
  const msgs = [];
  for (const m of messages) {
    if (m.role === "user") msgs.push({ role: "user", content: m.text });
    else if (m.role === "assistant") {
      const content = m.raw?.provider === "anthropic" ? m.raw.content
        : [...(m.text ? [{ type: "text", text: m.text }] : []), ...(m.calls || []).map((t) => ({ type: "tool_use", id: t.id, name: t.name, input: t.args }))];
      msgs.push({ role: "assistant", content });
    } else if (m.role === "tool") {
      const block = { type: "tool_result", tool_use_id: m.id, content: JSON.stringify(m.result), ...(m.error ? { is_error: true } : {}) };
      const last = msgs[msgs.length - 1];
      if (last?.role === "user" && Array.isArray(last.content) && last.content[0]?.type === "tool_result") last.content.push(block); // all results of one turn in one message
      else msgs.push({ role: "user", content: [block] });
    }
  }
  const params = {
    model, max_tokens: 16000, system, messages: msgs,
    tools: tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.parameters })),
  };
  const client = anthropic(k);
  // the current Opus / Sonnet: a declined request is retried on a fallback model by the API itself
  const fallback = /^claude-(opus-5-5|sonnet-5-5|opus-5|fable-5)/.test(model);
  const r = fallback
    ? await client.beta.messages.create({ ...params, betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" }, { signal })
    : await client.messages.create(params, { signal });
  if (r.stop_reason === "refusal") return { text: "Claude declined that request." + (r.stop_details?.explanation ? " " + r.stop_details.explanation : ""), calls: [], stop: "refusal" };
  const text = r.content.filter((b) => b.type === "text").map((b) => b.text).join("\n").trim();
  const calls = r.content.filter((b) => b.type === "tool_use").map((b) => ({ id: b.id, name: b.name, args: b.input || {} }));
  return { text, calls, stop: r.stop_reason, raw: { provider: "anthropic", content: r.content } };
}

async function chatOllama(c, model, { system, messages, tools }, signal) {
  const msgs = [{ role: "system", content: system }];
  for (const m of messages) {
    if (m.role === "user") msgs.push({ role: "user", content: m.text });
    else if (m.role === "assistant") msgs.push({ role: "assistant", content: m.text || "", ...(m.calls?.length ? { tool_calls: m.calls.map((t) => ({ function: { name: t.name, arguments: t.args } })) } : {}) });
    else if (m.role === "tool") msgs.push({ role: "tool", content: JSON.stringify(m.result), tool_name: m.name });
  }
  const r = await fetch(baseOf(c, "ollama") + "/api/chat", {
    method: "POST", signal,
    body: JSON.stringify({ model, messages: msgs, stream: false, think: false, options: { num_ctx: 16384 },
      tools: tools.map((t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.parameters } })) }),
  });
  if (!r.ok) throw new Error(`Ollama: ${(await r.text()).slice(0, 300)}`);
  const j = await r.json(), m = j.message || {};
  const calls = (m.tool_calls || []).map((t, i) => ({ id: "c" + Date.now() + i, name: t.function.name,
    args: typeof t.function.arguments === "string" ? JSON.parse(t.function.arguments || "{}") : t.function.arguments || {} }));
  return { text: (m.content || "").replace(/<think>[\s\S]*?<\/think>/g, "").trim(), calls, stop: j.done_reason };
}

// Gemini's schema subset: no additionalProperties, and every object lists its properties
const plain = (v) => {
  if (Array.isArray(v)) return v.map(plain);
  if (!v || typeof v !== "object") return v;
  const o = {};
  for (const [k, x] of Object.entries(v)) if (k !== "additionalProperties") o[k] = plain(x);
  if (o.type === "object" && !o.properties) { o.type = "string"; o.description = (o.description || "") + " (as JSON text)"; }
  return o;
};
async function chatOpenAI(c, p, model, { system, messages, tools }, signal) {
  const k = key(c, p);
  if (!k && p !== "compat") throw new Error(`Add your ${PROVIDERS[p].name} API key in the assistant's settings.`);
  const msgs = [{ role: "system", content: system }];
  for (const m of messages) {
    if (m.role === "user") msgs.push({ role: "user", content: m.text });
    else if (m.role === "assistant") msgs.push({ role: "assistant", content: m.text || null,
      ...(m.calls?.length ? { tool_calls: m.calls.map((t) => ({ id: t.id, type: "function", function: { name: t.name, arguments: JSON.stringify(t.args) } })) } : {}) });
    else if (m.role === "tool") msgs.push({ role: "tool", tool_call_id: m.id, content: JSON.stringify(m.result) });
  }
  const r = await fetch(baseOf(c, p) + "/chat/completions", {
    method: "POST", signal,
    headers: { "Content-Type": "application/json", ...(k ? { Authorization: "Bearer " + k } : {}) },
    body: JSON.stringify({ model, messages: msgs, tools: tools.map((t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: p === "gemini" ? plain(t.parameters) : t.parameters } })) }),
  });
  if (!r.ok) throw new Error(`${PROVIDERS[p].name}: ${(await r.text()).slice(0, 300)}`);
  const j = await r.json(), m = j.choices?.[0]?.message || {};
  const calls = (m.tool_calls || []).map((t) => {
    let args = {}; try { args = JSON.parse(t.function.arguments || "{}"); } catch { /* left empty: the tool says what's missing */ }
    return { id: t.id, name: t.function.name, args };
  });
  return { text: (m.content || "").trim(), calls, stop: j.choices?.[0]?.finish_reason };
}

// ---------------------------------------------------------------- the MCP bridge
// synthforge-mcp.cjs finds the app through agent-endpoint.json (port + token) and calls these.
// The token keeps web pages (which can reach 127.0.0.1 too) from driving the app.
let token = null, port = 0;
function endpoint(p) {
  port = p;
  const t = readJson("agent-token.json", null);
  token = t?.token || crypto.randomBytes(24).toString("hex");
  if (!t) writeJson("agent-token.json", { token });
  writeJson("agent-endpoint.json", { port, token, pid: process.pid }); // (test runs have their own data folder)
}
const mainWin = () => BrowserWindow.getAllWindows().find((w) => w.getTitle() === "SynthForge") || BrowserWindow.getAllWindows()[0];
const inPage = async (expr) => { const w = mainWin(); if (!w) throw new Error("SynthForge's window isn't open"); return w.webContents.executeJavaScript(expr, true); };
// returns true when it answered the request
async function serveBridge(req, res, url) {
  if (url.pathname !== "/agent/tools" && url.pathname !== "/agent/call") return false;
  const auth = req.headers.authorization || "";
  const ok = token && auth.length === 7 + token.length && crypto.timingSafeEqual(Buffer.from(auth), Buffer.from("Bearer " + token));
  if (!ok || req.headers.origin) { res.writeHead(403).end(); return true; }
  const reply = (code, v) => { res.writeHead(code, { "Content-Type": "application/json" }); res.end(JSON.stringify(v)); };
  try {
    if (url.pathname === "/agent/tools" && req.method === "GET") return reply(200, await inPage("window.fwsynthAgent.tools()")), true;
    if (url.pathname === "/agent/call" && req.method === "POST") {
      let body = ""; for await (const c of req) { body += c; if (body.length > 1e6) throw new Error("too big"); }
      const { name, args } = JSON.parse(body || "{}");
      return reply(200, await inPage(`window.fwsynthAgent.call(${JSON.stringify(String(name))}, ${JSON.stringify(args || {})}, "mcp")`)), true;
    }
    reply(404, { error: "not found" });
  } catch (e) { reply(500, { error: e.message }); }
  return true;
}
// what to paste into an MCP client's config: this app's own executable runs the bridge script as Node
function mcpConfig() {
  const script = app.isPackaged ? path.join(process.resourcesPath, "mcp", "synthforge-mcp.cjs") : path.join(__dirname, "..", "mcp", "synthforge-mcp.cjs");
  const server = { command: process.execPath, args: [script], env: { ELECTRON_RUN_AS_NODE: "1" } };
  return { server, json: JSON.stringify({ mcpServers: { synthforge: server } }, null, 2),
    claudeCode: `claude mcp add synthforge --env ELECTRON_RUN_AS_NODE=1 -- "${process.execPath}" "${script}"` };
}

// ---------------------------------------------------------------- wiring
const running = new Map();
function init() {
  ipcMain.handle("agent-config", () => publicConfig());
  ipcMain.handle("agent-set", (_e, patch) => { try { return { ok: true, config: setConfig(patch || {}) }; } catch (e) { return { ok: false, error: e.message }; } });
  ipcMain.handle("agent-models", async (_e, p) => { try { return { ok: true, models: await listModels(p) }; } catch (e) { return { ok: false, error: e.message, models: [] }; } });
  ipcMain.handle("agent-gpu", async () => { const g = await gpu(); return { gpu: g, pick: recommend(g), all: QWEN }; });
  ipcMain.handle("agent-ollama", () => ollamaStatus());
  ipcMain.handle("agent-ollama-start", () => ollamaStart());
  ipcMain.handle("agent-pull", (e, model) => ollamaPull(e.sender, String(model)));
  ipcMain.handle("agent-pull-cancel", (_e, model) => { pulls.get(String(model))?.abort(); return true; });
  ipcMain.handle("agent-mcp", () => mcpConfig());
  ipcMain.handle("agent-chat", async (_e, id, req) => {
    const ctl = new AbortController(); running.set(id, ctl);
    try { return { ok: true, ...(await chat(req, ctl.signal)) }; }
    catch (e) { return { ok: false, error: ctl.signal.aborted ? "stopped" : e.message || String(e) }; }
    finally { running.delete(id); }
  });
  ipcMain.handle("agent-stop", (_e, id) => { running.get(id)?.abort(); return true; });
}

module.exports = { init, endpoint, serveBridge, recommend, QWEN };
