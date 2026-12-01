// What makes a firmware sound? Measures its output level after: a MIDI note on each channel,
// an FM-1 panel key, and PLAY.
//   npx electron scripts/sound-probe.cjs [firmware id]     (default x0x)
process.env.FWSYNTH_TEST = "1";
const { app } = require("electron");
const fw = process.argv.slice(2).find((a) => !a.endsWith(".cjs")) || "x0x";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
require("../main.cjs");
app.on("browser-window-created", (_e, win) => {
  win.webContents.once("did-finish-load", async () => {
    const js = (s) => win.webContents.executeJavaScript(s);
    await js(`localStorage.setItem("fwsynth.mode", '"fm1"'); localStorage.setItem("fwsynth.midich", "0"); location.reload()`).catch(() => {});
    await sleep(6000);
    await js(`(() => { const s = document.querySelector("#fw"); s.value = ${JSON.stringify(fw)}; s.dispatchEvent(new Event("change")); })()`);
    await sleep(14000);
    console.log("firmware:", await js(`document.querySelector("#emustatus").textContent`));
    await js(`(() => { const f = document.querySelector("#engine").contentWindow, out = f.fwsynthOut;
      window.an = out.context.createAnalyser(); an.fftSize = 4096; out.connect(an);
      window.post = (m) => f.postMessage(Object.assign({ source: "fwsynth" }, m), location.origin);
      window.peak = async (ms) => { const d = new Float32Array(an.fftSize); let p = 0; const end = performance.now() + ms;
        while (performance.now() < end) { an.getFloatTimeDomainData(d); for (const v of d) p = Math.max(p, Math.abs(v)); await new Promise((r) => setTimeout(r, 20)); }
        return p ? (20 * Math.log10(p)).toFixed(1) + " dB" : "silent"; }; })()`);
    const try_ = async (label, on, off) => { await js(on); const r = await js(`peak(700)`); if (off) await js(off); await sleep(400); console.log(label.padEnd(30), r); };
    console.log("idle".padEnd(30), await js(`peak(700)`));
    for (let ch = 0; ch < 16; ch++)
      await try_(`MIDI note C4 on channel ${ch + 1}`, `post({ type: "midi", bytes: [${0x90 | ch}, 60, 110] })`, `post({ type: "midi", bytes: [${0x80 | ch}, 60, 0] })`);
    await try_("panel white key C4 (id 21)", `post({ type: "key", id: 21, down: true })`, `post({ type: "key", id: 21, down: false })`);
    await try_("panel black key C#4 (id 22)", `post({ type: "key", id: 22, down: true })`, `post({ type: "key", id: 22, down: false })`);
    await try_("PLAY", `post({ type: "key", id: 12, down: true })`, `post({ type: "key", id: 12, down: false })`);
    await try_("…playing, after PLAY", `0`, null);
    app.exit(0);
  });
});
