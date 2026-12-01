// Smoke test: starts the app hidden and plays it through the shell's MIDI handler, as the MPK
// would; saves a screenshot and prints page errors (warnings ignored).
//   npx electron scripts/smoke.cjs            DX7: a note, K8 -> algorithm, pad A3 -> OP3   (smoke.png)
//   npx electron scripts/smoke.cjs fm1 [fw]   firmware: starts on its own, switches to fw (default
//                                             x0x), plays keys, a pad and knobs      (smoke-fm1.png)
process.env.FWSYNTH_TEST = "1";
const { app } = require("electron");
app.commandLine.appendSwitch("disable-features", "CalculateNativeWinOcclusion"); // keep painting when covered
app.commandLine.appendSwitch("disable-background-timer-throttling");
app.commandLine.appendSwitch("disable-renderer-backgrounding");
const path = require("node:path");
const fs = require("node:fs");
const mode = process.argv.includes("fm1") ? "fm1" : "dx7";
const fw = process.argv[process.argv.indexOf("fm1") + 1] || "x0x";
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
    const midi = (...bytes) => js(`fwsynth.handle(${JSON.stringify(bytes)})`);
    const text = (sel) => js(`document.querySelector(${JSON.stringify(sel)})?.textContent`);
    await js(`localStorage.setItem("fwsynth.mode", '"${mode}"'); location.reload()`).catch(() => {});
    await sleep(4000);
    if (mode === "dx7") {
      console.log("before:", await text("#hint"));
      await midi(0x90, 60, 100);
      await midi(0xb0, 8, 127);                    // K8: algorithm
      await midi(0x99, 38, 100);                   // pad A3: edit OP3
      await sleep(800);
      console.log("after: ", await text("#hint"));
      // chords: C4 and E4 held -> suggestions with the missing keys in blue; add G4 -> "C"
      await midi(0x90, 64, 100);
      await sleep(200);
      console.log("C+E: name", JSON.stringify(await text("#chordname")), "· suggestions", await js(`[...document.querySelectorAll(".chip")].map((c) => c.textContent).join(", ")`),
        "· blue keys", await js(`[...document.querySelectorAll("#keys .ghost")].map((k) => k.dataset.note).join(",")`));
      await midi(0x90, 67, 100);
      await sleep(200);
      console.log("C+E+G: name", JSON.stringify(await text("#chordname")), "· suggestions", await js(`[...document.querySelectorAll(".chip")].map((c) => c.textContent).join(", ")`));
    } else {
      await sleep(8000);                           // it starts on its own
      console.log("started:", await text("#emustatus"));
      const picked = await js(`(() => { const s = document.querySelector("#fw");
        const o = [...s.options].find((o) => o.value === ${JSON.stringify(fw)});
        if (!o) return "not in list (" + s.options.length + " options)";
        s.value = o.value; s.dispatchEvent(new Event("change")); return o.text; })()`);
      console.log("switched to:", picked);
      await sleep(10000);
      console.log("running:", await text("#emustatus"));
      await midi(0x90, 60, 100); await midi(0x90, 64, 90);          // keys held
      await midi(0x99, 40, 100);                                    // pad A5 (EDIT) held
      for (let v = 64; v <= 90; v += 2) await midi(0xb0, 1, v);     // K1 turned (KNOB1)
      await midi(0xb0, 8, 100);                                     // K8 (MASTER)
      await midi(0xe0, 0, 100);                                     // bend up
      await sleep(1500);
      console.log("screen frames arrived:", await js(`document.querySelector("#lcdnote").textContent === ""`));
      console.log("channel for this firmware:", await js(`document.querySelector("#midich").value`), "· stored:", await js(`JSON.stringify(Object.fromEntries(Object.keys(localStorage).filter((k) => k.includes("midich")).map((k) => [k, localStorage[k]])))`));
      await midi(0x80, 60, 0); await midi(0x80, 64, 0); await midi(0x89, 40, 0);
      await sleep(1500);
      const peak = `(() => { const a = document.querySelector("#engine").contentWindow.fwsynthOut, an = a.context.createAnalyser(); an.fftSize = 4096; a.connect(an);
        return new Promise((ok) => setTimeout(() => { const d = new Float32Array(4096); an.getFloatTimeDomainData(d); let p = 0; for (const v of d) p = Math.max(p, Math.abs(v)); ok(p ? (20 * Math.log10(p)).toFixed(1) + " dB" : "silent"); }, 300)); })()`;
      await midi(0x90, 60, 110);                                    // a key on channel 1, as the MPK sends it
      console.log("a key on ch 1 ->", await js(peak), "· hint:", JSON.stringify(await text("#hint")));
      const monoBefore = await js(`document.querySelector("#monotoggle").classList.contains("on")`);
      if (!monoBefore) await js(`document.querySelector("#monotoggle").click()`);
      await midi(0x90, 64, 110);
      await sleep(300);
      console.log("Mono on, two keys held -> badge", await text("#fwbar .vbadge"), "· keys red:", await js(`document.body.classList.contains("over")`));
      await js(`document.querySelector("#monotoggle").click()`);
      await sleep(200);
      console.log("Mono off, two keys held -> badge", await text("#fwbar .vbadge"), "· keys red:", await js(`document.body.classList.contains("over")`));
      // recording device: the Install offer when there's no VB-Audio cable, else "Record ..."
      console.log("install offer shown:", await js(`!document.querySelector("#cableoffer").hidden`), "· native bridge:", await js(`typeof window.fwsynthNative?.installCable`),
        "· rec info:", JSON.stringify(await js(`document.querySelector("#recinfo").hidden ? "" : document.querySelector("#recinfo").textContent.trim()`)));
      console.log("hear on:", JSON.stringify(await js(`fwsynth.hear()`)), "· options:", await js(`[...document.querySelectorAll("#hearon option")].map((o) => o.text).join(" | ")`));
      console.log("send to (default):", await js(`document.querySelector("#sendto").selectedOptions[0].text`), JSON.stringify(await js(`fwsynth.send()`)));
      // Send to: the outputs listed, the second one picked
      console.log("outputs:", await js(`[...document.querySelectorAll("#sendto option")].map((o) => o.text).join(" | ")`));
      await js(`(() => { const s = document.querySelector("#sendto"); s.value = s.options[Math.min(2, s.options.length - 1)].value; s.dispatchEvent(new Event("change")); })()`);
      await sleep(1500);
      console.log("sending to:", await js(`document.querySelector("#sendto").selectedOptions[0].text`), "· playing:",
        JSON.stringify(await js(`fwsynth.send()`)));
      console.log("keys drawn down:", await js(`document.querySelectorAll("#keys .down").length`),
        "· pads down:", await js(`document.querySelectorAll(".pad.down").length`));
    }
    const img = await wc.capturePage();
    fs.writeFileSync(path.join(__dirname, "..", mode === "dx7" ? "smoke.png" : "smoke-fm1.png"), img.toPNG());
    console.log(errors.length ? "errors:\n" + errors.join("\n") : "no page errors");
    app.exit(errors.length ? 1 : 0);
  });
});
