// Smoke test: starts the app hidden, waits for the DX7 mode, plays a note and turns a "knob"
// through the shell's own path, saves a screenshot to smoke.png and prints page errors.
//   npx electron scripts/smoke.cjs
const { app, BrowserWindow } = require("electron");
const path = require("node:path");
const fs = require("node:fs");
process.env.FWSYNTH_SMOKE = "1";
const errors = [];
app.on("web-contents-created", (_e, wc) => {
  wc.on("console-message", (_ev, level, msg, line, src) => { if (level >= 2) errors.push(`${src}:${line} ${msg}`); });
});
require("../main.cjs");
app.on("browser-window-created", (_e, win) => {
  win.webContents.once("did-finish-load", async () => {
    const wc = win.webContents;
    const js = (s) => wc.executeJavaScript(s);
    await js(`localStorage.setItem("fwsynth.mode", '"dx7"'); location.reload()`).catch(() => {});
    await new Promise((r) => setTimeout(r, 4000));
    const st = await js(`document.querySelector("#status").textContent`);
    // a key and K8 (algorithm) through the shell's own MIDI handler path
    await js(`(() => { const f = document.querySelector("#engine").contentWindow;
      f.postMessage({ source: "fwsynth", type: "midi", bytes: [0x90, 60, 100] }, location.origin);
      f.postMessage({ source: "fwsynth", type: "param", name: "algorithm", value: 127 }, location.origin);
      f.postMessage({ source: "fwsynth", type: "action", name: "sel:3" }, location.origin); })()`);
    await new Promise((r) => setTimeout(r, 800));
    const after = await js(`document.querySelector("#status").textContent`);
    const img = await wc.capturePage();
    fs.writeFileSync(path.join(__dirname, "..", "smoke.png"), img.toPNG());
    console.log("status before:", st);
    console.log("status after: ", after);
    console.log(errors.length ? "errors:\n" + errors.join("\n") : "no page errors");
    app.exit(errors.length ? 1 : 0);
  });
});
