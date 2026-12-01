// A picture of every pedal on the board (pedal-shot.png), every other one switched off.
//   npx electron scripts/pedal-shot.cjs
process.env.FWSYNTH_TEST = "1";
const { app } = require("electron");
app.commandLine.appendSwitch("disable-features", "CalculateNativeWinOcclusion");
const fs = require("node:fs");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const errors = [];
app.on("web-contents-created", (_e, wc) => wc.on("console-message", (_ev, level, msg, line, src) => { if (level >= 3) errors.push(`${src}:${line} ${msg}`); }));
require("../main.cjs");
let started = false;
app.on("browser-window-created", (_e, win) => win.webContents.once("did-finish-load", async () => {
  if (started) return; started = true;
  const wc = win.webContents, js = (s) => wc.executeJavaScript(s);
  try {
    win.setSize(1900, 1060);
    await js(`localStorage.clear(); localStorage.setItem("fwsynth.mode", '"dx7"'); localStorage.setItem("fwsynth.boardOpen", "true"); location.reload()`).catch(() => {});
    await sleep(4000);
    const types = ["comp", "gate", "drive", "crush", "fuzz", "wah", "filter", "chorus", "phaser", "tremolo", "vibrato", "delay", "pingpong", "room", "hall", "eq", "pitch", "widener", "limiter"];
    for (const t of types) await js(`fwsynth.board().add("pre", "${t}")`);
    await sleep(500);
    await js(`[...document.querySelectorAll("#board .pedal")].forEach((p, i) => { if (i % 4 === 3) p.querySelector(".foot").click(); })`);
    // wrap the lane so every pedal fits in one picture
    await js(`(() => { const f = document.querySelector("#board .floor"); f.style.flexWrap = "wrap"; f.style.overflow = "visible"; document.querySelector('#board .lane[data-lane="pre"]').style.flexWrap = "wrap"; document.querySelector("#engine").style.height = "0"; })()`);
    await sleep(800);
    const r = await js(`(() => { const b = document.querySelector("#board").getBoundingClientRect(); return { x: Math.round(b.x), y: Math.round(b.y), width: Math.round(b.width), height: Math.round(Math.min(b.height, innerHeight - b.y)) }; })()`);
    win.moveTop(); await sleep(600);
    let img; for (let i = 0; i < 10 && (!img || img.isEmpty()); i++) { if (i) await sleep(400); img = await wc.capturePage(r); }
    fs.writeFileSync("pedal-shot.png", img.toPNG());
    console.log("pedals:", await js(`document.querySelectorAll("#board .pedal").length`), "· with art:", await js(`document.querySelectorAll("#board .pedal .art svg").length`));
  } catch (e) { console.log("FAILED:", e.message); }
  console.log(errors.length ? "page errors:\n" + errors.join("\n") : "no page errors");
  app.exit(0);
}));
