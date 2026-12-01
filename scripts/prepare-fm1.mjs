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

const BRIDGE = `
// ---------------------------------------------------------------- fwsynth bridge (added by fwsynth)
addEventListener("message", (e) => {
  const m = e.data;
  if (e.source !== window.parent || !m || m.source !== "fwsynth") return;
  if (m.type === "key") setKey(m.id, !!m.down);
  else if (m.type === "enc") turn(m.i, m.clicks);
  else if (m.type === "pot") setPot(m.value);
  else if (m.type === "midi") send({ type: "midi", bytes: m.bytes });
  else if (m.type === "start") document.getElementById("start")?.click();
});
window.parent.postMessage({ source: "fm1-bridge", type: "ready" }, "*");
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
fs.appendFileSync(path.join(out, mainJs), BRIDGE);
const css = fs.readdirSync(out).find((f) => /^style(\.[\w-]+)?\.css$/.test(f));
if (css) fs.appendFileSync(path.join(out, css), CSS);
console.log(`app/fm1 ready (bridge added to ${mainJs})`);
