// The README's screenshots, staged in an isolated profile (no personal devices, library or presets):
//   npx electron scripts/screenshots.cjs [ollama-model]
// Writes docs/screenshots/*.png. With an Ollama model that can call tools, the Assistant shot is a
// real conversation; without one, that shot is skipped.
process.env.FWSYNTH_TEST = "1";
const { app } = require("electron");
const fs = require("node:fs");
const path = require("node:path");
app.commandLine.appendSwitch("disable-features", "CalculateNativeWinOcclusion");
app.commandLine.appendSwitch("disable-background-timer-throttling");
const model = process.argv.slice(2).find((a) => /:/.test(a) && !/\.cjs$/.test(a));
// an amp model for the rig (--nam=<path to a .nam>): the board then shows the amp head
const namFile = process.argv.slice(2).find((a) => a.startsWith("--nam="))?.slice(6);
const OUT = path.join(__dirname, "..", "docs", "screenshots");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
require("../main.cjs");
let started = false;
setTimeout(() => { console.log("timed out"); app.exit(1); }, 600000);
app.on("browser-window-created", (_e, win) => win.webContents.once("did-finish-load", async () => {
  if (started) return; started = true;
  const wc = win.webContents, js = (s) => wc.executeJavaScript(s);
  wc.setAudioMuted(true);
  const until = async (src, ms = 30000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await js(src).catch(() => false)) return; await sleep(100); } throw new Error("timed out: " + src); };
  const call = async (name, args = {}) => { const r = await js(`fwsynthAgent.call(${JSON.stringify(name)}, ${JSON.stringify(args)})`); if (r.error) throw new Error(`${name}: ${r.error}`); return r.result; };
  const shot = async (name, sel) => {
    win.moveTop(); await sleep(700);
    let rect;
    if (sel) { const r = await js(`(() => { const b = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return { x: Math.floor(b.x), y: Math.floor(b.y), width: Math.ceil(b.width), height: Math.ceil(b.height) }; })()`); rect = r; }
    const img = await wc.capturePage(rect);
    fs.writeFileSync(path.join(OUT, name + ".png"), img.toPNG());
    console.log("wrote", name + ".png", img.getSize());
  };
  const sections = async (open) => {
    for (const id of ["fw", "engine", "amp", "board", "controls"]) await call("show_section", { section: id, open: open.includes(id) }).catch(() => {});
    await sleep(700); await js(`document.querySelector('#deck').scrollTop = 0`); await sleep(200);
  };
  try {
    fs.mkdirSync(OUT, { recursive: true });
    win.setSize(1600, 1000); win.center();
    await js(`localStorage.clear(); localStorage.setItem("fwsynth.mode", '"fm1"'); location.reload()`).catch(() => {});
    await sleep(1500);
    await until(`!!window.fwsynthAgent && document.querySelector('#fw').options.length > 2 && document.querySelector('#lcdnote').textContent === ""`, 60000);

    // a board to show off: drive and compression before the amp, modulation and space after the cab
    for (const [type, knobs] of [["comp", {}], ["drive", {}], ["chorus", {}], ["pingpong", {}], ["hall", {}]])
      await call("add_pedal", { type, knobs }).catch((e) => console.log("  (pedal)", e.message));
    await call("set_master", { percent: 100 });
    if (namFile) {
      const text = fs.readFileSync(namFile, "utf8");
      await js(`fwsynth.addFile(new File([${JSON.stringify(text)}], ${JSON.stringify(path.basename(namFile))}), "nam")`);
      await call("set_amp", { on: true, drive_db: 3 });
    }

    // 1. Community mode: a firmware, its screen, the sections
    await call("set_firmware", { firmware: "Felucca" }).catch(() => {});
    await sections(["fw", "amp", "board"]);
    await call("play_notes", { notes: ["C4"], duration_ms: 1500 });
    await shot("community");

    // 2. the pedalboard up close, wide enough for the whole rig
    win.setSize(2100, 1000); await sleep(500);
    await sections(["board"]);
    await shot("pedalboard", "#sec-board");
    win.setSize(1600, 1000); await sleep(500);

    // 3. DX7 mode: the voice editor, a chord held and named
    await call("set_mode", { mode: "dx7" });
    await call("load_dx7_patch", { name: "E.PIANO" }).catch(() => {});
    await sections(["engine", "amp", "board"]);
    await call("hold_notes", { notes: ["C3", "E4", "G4", "B4", "D5"] }); await sleep(900);
    await shot("dx7");
    await call("release_notes", {});

    // 4. the Assistant, in a real conversation with a local model
    if (model) {
      await call("clear_pedals", {}); await call("set_mode", { mode: "fm1" }); await call("set_firmware", { firmware: "Felucca" }).catch(() => {});
      await sections(["fw", "board"]);
      await js(`window.fwsynthNative.agent.set({ provider: "ollama", model: { provider: "ollama", id: ${JSON.stringify(model)} } })`);
      await js(`document.querySelector('#agentbtn').click()`); await until(`document.body.classList.contains('agent-open')`);
      await js(`document.querySelector('#agsettings').hidden = true`);
      for (const q of ["Add a warm chorus and a big hall reverb after the cab.", "What's the little screen on the right?"]) {
        await js(`document.querySelector('#aginput').value = ${JSON.stringify(q)}; document.querySelector('#agform').requestSubmit()`);
        await sleep(800); await until(`!document.querySelector('#agent').classList.contains('busy')`, 240000);
      }
      await js(`document.querySelector('#aglog').scrollTop = 1e6`);
      await shot("assistant");
      await js(`document.querySelector('#agclose').click()`);
    } else console.log("(no model given: the Assistant shot is skipped)");

    // 5. Live mode: saved sounds as big tiles
    for (const n of ["Intro pad", "Verse keys", "Chorus lead", "Bridge bells", "Outro drone"]) await call("save_preset", { name: n });
    await call("load_preset", { name: "Verse keys" });
    await js(`document.querySelector('#livebtn').click()`); await until(`!document.querySelector('#live').hidden`); await sleep(1200);
    await shot("live");
    await js(`document.querySelector('#liveexit').click()`).catch(() => {});
  } catch (e) { console.log("FAIL:", e.message); app.exit(1); return; }
  app.exit(0);
}));
