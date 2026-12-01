// Electron shell: serves ./app over a loopback HTTP server (AudioWorklets and wasm need http, not
// file://), lets the page use Web MIDI without asking, and lets audio start without a click.
const { app, BrowserWindow, session, shell, ipcMain } = require("electron");
const { execFile } = require("node:child_process");
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "app");
const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript",
  ".css": "text/css", ".json": "application/json", ".wasm": "application/wasm",
  ".png": "image/png", ".svg": "image/svg+xml", ".glb": "model/gltf-binary", ".pdf": "application/pdf",
  ".wav": "audio/wav", ".syx": "application/octet-stream", ".woff2": "font/woff2", ".woff": "font/woff",
};

function serve() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, "http://x");
    let file = path.normalize(path.join(ROOT, decodeURIComponent(url.pathname)));
    if (!file.startsWith(ROOT)) { res.writeHead(403).end(); return; }
    if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, "index.html");
    fs.readFile(file, (err, data) => {
      if (err) { res.writeHead(404).end("not found"); return; }
      res.writeHead(200, { "Content-Type": TYPES[path.extname(file).toLowerCase()] || "application/octet-stream", "Cache-Control": "no-cache" });
      res.end(data);
    });
  });
  return new Promise((ok) => server.listen(0, "127.0.0.1", () => ok(server.address().port)));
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

app.commandLine.appendSwitch("autoplay-policy", "no-user-gesture-required");

// One window at a time: a new launch tells the running one to quit, waits for it to let go,
// then opens. (Two would share saved data, and on Windows only one can open the MPK.) The test
// scripts (FWSYNTH_TEST) run beside it with their own data folder and leave it alone.
async function single() {
  if (process.env.FWSYNTH_TEST) {
    app.setPath("userData", path.join(app.getPath("temp"), "fwsynth-test"));
    return;
  }
  if (!app.requestSingleInstanceLock()) {
    for (let i = 0; i < 50 && !app.requestSingleInstanceLock(); i++) await new Promise((r) => setTimeout(r, 200));
    if (!app.hasSingleInstanceLock()) { app.exit(0); return new Promise(() => {}); }
  }
  app.on("second-instance", () => app.quit());
}

Promise.all([single(), app.whenReady()]).then(async () => {
  const port = await serve();
  const allow = new Set(["midi", "midiSysex"]);
  session.defaultSession.setPermissionRequestHandler((_wc, perm, cb) => cb(allow.has(perm)));
  // ("media" only for the check: the output devices' names for Send to; nothing records the mic)
  session.defaultSession.setPermissionCheckHandler((_wc, perm) => allow.has(perm) || perm === "media");
  const win = new BrowserWindow({
    width: 1400, height: 940, backgroundColor: "#14161a", title: "fwsynth",
    autoHideMenuBar: true, webPreferences: { contextIsolation: true, preload: path.join(__dirname, "preload.cjs") },
  });
  // links out (a firmware's source) open in the system browser, never in the app's window
  const external = (url) => { if (/^https?:\/\//.test(url) && !url.startsWith(`http://127.0.0.1:${port}/`)) { shell.openExternal(url); return true; } return false; };
  app.on("web-contents-created", (_e, wc) => {
    wc.setWindowOpenHandler(({ url }) => { external(url); return { action: "deny" }; });
    wc.on("will-navigate", (e, url) => { if (external(url)) e.preventDefault(); });
  });
  win.webContents.setWindowOpenHandler(({ url }) => { external(url); return { action: "deny" }; });
  win.loadURL(`http://127.0.0.1:${port}/`);
});
app.on("window-all-closed", () => app.quit());
