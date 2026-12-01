// Debug: counts the screen frames the shell receives each second, through a start and a
// firmware switch, and says when the page stops answering.
//   npx electron scripts/screen-trace.cjs [firmware id to switch to]
process.env.FWSYNTH_TEST = "1";
const { app } = require("electron");
const fw = process.argv.slice(2).find((a) => !a.endsWith(".cjs")) || "x0x";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
require("../main.cjs");
app.on("web-contents-created", (_e, wc) => {
  wc.on("console-message", (_ev, level, msg, line, src) => { if (level >= 2 && !/Security|electronjs|deprecated/i.test(msg)) console.log("console:", src.split("/").pop() + ":" + line, msg); });
  wc.on("render-process-gone", (_e, d) => console.log("renderer gone:", d.reason));
  wc.on("unresponsive", () => console.log("page unresponsive"));
});
app.on("browser-window-created", (_e, win) => {
  win.webContents.once("did-finish-load", async () => {
    const js = (s, ms = 3000) => Promise.race([win.webContents.executeJavaScript(s), sleep(ms).then(() => "TIMEOUT")]);
    await js(`localStorage.setItem("fwsynth.mode", '"fm1"'); location.reload()`).catch(() => {});
    await sleep(1500);
    await js(`window.__frames = 0; addEventListener("message", (e) => { if (e.data && e.data.type === "lcd") __frames++; })`);
    for (let t = 1; t <= 30; t++) {
      await sleep(1000);
      if (t === 12) console.log("switch:", await js(`(() => { const s = document.querySelector("#fw"); s.value = ${JSON.stringify(fw)}; s.dispatchEvent(new Event("change")); return s.value; })()`));
      const r = await js(`(() => { const n = __frames; __frames = 0; return n + " frames · " + document.querySelector("#emustatus").textContent + " · note " + JSON.stringify(document.querySelector("#lcdnote").textContent); })()`);
      console.log(`${t}s`, r);
      if (t === 10 || t === 30) require("node:fs").writeFileSync(require("node:path").join(__dirname, "..", `trace-${t}.png`), (await win.webContents.capturePage()).toPNG());
    }
    app.exit(0);
  });
});
