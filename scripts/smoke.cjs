// Smoke test: starts the app hidden, drives one mode through the shell's messages, saves a
// screenshot and prints page errors (warnings ignored).
//   npx electron scripts/smoke.cjs            DX7: a note, K8 -> algorithm, a pad -> OP3
//   npx electron scripts/smoke.cjs fm1 [fw]   FM-1: boots a firmware (default felucca), plays a note,
//                                             turns KNOB1, presses ENV; smoke-fm1.png
const { app } = require("electron");
const path = require("node:path");
const fs = require("node:fs");
const mode = process.argv.includes("fm1") ? "fm1" : "dx7";
const fw = process.argv[process.argv.indexOf("fm1") + 1] || "felucca";
const errors = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
app.on("web-contents-created", (_e, wc) => {
  wc.on("console-message", (_ev, level, msg, line, src) => {
    if (level >= 3 || (level === 2 && !/Security Warning|deprecated|electronjs\.org/i.test(msg))) errors.push(`${src}:${line} ${msg}`);
  });
});
require("../main.cjs");
app.on("browser-window-created", (_e, win) => {
  win.webContents.once("did-finish-load", async () => {
    const wc = win.webContents;
    const js = (s) => wc.executeJavaScript(s);
    const post = (m) => js(`document.querySelector("#engine").contentWindow.postMessage(Object.assign({ source: "fwsynth" }, ${JSON.stringify(m)}), location.origin)`);
    const status = () => js(`document.querySelector("#status").textContent`);
    await js(`localStorage.setItem("fwsynth.mode", '"${mode}"'); location.reload()`).catch(() => {});
    await sleep(4000);
    if (mode === "dx7") {
      console.log("status before:", await status());
      await post({ type: "midi", bytes: [0x90, 60, 100] });
      await post({ type: "param", name: "algorithm", value: 127 });
      await post({ type: "action", name: "sel:3" });
      await sleep(800);
      console.log("status after: ", await status());
    } else {
      console.log("status:", await status());
      // pick the firmware in the emulator's own list, then Start
      const picked = await js(`(() => { const d = document.querySelector("#engine").contentDocument, s = d.getElementById("fw");
        const o = [...s.options].find((o) => o.value === ${JSON.stringify(fw)} || o.text.toLowerCase().startsWith(${JSON.stringify(fw)}));
        if (!o) return "not in list (" + s.options.length + " options)";
        s.value = o.value; s.dispatchEvent(new Event("change")); return o.text; })()`);
      console.log("firmware:", picked);
      await post({ type: "start" });
      await sleep(12000);
      const emuStatus = () => js(`document.querySelector("#engine").contentDocument.getElementById("status")?.textContent`);
      console.log("emulator:", await emuStatus());
      await post({ type: "midi", bytes: [0x90, 60, 100] });
      await post({ type: "enc", i: 3, clicks: 4 });
      await post({ type: "key", id: 4, down: true });
      await sleep(300);
      await post({ type: "key", id: 4, down: false });
      await post({ type: "midi", bytes: [0x80, 60, 0] });
      await sleep(1500);
      console.log("emulator after input:", await emuStatus());
    }
    const img = await wc.capturePage();
    fs.writeFileSync(path.join(__dirname, "..", mode === "dx7" ? "smoke.png" : "smoke-fm1.png"), img.toPNG());
    console.log(errors.length ? "errors:\n" + errors.join("\n") : "no page errors");
    app.exit(errors.length ? 1 : 0);
  });
});
