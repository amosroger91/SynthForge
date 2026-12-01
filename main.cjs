// Electron shell: serves ./app over a loopback HTTP server (AudioWorklets and wasm need http, not
// file://), lets the page use Web MIDI without asking, and lets audio start without a click.
const { app, BrowserWindow, session, shell, ipcMain, clipboard, safeStorage } = require("electron");
const { execFile } = require("node:child_process");
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const agent = require("./agent/agent-main.cjs");
const phone = require("./phone-main.cjs");

const ROOT = path.join(__dirname, "app");
const PORT = process.env.FWSYNTH_TEST ? 0 : 47831;
const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript",
  ".css": "text/css", ".json": "application/json", ".wasm": "application/wasm",
  ".png": "image/png", ".svg": "image/svg+xml", ".glb": "model/gltf-binary", ".pdf": "application/pdf",
  ".wav": "audio/wav", ".syx": "application/octet-stream", ".woff2": "font/woff2", ".woff": "font/woff",
};

function serve() {
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://x");
    if (await agent.serveBridge(req, res, url)) return; // the MCP bridge (token-guarded)
    if (url.pathname === "/tone3000/callback") {
      const r = await t3kCallback(url.searchParams);
      const msg = r.ok ? "Got it: back to SynthForge, your tone is loading." : r.error === "cancelled" ? "Cancelled. You can close this tab." : "That didn't work: " + r.error;
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(`<!doctype html><meta charset="utf-8"><title>SynthForge</title><body style="font:16px system-ui;background:#14161a;color:#e7e9ee;display:grid;place-items:center;height:90vh"><p>${msg.replace(/</g, "&lt;")}</p>`);
      const main = BrowserWindow.getAllWindows().find((w) => w.getTitle() === "SynthForge");
      if (main) { if (main.isMinimized()) main.restore(); main.focus(); }
      return;
    }
    let file = path.normalize(path.join(ROOT, decodeURIComponent(url.pathname)));
    if (!file.startsWith(ROOT)) { res.writeHead(403).end(); return; }
    if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, "index.html");
    fs.readFile(file, (err, data) => {
      if (err) { res.writeHead(404).end("not found"); return; }
      res.writeHead(200, { "Content-Type": TYPES[path.extname(file).toLowerCase()] || "application/octet-stream", "Cache-Control": "no-cache" });
      res.end(data);
    });
  });
  // a fixed port keeps the page's origin, and so its saved settings and tone library, the same
  // from launch to launch; any free port if something else holds it
  return new Promise((ok) => {
    server.once("error", () => server.listen(0, "127.0.0.1", () => ok(server.address().port)));
    server.listen(PORT, "127.0.0.1", () => ok(server.address().port));
  });
}

