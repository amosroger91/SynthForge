// Pedalboard check (DX7 mode): pedals change the sound where they sit, bypass restores it, the
// order follows drags, and a right-click hands a knob / footswitch to the MPK.
//   npx electron scripts/pedal-check.cjs        (saves pedal-check.png with the board open)
process.env.FWSYNTH_TEST = "1";
const { app } = require("electron");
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
    await js(`indexedDB.deleteDatabase("fwsynth"); localStorage.clear(); localStorage.setItem("fwsynth.mode", '"dx7"'); location.reload()`).catch(() => {});
    await sleep(5000);
    // level while a chord plays, and the tail 350 ms after it stops
    const level = () => js(`(async () => {
      const w = document.querySelector("#engine").contentWindow, out = w.fwsynthFinal || w.fwsynthOut;
      const a = out.context.createAnalyser(); a.fftSize = 8192; out.connect(a);
      const rms = () => { const t = new Float32Array(a.fftSize); a.getFloatTimeDomainData(t); let p = 0; for (const x of t) p += x * x; return +(10 * Math.log10(p / t.length + 1e-12)).toFixed(1); };
      const high = () => { const f = new Float32Array(a.frequencyBinCount); a.getFloatFrequencyData(f); const hz = out.context.sampleRate / a.fftSize; let m = -200; for (let i = Math.round(4000 / hz); i < Math.round(9000 / hz); i++) m = Math.max(m, f[i]); return +m.toFixed(1); };
      for (const n of [48, 55, 60]) fwsynth.handle([0x90, n, 110]);
      await new Promise((r) => setTimeout(r, 600));
      const r = { rms: rms(), high: high() };
      for (const n of [48, 55, 60]) fwsynth.handle([0x80, n, 0]);
      await new Promise((r) => setTimeout(r, 350));
      r.tail = rms();
      await new Promise((r) => setTimeout(r, 2500));
      out.disconnect(a);
      return r;
    })()`);
    const status = () => js(`fwsynth.fx()`);
    await js(`document.querySelector("#pedalsbtn").click()`);
    console.log("dry:                ", JSON.stringify(await level()));
    await js(`fwsynth.board().add("pre", "drive")`); await sleep(800);
    console.log("overdrive (pre):    ", JSON.stringify(await level()), JSON.stringify((await status()).pedals));
    await js(`fwsynth.board().add("post", "delay")`); await sleep(800);
    console.log("+ delay (post):     ", JSON.stringify(await level()));
    const ids = await js(`[...document.querySelectorAll("#board .pedal")].map((p) => p.dataset.id)`);
    await js(`document.querySelector('.pedal[data-id="${ids[0]}"] .foot').click()`); await sleep(500);
    console.log("overdrive bypassed: ", JSON.stringify(await level()), "· led on:", await js(`document.querySelector('.pedal[data-id="${ids[0]}"]').classList.contains("on")`));
    await js(`document.querySelector('.pedal[data-id="${ids[1]}"] .foot').click()`); await sleep(500);
    console.log("both bypassed:      ", JSON.stringify(await level()));
    // MPK: right-click the delay's Repeats knob, turn K3; right-click its footswitch, hit pad A1
    await js(`document.querySelector('.pedal[data-id="${ids[1]}"] .pk[data-k="feedback"]').dispatchEvent(new MouseEvent("contextmenu", { bubbles: true }))`);
    console.log("learn prompt:", await js(`document.querySelector("#hint").textContent`));
    await js(`fwsynth.handle([0xb0, 3, 64])`); await sleep(200);
    console.log("after K3:", await js(`document.querySelector("#hint").textContent`), "· map K3 =", await js(`fwsynth.maps().K3`));
    await js(`fwsynth.handle([0xb0, 3, 127])`); await sleep(300);
    console.log("K3 at max -> Repeats:", await js(`document.querySelector('.pedal[data-id="${ids[1]}"] .pk[data-k="feedback"] .val').textContent`));
    await js(`document.querySelector('.pedal[data-id="${ids[1]}"] .foot').dispatchEvent(new MouseEvent("contextmenu", { bubbles: true }))`);
    await js(`fwsynth.handle([0x99, 36, 100])`); await sleep(200);
    console.log("pad A1 learned:", await js(`fwsynth.maps().A1`), "·", await js(`document.querySelector("#hint").textContent`));
    await js(`fwsynth.handle([0x89, 36, 0]); fwsynth.handle([0x99, 36, 100]); fwsynth.handle([0x89, 36, 0])`); await sleep(400);
    console.log("pad A1 hit -> delay on:", await js(`document.querySelector('.pedal[data-id="${ids[1]}"]').classList.contains("on")`), JSON.stringify((await status()).pedals));
    console.log("editor label for A1:", await js(`(() => { document.querySelector("#edit").click(); const l = [...document.querySelectorAll("#edgrid label")].find((l) => /Pad 1 · bank A/.test(l.textContent)); const t = l.querySelector("select").selectedOptions[0].text; document.querySelector("#edit").click(); return t; })()`));
    // reorder: move the delay before the amp, ahead of the overdrive
    await js(`(() => { const dt = new DataTransfer(); const src = document.querySelector('.pedal[data-id="${ids[1]}"]'), dst = document.querySelector('.pedal[data-id="${ids[0]}"]');
      src.dispatchEvent(new DragEvent("dragstart", { bubbles: true, dataTransfer: dt })); dst.dispatchEvent(new DragEvent("dragover", { bubbles: true, cancelable: true, dataTransfer: dt }));
      dst.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: dt })); })()`); await sleep(400);
    console.log("after drag: pre =", await js(`[...document.querySelectorAll('#board .lane[data-lane="pre"] .pedal header b')].map((b) => b.textContent).join(", ")`),
      "· post =", await js(`[...document.querySelectorAll('#board .lane[data-lane="post"] .pedal header b')].map((b) => b.textContent).join(", ") || "(none)"`));
    // every pedal type builds
    await js(`(() => { const b = fwsynth.board(); for (const t of ${JSON.stringify(Object.keys(require("node:fs") && {}))}) b.add("post", t); })()`);
    const all = ["comp", "gate", "fuzz", "crush", "wah", "filter", "chorus", "phaser", "tremolo", "vibrato", "pingpong", "room", "hall", "eq", "pitch", "widener", "limiter"];
    for (const t of all) await js(`fwsynth.board().add("post", "${t}")`);
    await sleep(2500);
    const st = await status();
    console.log("all pedal types built:", st.pedals.length, "of", all.length + 2, "· error:", st.pedalError || "none");
    console.log("with everything on:", JSON.stringify(await level()));
    await js(`(() => { const b = fwsynth.board(); })()`);
    await js(`document.querySelector("#boardclear").click()`); await sleep(300);
    for (const t of ["drive", "chorus"]) await js(`fwsynth.board().add("pre", "${t}")`);
    for (const t of ["delay", "hall"]) await js(`fwsynth.board().add("post", "${t}")`);
    await js(`document.querySelector("#boardname").value = "Test board"; document.querySelector("#boardsave").click()`); await sleep(200);
    await js(`document.querySelector("#boardclear").click()`); await sleep(200);
    await js(`(() => { const s = document.querySelector("#boardsel"); s.value = "Test board"; s.dispatchEvent(new Event("change")); })()`); await sleep(500);
    console.log("saved board reloaded:", await js(`[...document.querySelectorAll("#board .pedal header b")].map((b) => b.textContent).join(", ")`));
    win.moveTop(); await sleep(600);
    let img; for (let i = 0; i < 10 && (!img || img.isEmpty()); i++) { if (i) await sleep(400); img = await wc.capturePage(); }
    fs.writeFileSync("pedal-check.png", img.toPNG());
  } catch (e) { console.log("FAILED:", e.message); }
  console.log(errors.length ? "page errors:\n" + errors.join("\n") : "no page errors");
  app.exit(0);
}));
