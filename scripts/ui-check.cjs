// The controls menu, learning from any controller, the keyboard, performance presets, setlists,
// live mode, the aux input and the offline cache, in the real app.
//   npx electron scripts/ui-check.cjs          (saves ui-check.png and ui-live.png)
process.env.FWSYNTH_TEST = "1";
const { app } = require("electron");
app.commandLine.appendSwitch("disable-features", "CalculateNativeWinOcclusion"); // keep painting when covered
app.commandLine.appendSwitch("disable-background-timer-throttling");
app.commandLine.appendSwitch("disable-renderer-backgrounding");
app.commandLine.appendSwitch("use-fake-device-for-media-stream"); // an audio input to test the aux with
const fs = require("node:fs");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const errors = [];
app.on("web-contents-created", (_e, wc) => wc.on("console-message", (_ev, level, msg, line, src) => { if (level >= 3) errors.push(`${src}:${line} ${msg}`); }));
require("../main.cjs");
let started = false;
app.on("browser-window-created", (_e, win) => win.webContents.once("did-finish-load", async () => {
  if (started) return; started = true;
  const wc = win.webContents, js = (s) => wc.executeJavaScript(s);
  wc.setBackgroundThrottling(false);
  const shot = async (name) => { win.moveTop(); await sleep(600); let img; for (let i = 0; i < 10 && (!img || img.isEmpty()); i++) { if (i) await sleep(400); img = await wc.capturePage(); } fs.writeFileSync(name, img.toPNG()); };
  try {
    await js(`indexedDB.deleteDatabase("fwsynth"); localStorage.clear(); localStorage.setItem("fwsynth.mode", '"fm1"'); location.reload()`).catch(() => {});
    await sleep(12000);
    const $t = (s) => js(`document.querySelector(${JSON.stringify(s)})?.textContent`);
    console.log("title:", await js("document.title"), "· groups:", await js(`[...document.querySelectorAll("#menu .grp h4")].map((h) => h.textContent).join(", ")`));
    console.log("ENV item:", await $t('.mi[data-t="btn:4"]'));
    // an MPK pad (note 36 ch 10) -> ENV: the item is held down, and the last-input line says so
    await js(`fwsynth.handle([0x99, 36, 100], "MPK mini")`); await sleep(100);
    console.log("pad down -> ENV item down:", await js(`document.querySelector('.mi[data-t="btn:4"]').classList.contains("down")`), "·", await $t("#lastin"));
    await js(`fwsynth.handle([0x89, 36, 0], "MPK mini")`);
    // a controller with other pads: unbound note -> plays; learn it onto FX via right-click
    await js(`fwsynth.handle([0x90, 44, 100], "Other pads"); fwsynth.handle([0x80, 44, 0], "Other pads")`);
    console.log("unbound pad:", await $t("#lastin"));
    await js(`document.querySelector('.mi[data-t="btn:2"]').dispatchEvent(new MouseEvent("contextmenu", { bubbles: true }))`);
    console.log("arming:", await $t("#hint"));
    await js(`fwsynth.handle([0x90, 44, 100], "Other pads")`); await sleep(100);
    console.log("learned:", await $t("#hint"), "· binding", JSON.stringify(await js(`fwsynth.binds().fm1["btn:2"]`)));
    await js(`fwsynth.handle([0x80, 44, 0], "Other pads"); fwsynth.handle([0x90, 44, 100], "Other pads")`); await sleep(100);
    console.log("pad now -> FX:", await $t("#lastin"), "· same note from another device:", await js(`fwsynth.handle([0x80, 44, 0], "Other pads"); fwsynth.handle([0x90, 44, 100], "Keys"); document.querySelector("#lastin").textContent`));
    // a foot controller's program change -> next preset
    await js(`document.querySelector('.mi[data-t="g:perf:1"]').dispatchEvent(new MouseEvent("contextmenu", { bubbles: true }))`);
    await js(`fwsynth.handle([0xc0, 3], "Chocolate")`);
    console.log("foot switch learned:", await $t("#hint"));
    // keyboard: a mouse click plays a note
    await js(`(() => { const k = document.querySelector('#keys [data-note="60"]'); k.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0 })); })()`); await sleep(100);
    console.log("keys:", await js(`document.querySelectorAll("#keys .wk").length`), "white ·", "C4 down after click:", await js(`document.querySelector('#keys [data-note="60"]').classList.contains("down")`));
    await js(`dispatchEvent(new PointerEvent("pointerup"))`);
    await shot("ui-check.png");
    // presets: save A (felucca, no pedals), add a pedal and save B, then switch
    const fw0 = await js(`document.querySelector("#fw").value`);
    await js(`fwsynth.perf(); document.querySelector("#perfnew").click()`); await sleep(200);
    await js(`(() => { const d = document.querySelector("#askdlg"); d.querySelector("input").value = "Clean"; d.close("ok"); })()`); await sleep(300);
    await js(`fwsynth.board().add("post", "delay")`); await sleep(400);
    await js(`document.querySelector("#perfnew").click()`); await sleep(200);
    await js(`(() => { const d = document.querySelector("#askdlg"); d.querySelector("input").value = "Delay"; d.close("ok"); })()`); await sleep(300);
    console.log("presets:", await js(`[...document.querySelectorAll("#perfsel option")].map((o) => o.text).join(" | ")`));
    await js(`fwsynth.handle([0xc0, 3], "Chocolate")`); await sleep(1200); // -> next (wraps to Clean)
    console.log("foot switch -> preset:", await js(`document.querySelector("#perfsel").selectedOptions[0].text`), "· pedals now:", await js(`document.querySelectorAll("#board .pedal").length`), "· fw", fw0, "->", await js(`document.querySelector("#fw").value`));
    // a setlist of the two
    await js(`document.querySelector("#setedit").click()`); await sleep(200);
    await js(`document.querySelector("#setadd").click(); document.querySelector("#setadd").click()`);
    await js(`(() => { const s = [...document.querySelectorAll("#setsongs select")]; const ids = [...document.querySelectorAll("#perfsel option")].filter((o) => o.value).map((o) => o.value);
      s[0].value = ids[1]; s[0].dispatchEvent(new Event("change")); s[1].value = ids[0]; s[1].dispatchEvent(new Event("change"));
      const n = [...document.querySelectorAll("#setsongs input")]; n[0].value = "Opener"; n[0].dispatchEvent(new Event("input")); document.querySelector("#setdlg").close(); })()`);
    await js(`(() => { const s = document.querySelector("#setsel"); s.value = s.options[1].value; s.dispatchEvent(new Event("change")); })()`); await sleep(1200);
    console.log("setlist:", await $t("#perfnow"), "· pedals", await js(`document.querySelectorAll("#board .pedal").length`));
    await js(`document.querySelector("#perfnext").click()`); await sleep(1000);
    console.log("next song:", await $t("#perfnow"), "· pedals", await js(`document.querySelectorAll("#board .pedal").length`));
    // DX7 preset across a mode switch
    await js(`document.querySelector('#modes [data-mode="dx7"]').click()`); await sleep(3500);
    await js(`document.querySelector("#engine").contentWindow.postMessage({ source: "fwsynth", type: "choose", bank: 0, preset: 5 }, location.origin)`); await sleep(500);
    await js(`document.querySelector("#perfnew").click()`); await sleep(200);
    await js(`(() => { const d = document.querySelector("#askdlg"); d.querySelector("input").value = "Keys"; d.close("ok"); })()`); await sleep(300);
    await js(`(() => { const s = document.querySelector("#perfsel"); s.value = s.options[1].value; s.dispatchEvent(new Event("change")); })()`); await sleep(9000);
    console.log("back to a Community preset: mode", await js(`localStorage.getItem("fwsynth.mode")`), "· fw", await js(`document.querySelector("#fw").value`));
    await js(`(() => { const s = document.querySelector("#perfsel"); s.value = s.options[3].value; s.dispatchEvent(new Event("change")); })()`); await sleep(4000);
    console.log("DX7 preset: mode", await js(`localStorage.getItem("fwsynth.mode")`), "· patch", await js(`document.querySelector("#engine").contentWindow.document.querySelector("#preset")?.value`));
    // aux input (Chromium's fake input device) through its own chain
    await js(`document.querySelector("#auxon").click()`); await sleep(2500);
    console.log("aux:", JSON.stringify((await js(`fwsynth.fx()`)).aux), "· input", await js(`document.querySelector("#auxdev").selectedOptions[0]?.text`), "· peak over 2 s", await js(`(async () => { let p = 0; for (let i = 0; i < 40; i++) { p = Math.max(p, document.querySelector("#engine").contentWindow.fwsynthFx.auxLevel()); await new Promise((r) => setTimeout(r, 50)); } return p.toFixed(3); })()`));
    await js(`document.querySelector('#chainsel [data-chain="aux"]').click(); fwsynth.board().add("pre", "drive")`); await sleep(800);
    console.log("aux chain pedals:", JSON.stringify((await js(`fwsynth.fx()`)).aux.pedals), "· synth chain pedals:", JSON.stringify((await js(`fwsynth.fx()`)).pedals));
    // live mode
    await js(`document.querySelector("#livebtn").click()`); await sleep(800);
    console.log("live:", await $t("#livesong"), "·", await $t("#livepreset"), "· tiles", await js(`document.querySelectorAll("#livelist .tile").length`), "· toggles", await js(`[...document.querySelectorAll("#livetoggles .ltog")].map((b) => b.textContent).join(",")`));
    await shot("ui-live.png");
    await js(`document.querySelector("#liveexit").click()`);
    // offline cache
    console.log("service worker:", await js(`navigator.serviceWorker.getRegistration().then((r) => r?.active?.state || "none")`));
  } catch (e) { console.log("FAILED:", e.message); }
  console.log(errors.length ? "page errors:\n" + errors.join("\n") : "no page errors");
  app.exit(0);
}));