// "Install" in the app: VB-Audio's VB-CABLE (bundled unchanged) plus naming it "fwsynth", run
// elevated (Windows asks for admin). Packaged: resources/; from source: installer/.
function installCable() {
  const res = app.isPackaged ? process.resourcesPath : path.join(__dirname, "installer");
  const script = path.join(res, "install-cable.ps1"), dir = path.join(res, "vbcable");
  if (!fs.existsSync(path.join(dir, "VBCABLE_Setup_x64.exe"))) return Promise.resolve({ ok: false, error: "VB-CABLE pack missing from this build" });
  const q = (s) => "'" + s.replace(/'/g, "''") + "'";
  const cmd = `try { $p = Start-Process powershell -Verb RunAs -WindowStyle Hidden -Wait -PassThru -ArgumentList @('-NoProfile','-ExecutionPolicy','Bypass','-File',${q('"' + script + '"')},'-Dir',${q('"' + dir + '"')}); exit $p.ExitCode } catch { exit 1223 }`;
  return new Promise((ok) => execFile("powershell", ["-NoProfile", "-NonInteractive", "-Command", cmd], { windowsHide: true }, (err) => {
    const code = err ? err.code : 0;
    ok(code === 0 ? { ok: true } : { ok: false, error: code === 1223 ? "cancelled" : "setup failed (" + code + ")" });
  }));
}
ipcMain.handle("install-cable", () => installCable());
// a phone on the same Wi-Fi as a controller (phone-main.cjs): off until turned on in the app
ipcMain.handle("phone-state", () => phone.state());
ipcMain.handle("phone-set", (_e, on) => phone.set(!!on));
ipcMain.handle("phone-renew", () => phone.renew());
ipcMain.handle("copy", (_e, text) => { clipboard.writeText(String(text)); return true; });

// ---------------------------------------------------------------- TONE3000
// The library of NAM amp models and IRs, through TONE3000's API (https://www.tone3000.com/api):
// their "Select" flow opens TONE3000's own browser in a window, the user signs in and picks a
// tone there, and we get back a code (PKCE, public client: only the publishable key ships) plus
// the tone's id. Models are downloaded only when the user picks one; nothing is mirrored.
const T3K = "https://www.tone3000.com/api/v1";
const crypto = require("node:crypto");
// The key: the one typed into the app (sound bar -> TONE3000 key, kept in the user's data
// folder), else one shipped with the build (tone3000.json).
const t3kUserFile = () => path.join(app.getPath("userData"), "tone3000.json");
function t3kConfig() {
  for (const f of [t3kUserFile(), path.join(__dirname, "tone3000.json"), path.join(process.resourcesPath || "", "tone3000.json")])
    try { const c = JSON.parse(fs.readFileSync(f, "utf8")); if (c.clientId) return c; } catch {}
  return null;
}
let t3kToken = null, t3kUrls = new Set(); // (only model URLs TONE3000 gave us are fetched)
// The sign-in is kept (encrypted with the OS keychain) so the assistant can search and load tones
// later: the access token, its expiry and the long-lived refresh token.
let t3kSess = null;
const t3kSessFile = () => path.join(app.getPath("userData"), "tone3000-session.bin");
function t3kLoadSess() {
  if (t3kSess) return t3kSess;
  try { const b = fs.readFileSync(t3kSessFile()); t3kSess = JSON.parse(safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(b) : b.toString("utf8")); } catch { t3kSess = null; }
  return t3kSess;
}
function t3kKeep(tok) {
  t3kToken = tok.access_token;
  t3kSess = { access: tok.access_token, refresh: tok.refresh_token || t3kSess?.refresh || null, expires: Date.now() + (tok.expires_in || 3600) * 1000 };
  try { const j = JSON.stringify(t3kSess); fs.writeFileSync(t3kSessFile(), safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(j) : j); } catch {}
}
function t3kForget() { t3kSess = null; t3kToken = null; try { fs.unlinkSync(t3kSessFile()); } catch {} }
// a usable access token: the current one, else refreshed; null when the user has to sign in
async function t3kAuth() {
  const s = t3kLoadSess(), cfg = t3kConfig();
  if (!s || !cfg) return null;
  if (s.access && s.expires > Date.now() + 30000) return (t3kToken = s.access);
  if (!s.refresh) return null;
  try {
    const r = await fetch(T3K + "/oauth/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: s.refresh, client_id: cfg.clientId }) });
    const tok = await r.json();
    if (!tok.access_token) { t3kForget(); return null; }
    t3kKeep(tok); return t3kToken;
  } catch { return null; }
}
// sign-ins in progress, by their state: finished by whichever sees the callback first, the
// TONE3000 window (it redirects to the callback) or the app's own server (when the sign-in ended
// up in another browser, which then opens the callback address)
const t3kPending = new Map();
const T3K_PARTITION = "persist:tone3000";
async function t3kCallback(p) {
  const flow = t3kPending.get(p.get("state"));
  if (!flow) return { ok: false, error: "this sign-in has expired: press Browse again" };
  t3kPending.delete(p.get("state"));
  let r;
  if (p.get("error")) r = { ok: false, error: p.get("error") };
  else if (!p.get("code") || (flow.select && !p.get("tone_id"))) r = { ok: false, error: "cancelled" };
  else {
    try {
      const tr = await fetch(T3K + "/oauth/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ grant_type: "authorization_code", code: p.get("code"), code_verifier: flow.verifier, redirect_uri: flow.redirect, client_id: flow.clientId }) });
      const tok = await tr.json();
      if (!tok.access_token) r = { ok: false, error: tok.error_description || tok.error || "sign-in failed" };
      else {
        t3kKeep(tok);
        if (!flow.select) { flow.finish({ ok: true }); return { ok: true }; }
        const id = p.get("tone_id");
        const tone = await t3kGet("/tones/" + id);
        let models = (await t3kGet(`/models?tone_id=${id}&page_size=300` + (flow.format === "nam" ? "&architecture=2" : ""))).data || [];
        if (!models.length && flow.format === "nam") models = (await t3kGet(`/models?tone_id=${id}&page_size=300&architecture=1`)).data || [];
        models.forEach((m) => t3kUrls.add(m.model_url));
        r = { ok: true, tone, models: models.map((m) => ({ id: m.id, name: m.name, size: m.size, url: m.model_url, arch: m.architecture_version })) };
      }
    } catch (err) { r = { ok: false, error: String(err.message || err) }; }
  }
  flow.finish(r);
  return r;
}
const b64url = (b) => b.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
function t3kSelect(format, select = true) {
  const cfg = t3kConfig();
  if (!cfg) return Promise.resolve({ ok: false, error: "nokey" });
  const redirect = cfg.redirectUri || "http://127.0.0.1:47831/tone3000/callback";
  const verifier = b64url(crypto.randomBytes(48)), state = b64url(crypto.randomBytes(16));
  const challenge = b64url(crypto.createHash("sha256").update(verifier).digest());
  const q = new URLSearchParams({ client_id: cfg.clientId, redirect_uri: redirect, response_type: "code", code_challenge: challenge,
    code_challenge_method: "S256", state, menubar: "true" });
  // (a plain sign-in, for the assistant, leaves out the prompt: no tone is picked)
  if (select) { q.set("prompt", "select_tone"); q.set("format", format); if (format === "nam") q.set("architecture", "2"); }
  return new Promise((ok) => {
    const win = new BrowserWindow({ width: 1100, height: 820, title: "TONE3000", autoHideMenuBar: true, backgroundColor: "#111",
      parent: BrowserWindow.getAllWindows().find((w) => w.getTitle() === "SynthForge"), webPreferences: { partition: T3K_PARTITION } });
    let done = false;
    const finish = (r) => { if (done) return; done = true; t3kPending.delete(state); ok(r); if (!win.isDestroyed()) win.close(); };
    t3kPending.set(state, { verifier, redirect, clientId: cfg.clientId, format, select, finish });
    const catchRedirect = (e, url) => {
      if (!url.startsWith(redirect)) return;
      e.preventDefault();
      t3kCallback(new URL(url).searchParams);
    };
    win.webContents.on("will-redirect", catchRedirect);
    win.webContents.on("will-navigate", catchRedirect);
    // TONE3000's own pop-ups (a sign-in provider) stay in the app, in the same session
    win.webContents.setWindowOpenHandler(() => ({ action: "allow", overrideBrowserWindowOptions: { autoHideMenuBar: true, webPreferences: { partition: T3K_PARTITION } } }));
    win.on("closed", () => setTimeout(() => finish({ ok: false, error: "cancelled" }), 1500)); // (a callback already on its way wins)
    win.loadURL(T3K + "/oauth/authorize?" + q);
  });
}
async function t3kGet(p) {
  const tok = (await t3kAuth()) || t3kToken;
  if (!tok) throw Object.assign(new Error("signin"), { signin: true });
  const r = await fetch(T3K + p, { headers: { Authorization: "Bearer " + tok } });
  if (r.status === 401) { t3kForget(); throw Object.assign(new Error("signin"), { signin: true }); }
  if (r.status === 429) throw new Error("TONE3000 is limiting searches right now: wait a minute and try again.");
  if (!r.ok) throw new Error(`TONE3000 ${r.status} on ${p.split("?")[0]}`);
  return r.json();
}
// for the assistant: search TONE3000's catalog, a tone and its models
const t3kTone = (t) => ({ id: t.id, title: t.title, gear: t.gear, format: t.format, by: t.user?.username || null, avatar: t.user?.avatar_url || null,
  verified: !!t.user?.is_verified, image: t.images?.[0] || null, description: (t.description || "").slice(0, 280), makes: (t.makes || []).map((m) => m.name),
  tags: (t.tags || []).map((x) => x.name), license: t.license, models: t.format === "ir" ? (t.irs_count ?? t.models_count) : t.models_count,
  downloads: t.downloads_count, favorites: t.favorites_count, url: t.url || "https://www.tone3000.com/tones/" + t.id });
const t3kWrap = async (f) => {
  if (!t3kConfig()) return { ok: false, error: "nokey" };
  try { return { ok: true, ...(await f()) }; } catch (e) { return { ok: false, error: e.signin ? "signin" : String(e.message || e) }; }
};
function t3kSearch(o = {}) {
  return t3kWrap(async () => {
    const q = new URLSearchParams({ query: String(o.query || "").slice(0, 200), page_size: String(Math.min(25, Math.max(1, (o.limit | 0) || 8))), architecture: "2" });
    if (o.format) q.set("format", o.format === "ir" ? "ir" : "nam");
    if (Array.isArray(o.gears) && o.gears.length) q.set("gears", o.gears.map(String).join("_"));
    if (o.sort) q.set("sort", String(o.sort));
    const r = await t3kGet("/tones/search?" + q);
    return { total: r.total, tones: (r.data || []).map(t3kTone) };
  });
}
function t3kModels(id) {
  return t3kWrap(async () => {
    const tone = await t3kGet("/tones/" + (id | 0));
    let models = (await t3kGet(`/models?tone_id=${id | 0}&page_size=300&architecture=2`)).data || [];
    if (!models.length && tone.format !== "ir") models = (await t3kGet(`/models?tone_id=${id | 0}&page_size=300&architecture=1`)).data || [];
    models.forEach((m) => t3kUrls.add(m.model_url));
    return { tone: { ...t3kTone(tone), user: tone.user }, models: models.map((m) => ({ id: m.id, name: m.name, size: m.size, url: m.model_url, arch: m.architecture_version })) };
  });
}
// one model file, by the model_url TONE3000 gave for the tone just picked
async function t3kDownload(url) {
  const tok = (await t3kAuth()) || t3kToken;
  if (!tok || !t3kUrls.has(url)) return { ok: false, error: "not a TONE3000 model" };
  const r = await fetch(url, { headers: { Authorization: "Bearer " + tok } });
  if (!r.ok) return { ok: false, error: "download failed (" + r.status + ")" };
  return { ok: true, data: new Uint8Array(await r.arrayBuffer()) };
}
ipcMain.handle("t3k-select", (_e, format) => t3kSelect(format === "ir" ? "ir" : "nam"));
ipcMain.handle("t3k-download", (_e, url) => t3kDownload(String(url)));
ipcMain.handle("t3k-configured", () => !!t3kConfig());
ipcMain.handle("t3k-search", (_e, o) => t3kSearch(o && typeof o === "object" ? o : {}));
ipcMain.handle("t3k-models", (_e, id) => t3kModels(id));
ipcMain.handle("t3k-signin", () => t3kSelect("nam", false));
ipcMain.handle("t3k-signedin", async () => !!(await t3kAuth()));
// only the key's start goes back to the page
ipcMain.handle("t3k-key", () => { const c = t3kConfig(); return c ? { start: c.clientId.slice(0, 10), redirectUri: c.redirectUri || "http://127.0.0.1:47831/tone3000/callback" } : null; });
ipcMain.handle("t3k-setkey", (_e, key) => {
  key = String(key || "").trim();
  if (!key) { try { fs.unlinkSync(t3kUserFile()); } catch {} t3kForget(); return { ok: true }; }
  if (/^t3k_cs_/.test(key)) return { ok: false, error: "That's the secret key. SynthForge needs the publishable key: the secret one must never go into an app." };
  if (!/^[A-Za-z0-9_.-]{8,200}$/.test(key)) return { ok: false, error: "That doesn't look like a TONE3000 key." };
  fs.mkdirSync(path.dirname(t3kUserFile()), { recursive: true });
  fs.writeFileSync(t3kUserFile(), JSON.stringify({ clientId: key }, null, 2));
  t3kForget();
  return { ok: true };
});

app.commandLine.appendSwitch("autoplay-policy", "no-user-gesture-required");

// One window at a time: a new launch tells the running one to quit, waits for it to let go,
// then opens. (Two would share saved data, and on Windows only one can open the MPK.) The test
// scripts (FWSYNTH_TEST) run beside it with their own data folder and leave it alone.
async function single() {
  if (process.env.FWSYNTH_TEST) {
    app.setPath("userData", path.join(app.getPath("temp"), "fwsynth-test"));
    return;
  }
  // renamed from fwsynth: keep its data folder (saved settings, tones, the TONE3000 key)
  app.setPath("userData", path.join(app.getPath("appData"), "fwsynth"));
  if (!app.requestSingleInstanceLock()) {
    for (let i = 0; i < 50 && !app.requestSingleInstanceLock(); i++) await new Promise((r) => setTimeout(r, 200));
    if (!app.hasSingleInstanceLock()) { app.exit(0); return new Promise(() => {}); }
  }
  app.on("second-instance", () => app.quit());
}

Promise.all([single(), app.whenReady()]).then(async () => {
  const port = await serve();
  agent.init();
  agent.endpoint(port);
  const allow = new Set(["midi", "midiSysex"]);
  // "media": audio inputs only, for the aux input (a guitar or any instrument on an audio
  // interface); never the camera
  session.defaultSession.setPermissionRequestHandler((_wc, perm, cb, details) =>
    cb(allow.has(perm) || (perm === "media" && (details.mediaTypes || []).every((t) => t === "audio"))));
  // ("media" for the check too: the devices' names for Hear on, Send to and the aux input)
  session.defaultSession.setPermissionCheckHandler((_wc, perm) => allow.has(perm) || perm === "media");
  const win = new BrowserWindow({
    width: 1400, height: 940, backgroundColor: "#14161a", title: "SynthForge", icon: path.join(__dirname, "app", "brand", "icon.png"),
    autoHideMenuBar: true, webPreferences: { contextIsolation: true, preload: path.join(__dirname, "preload.cjs") },
  });
  // links out (a firmware's source) open in the system browser, never in the app's window
  const external = (url) => { if (/^https?:\/\//.test(url) && !url.startsWith(`http://127.0.0.1:${port}/`)) { shell.openExternal(url); return true; } return false; };
  app.on("web-contents-created", (_e, wc) => {
    if (wc.session === session.fromPartition(T3K_PARTITION)) return; // TONE3000's sign-in navigates freely
    wc.setWindowOpenHandler(({ url }) => { external(url); return { action: "deny" }; });
    wc.on("will-navigate", (e, url) => { if (external(url)) e.preventDefault(); });
  });
  win.webContents.setWindowOpenHandler(({ url }) => { external(url); return { action: "deny" }; });
  win.loadURL(`http://127.0.0.1:${port}/`);
  phone.init(app.getPath("userData"), (channel, m) => { if (!win.isDestroyed()) win.webContents.send(channel, m); });
});
app.on("window-all-closed", () => app.quit());
