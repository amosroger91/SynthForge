// Does a chord reach the firmware? Plays C4 alone, then C4+E4+G4, through the shell's MIDI
// path into a firmware, and looks for each note's pitch in the emulator's audio output.
//   npx electron scripts/poly-check.cjs [firmware id]     (default fm106, a 6-voice Juno)
process.env.FWSYNTH_TEST = "1";
const { app } = require("electron");
const fw = process.argv.slice(2).find((a) => !a.startsWith("-") && !a.endsWith(".cjs")) || "fm106";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
require("../main.cjs");
app.on("browser-window-created", (_e, win) => {
  win.webContents.once("did-finish-load", async () => {
    const js = (s) => win.webContents.executeJavaScript(s);
    const midi = (...b) => js(`fwsynth.handle(${JSON.stringify(b)})`);
    await js(`localStorage.setItem("fwsynth.mode", '"fm1"'); localStorage.setItem("fwsynth.midich", "0");
      localStorage.removeItem("fwsynth.voices.${fw}"); location.reload()`).catch(() => {});
    await sleep(6000);
    const picked = await js(`(() => { const s = document.querySelector("#fw"); const o = [...s.options].find((o) => o.value === ${JSON.stringify(fw)});
      if (!o) return null; s.value = o.value; s.dispatchEvent(new Event("change")); return o.text; })()`);
    if (!picked) { console.log(`${fw} is not in the list`); return app.exit(2); }
    await sleep(14000);
    console.log("firmware:", picked, "·", await js(`document.querySelector("#emustatus").textContent`));
    // an analyser on the emulator's output
    await js(`(() => { const f = document.querySelector("#engine").contentWindow, out = f.fwsynthOut;
      window.an = out.context.createAnalyser(); an.fftSize = 32768; out.connect(an); window.sr = out.context.sampleRate; })()`);
    const level = (hz) => `(() => { const d = new Float32Array(an.frequencyBinCount); an.getFloatFrequencyData(d);
      const bin = Math.round(${hz} * an.fftSize / sr); let m = -200; for (let i = bin - 3; i <= bin + 3; i++) m = Math.max(m, d[i]); return Math.round(m); })()`;
    const PITCH = { C4: 261.63, E4: 329.63, G4: 392.0 };
    const measure = async (label) => {
      const r = {};
      for (const [n, hz] of Object.entries(PITCH)) r[n] = await js(level(hz));
      console.log(label.padEnd(12), Object.entries(r).map(([n, v]) => `${n} ${v} dB`).join("   "));
      return r;
    };
    await measure("silence");
    await midi(0x90, 60, 110);
    await sleep(1200);
    const one = await measure("C4 alone");
    await midi(0x80, 60, 0);
    await sleep(1500);
    const badgeNow = () => js(`document.querySelector("#fwbar .vbadge").textContent + (document.body.classList.contains("over") ? " (keys red)" : "")`);
    console.log("badge before the chord:", await badgeNow(), "· stored", await js(`localStorage.getItem("fwsynth.voices.${fw}")`), "· fw", await js(`document.querySelector("#fw").value`));
    await midi(0x90, 60, 110); await midi(0x90, 64, 110); await midi(0x90, 67, 110);
    await sleep(1200);
    const chord = await measure("C4+E4+G4");
    console.log("measuring now:", JSON.stringify(await js(`fwsynth.measureVoices()`)));
    console.log("badge with the chord held:", await badgeNow());
    if (process.argv.includes("--shot")) {
      const fs = require("node:fs"), path = require("node:path");
      fs.writeFileSync(path.join(__dirname, "..", "smoke-voices.png"), (await win.webContents.capturePage()).toPNG());
    }
    for (const n of [60, 64, 67]) await midi(0x80, n, 0);
    const rise = (n) => chord[n] - one[n];
    console.log(`E4 rose ${rise("E4")} dB and G4 ${rise("G4")} dB when the chord was played:`,
      rise("E4") > 15 && rise("G4") > 15 ? "all three notes sound (polyphonic)" : "the extra notes did not sound");
    app.exit(0);
  });
});
