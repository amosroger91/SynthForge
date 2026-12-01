#!/usr/bin/env node
// SynthForge as an MCP server (stdio), for Claude Desktop, Claude Code or any MCP client.
// It forwards to the running app: the app writes its loopback port and a per-install token to
// agent-endpoint.json in its data folder, and serves the same tools the in-app assistant uses.
// Run it with Node, or with SynthForge's own executable and ELECTRON_RUN_AS_NODE=1 (the app's
// assistant panel has a "Copy MCP config" button that writes that out).
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const http = require("node:http");

const dataDir = () => process.env.SYNTHFORGE_DATA || (process.platform === "win32" ? path.join(process.env.APPDATA || path.join(os.homedir(), "AppData", "Roaming"), "fwsynth")
  : process.platform === "darwin" ? path.join(os.homedir(), "Library", "Application Support", "fwsynth") : path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config"), "fwsynth"));
const endpoint = () => { try { return JSON.parse(fs.readFileSync(path.join(dataDir(), "agent-endpoint.json"), "utf8")); } catch { return null; } };

function request(method, p, body) {
  const ep = endpoint();
  if (!ep) return Promise.reject(new Error("SynthForge isn't running (start the app first)."));
  return new Promise((ok, no) => {
    const data = body ? JSON.stringify(body) : null;
    const r = http.request({ host: "127.0.0.1", port: ep.port, path: p, method, timeout: 120000,
      headers: { Authorization: "Bearer " + ep.token, ...(data ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(data) } : {}) } }, (res) => {
      let s = ""; res.setEncoding("utf8"); res.on("data", (c) => { s += c; });
      res.on("end", () => { try { const j = JSON.parse(s || "{}"); res.statusCode === 200 ? ok(j) : no(new Error(j.error || "SynthForge said " + res.statusCode)); } catch { no(new Error("SynthForge said " + res.statusCode)); } });
    });
    r.on("error", () => no(new Error("SynthForge isn't running (start the app first).")));
    r.on("timeout", () => r.destroy(new Error("SynthForge didn't answer in time.")));
    if (data) r.write(data);
    r.end();
  });
}

const send = (m) => process.stdout.write(JSON.stringify(m) + "\n");
const reply = (id, result) => send({ jsonrpc: "2.0", id, result });
const error = (id, code, message) => send({ jsonrpc: "2.0", id, error: { code, message } });

async function handle(m) {
  const { id, method, params } = m;
  if (id === undefined) return; // notifications (initialized, cancelled): nothing to answer
  try {
    if (method === "initialize") {
      return reply(id, { protocolVersion: params?.protocolVersion || "2025-06-18", capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "synthforge", version: "1.0.0" },
        instructions: "Controls the SynthForge synthesizer app running on this computer: its engine (Community FM-1 firmwares or a DX7), pedals, amp and cab, presets, and everything in its Controls. Call get_state first; help explains any part." });
    }
    if (method === "ping") return reply(id, {});
    if (method === "tools/list") {
      const tools = await request("GET", "/agent/tools");
      return reply(id, { tools: tools.map((t) => ({ name: t.name, description: t.description, inputSchema: t.parameters })) });
    }
    if (method === "tools/call") {
      const r = await request("POST", "/agent/call", { name: params?.name, args: params?.arguments || {} });
      return reply(id, { content: [{ type: "text", text: r.error ? r.error : JSON.stringify(r.result, null, 1) }], isError: !!r.error });
    }
    error(id, -32601, "Method not found: " + method);
  } catch (e) {
    if (method === "tools/call") reply(id, { content: [{ type: "text", text: e.message }], isError: true });
    else error(id, -32603, e.message);
  }
}

let buf = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (c) => {
  buf += c;
  let i; while ((i = buf.indexOf("\n")) >= 0) {
    const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
    if (!line) continue;
    let m; try { m = JSON.parse(line); } catch { error(null, -32700, "Parse error"); continue; }
    if (Array.isArray(m)) m.forEach(handle); else handle(m);
  }
});
process.stdin.on("end", () => process.exit(0));
