// A picture of the rig (rig-shot.png): the input cable, pedals before the amp, the amp head and
// cab with their pictures, pedals after, all cabled up.
//   npx electron scripts/rig-shot.cjs [model.nam] [ir.wav]
process.env.FWSYNTH_TEST = "1";
const { app } = require("electron");
app.commandLine.appendSwitch("disable-features", "CalculateNativeWinOcclusion");
const fs = require("node:fs");
const path = require("node:path");
const [nam, ir] = process.argv.slice(2).filter((a) => /\.(nam|wav)$/i.test(a));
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
    await js(`indexedDB.deleteDatabase("fwsynth"); localStorage.clear(); localStorage.setItem("fwsynth.mode", '"dx7"'); localStorage.setItem("fwsynth.boardOpen", "true"); location.reload()`).catch(() => {});
    await sleep(4000);
    // two tones as TONE3000 would give them (pictures, creator, licence), the real files if given
    const namText = nam ? fs.readFileSync(nam, "utf8") : null, irB64 = ir ? fs.readFileSync(ir).toString("base64") : null;
    await js(`(async () => {
      const db = await new Promise((ok) => { const r = indexedDB.open("fwsynth", 1); r.onupgradeneeded = () => r.result.createObjectStore("tones", { keyPath: "id" }); r.onsuccess = () => ok(r.result); });
      const put = (t) => new Promise((ok) => { const tx = db.transaction("tones", "readwrite"); tx.objectStore("tones").put(t); tx.oncomplete = ok; });
      const irData = ${irB64 ? `Uint8Array.from(atob("${irB64}"), (c) => c.charCodeAt(0)).buffer` : "new ArrayBuffer(0)"};
      await put({ id: "t3k:1", kind: "nam", name: "Plexi 1968 Super Lead", data: ${JSON.stringify(namText || "{}")}, added: 2,
        meta: { title: "Plexi 1968", user: "tonehunter", image: "fm1/og.png", license: "cc-by", url: "https://www.tone3000.com" } });
      await put({ id: "t3k:2", kind: "ir", name: "4x12 Greenback V30 Mix", data: irData, added: 1,
        meta: { title: "4x12", user: "cabguy", image: "brand/logo.png", license: "t3k", url: "https://www.tone3000.com" } });
      const p = (id, type, on) => ({ id, type, on, params: {} });
      localStorage.setItem("fwsynth.sound", JSON.stringify({ master: 100, edit: "synth", aux: { on: false, synthOn: true, gain: 0 },
        chains: { synth: { drive: 0, mix: 100, namOn: true, irOn: true, nam: "t3k:1", ir: "t3k:2",
          board: { pre: [p("a", "comp", true), p("b", "drive", true), p("c", "fuzz", false)], post: [p("d", "delay", true), p("e", "hall", true)] } }, aux: {} } }));
      location.reload();
    })()`).catch(() => {});
    await sleep(6000);
    await js(`(() => { document.querySelector("#engine").style.height = "120px"; })()`);
    await sleep(800);
    const r = await js(`(() => { const b = document.querySelector("#board").getBoundingClientRect(); return { x: 0, y: Math.round(b.y), width: Math.round(b.width), height: Math.round(b.height) }; })()`);
    win.moveTop(); await sleep(700);
    let img; for (let i = 0; i < 10 && (!img || img.isEmpty()); i++) { if (i) await sleep(400); img = await wc.capturePage(r); }
    fs.writeFileSync("rig-shot.png", img.toPNG());
    console.log("cables:", await js(`document.querySelectorAll("#board svg.cables .cable").length`), "· head", await js(`!!document.querySelector(".amphead")`), "· cab", await js(`!!document.querySelector(".cab")`),
      "· source", await js(`document.querySelector("#boardsrc").textContent`));
    // turning the amp off takes the head away
    await js(`document.querySelector("#slot-nam .power").click()`); await sleep(400);
    console.log("amp off -> head shown:", await js(`!!document.querySelector(".amphead")`), "· cables", await js(`document.querySelectorAll("#board svg.cables .cable").length`));
  } catch (e) { console.log("FAILED:", e.message); }
  console.log(errors.length ? "page errors:\n" + errors.join("\n") : "no page errors");
  app.exit(0);
}));
