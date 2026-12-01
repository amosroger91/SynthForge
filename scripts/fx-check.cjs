// Sound chain check: loads a .nam and an IR through the app's own file path, plays a chord and
// measures what reaches the final output (what you hear and what Send to records).
//   npx electron scripts/fx-check.cjs <model.nam> <ir.wav> [fm1]      (saves fx-check.png)
process.env.FWSYNTH_TEST = "1";
const { app } = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const [nam, ir] = process.argv.slice(2).filter((a) => /\.(nam|wav)$/i.test(a));
const mode = process.argv.includes("fm1") ? "fm1" : "dx7";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const errors = [];
app.on("web-contents-created", (_e, wc) => wc.on("console-message", (_ev, level, msg, line, src) => { if (level >= 3) errors.push(`${src}:${line} ${msg}`); }));
require("../main.cjs");
app.on("browser-window-created", (_e, win) => win.webContents.once("did-finish-load", async () => {
  const wc = win.webContents, js = (s) => wc.executeJavaScript(s);
  try {
    await js(`indexedDB.deleteDatabase("fwsynth"); localStorage.clear(); localStorage.setItem("fwsynth.mode", '"${mode}"'); location.reload()`).catch(() => {});
    await sleep(mode === "fm1" ? 12000 : 5000);
    const level = () => js(`(async () => {
      const w = document.querySelector("#engine").contentWindow, out = w.fwsynthFinal || w.fwsynthOut;
      const a = out.context.createAnalyser(); a.fftSize = 8192; out.connect(a);
      const ch = ${mode === "fm1" ? 1 : 0};
      for (const n of [48, 55, 60]) fwsynth.handle([0x90 | ch, n, 110]);
      await new Promise((r) => setTimeout(r, 700));
      const t = new Float32Array(a.fftSize); a.getFloatTimeDomainData(t);
      const f = new Float32Array(a.frequencyBinCount); a.getFloatFrequencyData(f);
      for (const n of [48, 55, 60]) fwsynth.handle([0x80 | ch, n, 0]);
      a.disconnect(); out.disconnect(a);
      let p = 0; for (const x of t) p += x * x;
      const bin = (hz) => Math.round(hz / (out.context.sampleRate / a.fftSize));
      const band = (lo, hi) => { let m = -200; for (let i = bin(lo); i < bin(hi); i++) m = Math.max(m, f[i]); return +m.toFixed(1); };
      await new Promise((r) => setTimeout(r, 900));
      return { rmsDb: +(10 * Math.log10(p / t.length + 1e-12)).toFixed(1), lowDb: band(80, 400), highDb: band(4000, 9000) };
    })()`);
    const load = (file, kind) => js(`(async () => { const b = Uint8Array.from(atob(${JSON.stringify(fs.readFileSync(file).toString("base64"))}), (c) => c.charCodeAt(0));
      await fwsynth.addFile(new File([b], ${JSON.stringify(path.basename(file))}), "${kind}"); await new Promise((r) => setTimeout(r, 2500)); return fwsynth.fx(); })()`);
    console.log("dry, master 100%:", JSON.stringify(await level()));
    await js(`(() => { const m = document.querySelector("#master"); m.value = 150; m.dispatchEvent(new Event("input")); })()`);
    await sleep(800);
    console.log("dry, master 150%:", JSON.stringify(await level()), "· fx", JSON.stringify(await js("fwsynth.fx()")));
    await js(`(() => { const m = document.querySelector("#master"); m.value = 100; m.dispatchEvent(new Event("input")); })()`);
    const s1 = await load(nam, "nam");
    console.log("amp loaded:", JSON.stringify({ nam: s1.nam, err: s1.namError, rate: s1.rate, expected: s1.namInfo?.expectedSampleRate }));
    console.log("amp on:", JSON.stringify(await level()));
    const s2 = await load(ir, "ir");
    console.log("amp + cab:", JSON.stringify(await level()), "· ir", JSON.stringify({ ir: s2.ir, err: s2.irError, seconds: s2.irSeconds }));
    console.log("slots:", await js(`[...document.querySelectorAll("#fxbar .slot")].map((s) => s.querySelector(".power").textContent + "=" + s.querySelector(".power").getAttribute("aria-pressed") + " " + s.querySelector(".pick").selectedOptions[0]?.text).join(" | ")`));
    await js(`document.querySelector("#slot-nam .power").click()`); await sleep(800);
    console.log("amp off, cab on:", JSON.stringify(await level()));
    console.log("send taps final:", await js(`(() => { const w = document.querySelector("#engine").contentWindow; return !!w.fwsynthFinal; })()`));
    win.moveTop(); await sleep(500);
    let img; // (a capture can come back empty while the window repaints or sits behind another)
    for (let i = 0; i < 10 && (!img || img.isEmpty()); i++) { if (i) { wc.invalidate(); await sleep(400); } img = await wc.capturePage(); }
    fs.writeFileSync("fx-check.png", img.toPNG());
  } catch (e) { console.log("FAILED:", e.message); }
  console.log(errors.length ? "page errors:\n" + errors.join("\n") : "no page errors");
  app.exit(0);
}));
