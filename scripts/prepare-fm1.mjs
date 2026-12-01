// Copies the built fm1-emu page (vendor/fm1-emu/web/dist, from its web/build.sh) into app/fm1 and
// adds the bridge: the shell posts {source:"fwsynth", type:"key"|"enc"|"pot"|"midi"} messages into
// the iframe and the bridge hands them to the page's own input functions (setKey, turn, setPot,
// send). The page keeps its firmware library, file picker and drag-and-drop.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dist = path.join(root, "vendor/fm1-emu/web/dist");
const out = path.join(root, "app/fm1");
if (!fs.existsSync(path.join(dist, "fm1_web.wasm"))) {
  console.error("no build in vendor/fm1-emu/web/dist: run  bash vendor/fm1-emu/web/build.sh  first");
  process.exit(1);
}
// empty it rather than remove it: on Windows a folder a shell sits in can't be removed
fs.mkdirSync(out, { recursive: true });
for (const f of fs.readdirSync(out)) fs.rmSync(path.join(out, f), { recursive: true, force: true });
fs.cpSync(dist, out, { recursive: true });

// The page is a module, so this appended code shares its scope: it calls setKey / turn / setPot /
// send / openLocal / tryStart directly, and wraps showLcd (a function binding, so reassignable)
// to hand each new screen to the shell. The shell shows the screen and the LEDs itself; this page
// runs hidden behind it.
const BRIDGE = `
// ---------------------------------------------------------------- fwsynth bridge (added by fwsynth)
{
  const toShell = (m, transfer) => window.parent.postMessage({ source: "fm1-bridge", ...m }, location.origin, transfer);
  const firmwares = () => toShell({ type: "firmwares", value: fwSel.value,
    options: [...fwSel.querySelectorAll("option")].map((o) => ({ value: o.value, text: o.text, group: o.parentElement.label || "" })),
    info: { name: fw.name || "", version: fw.version || "", author: fw.author || "", license: fw.license || "",
      about: fw.about || "", repo: fw.repo || "" } });
  const showLcdPage = showLcd;
  showLcd = function () {
    showLcdPage();
    const px = (recolour ? lcdOut : lcdRaw).slice();
    toShell({ type: "lcd", px }, [px.buffer]);
  };
  let lastLeds = "";
  setInterval(() => {
    if (leds) {
      const l = Array.from(leds, (v) => Math.round(v * 20) / 20);
      const k = l.join();
      if (k !== lastLeds) { lastLeds = k; toShell({ type: "leds", leds: l }); }
    }
  }, 40);
  setInterval(() => toShell({ type: "status", text: status.textContent }), 500);
  fwSel.addEventListener("change", firmwares);
  addEventListener("message", (e) => {
    const m = e.data;
    if (e.source !== window.parent || !m || m.source !== "fwsynth") return;
    if (m.type === "key") setKey(m.id, !!m.down);
    else if (m.type === "enc") turn(m.i, m.clicks);
    else if (m.type === "pot") setPot(m.value);
    else if (m.type === "midi") send({ type: "midi", bytes: m.bytes });
    else if (m.type === "fw") { fwSel.value = m.id; fwSel.dispatchEvent(new Event("change")); if (!node) tryStart(true); }
    else if (m.type === "open") openLocal(m.file).then(() => { firmwares(); if (!node) tryStart(true); });
    else if (m.type === "start") tryStart(true);
  });
  firmwares();
  toShell({ type: "ready" });
  // started without a click: the app lets audio start on its own
  if (new URLSearchParams(location.search).get("autostart") === "1") tryStart(true);
}
`;
// only the instrument: the shell has its own header, and it owns the MIDI input (on Windows one
// program at a time can open it), so the page's own "Play from" box goes too
const CSS = `
/* fwsynth */
header.site, footer.site, .hero, #release, .library, .guide, .box:has(#midiin) { display: none !important; }
main { padding-top: 12px !important; }
`;

const mainJs = fs.readdirSync(out).find((f) => /^main(\.[\w-]+)?\.js$/.test(f));
if (!mainJs) throw new Error("main.js not found in " + out);
// the emulator's output a little louder (about 10%): a gain between it and the speakers
const GAIN = 1.1;
const mainPath = path.join(out, mainJs);
let main = fs.readFileSync(mainPath, "utf8");
const hookup = "node.connect(ac.destination);";
if (!main.includes(hookup)) throw new Error(`"${hookup}" not found in ${mainJs}: fm1-emu changed, update prepare-fm1.mjs`);
main = main.replace(hookup, `{ const fwsynthGain = ac.createGain(); fwsynthGain.gain.value = ${GAIN}; node.connect(fwsynthGain); fwsynthGain.connect(ac.destination); window.fwsynthOut = fwsynthGain; }`);
fs.writeFileSync(mainPath, main + BRIDGE);
const css = fs.readdirSync(out).find((f) => /^style(\.[\w-]+)?\.css$/.test(f));
if (css) fs.appendFileSync(path.join(out, css), CSS);
console.log(`app/fm1 ready (bridge added to ${mainJs})`);
