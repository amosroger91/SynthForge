// The promo video, recorded from the real app in an isolated profile (no personal devices,
// library or presets):
//   npx electron scripts/promo.cjs <ollama-model> --nam=<model.nam> [--out=<dir>]
// Needs ffmpeg on PATH and VB-CABLE (the "SynthForge" recording device): the app plays into the
// cable only (Hear on), so nothing comes out of the speakers, and ffmpeg records the window and
// the cable in one synced take. Captions, title cards and the phone mockup are drawn into the
// page. Writes take.mkv plus marks.json (when each scene starts, and the waits to cut); then
//   node scripts/promo-edit.cjs <dir>
// makes the final promo.mp4.
process.env.FWSYNTH_TEST = "1";
const { app } = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");
app.commandLine.appendSwitch("disable-features", "CalculateNativeWinOcclusion");
app.commandLine.appendSwitch("disable-background-timer-throttling");
const args = process.argv.slice(2);
const model = args.find((a) => /:/.test(a) && !a.startsWith("--"));
const namFile = args.find((a) => a.startsWith("--nam="))?.slice(6);
const OUT = path.resolve(args.find((a) => a.startsWith("--out="))?.slice(6) || path.join(__dirname, "..", "docs", "promo"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
require("../main.cjs");
let started = false;
setTimeout(() => { console.log("timed out"); app.exit(1); }, 900000);

// ---------------------------------------------------------------- what's drawn over the app
const CSS = `
body.live > #promo#promo:not(#none) { display: block !important; } /* (Live mode hides everything but itself) */
#promo { position: fixed; inset: 0; z-index: 2147483000; pointer-events: none; font-family: "Segoe UI", system-ui, sans-serif; }
#promo .card { position: absolute; inset: 0; display: grid; place-items: center; text-align: center; color: #fff;
  background: radial-gradient(ellipse at 50% 40%, rgba(40,28,70,.86), rgba(8,9,12,.97)); backdrop-filter: blur(14px);
  opacity: 0; transition: opacity .6s ease; }
#promo .card.on { opacity: 1; }
#promo .card img { width: 620px; filter: drop-shadow(0 10px 40px rgba(120,80,255,.45)); }
#promo .card h1 { margin: 26px 0 0; font-size: 64px; font-weight: 800; letter-spacing: -.01em; }
#promo .card h1 em { font-style: normal; background: linear-gradient(90deg, #ff9f1c, #ff5fa2 50%, #7c6cff); -webkit-background-clip: text; color: transparent; }
#promo .card p { margin: 14px 0 0; font-size: 28px; color: #c9cede; }
#promo .card .url { margin-top: 30px; font-size: 26px; color: #7fd3ef; font-weight: 600; }
#promo .cap { position: absolute; left: 50%; bottom: 168px; transform: translate(-50%, 30px); opacity: 0; transition: all .45s cubic-bezier(.2,.8,.2,1);
  background: rgba(10,11,15,.86); border: 1px solid rgba(255,255,255,.12); border-radius: 22px; padding: 22px 40px 24px; text-align: center;
  box-shadow: 0 20px 60px rgba(0,0,0,.55); backdrop-filter: blur(10px); white-space: nowrap; }
#promo .cap.on { opacity: 1; transform: translate(-50%, 0); }
#promo .cap b { display: block; color: #fff; font-size: 46px; font-weight: 800; letter-spacing: -.01em; }
#promo .cap b em { font-style: normal; color: #ff9f1c; }
#promo .cap span { display: block; color: #aab2c2; font-size: 24px; margin-top: 6px; }
#promo .cap.top { bottom: auto; top: 86px; }
#promo .phone { position: absolute; right: 70px; top: 230px; width: 880px; height: 426px; border-radius: 52px; background: #050506; padding: 18px 26px;
  box-shadow: 0 0 0 3px #2a2c33, 0 30px 90px rgba(0,0,0,.7); transform: translateX(120%) rotate(4deg); transition: transform .7s cubic-bezier(.2,.8,.2,1); }
#promo .phone.on { transform: none; }
#promo .phone iframe { width: 100%; height: 100%; border: 0; border-radius: 30px; background: #121418; }
#promo .phone::before { content: ""; position: absolute; left: 8px; top: 50%; width: 6px; height: 70px; margin-top: -35px; border-radius: 3px; background: #1d1f25; }
#promo .glow { position: absolute; border-radius: 14px; box-shadow: 0 0 0 4px #ff9f1c, 0 0 40px rgba(255,159,28,.6); opacity: 0; transition: opacity .4s; }
#promo .glow.on { opacity: 1; }
#phoneurl { filter: blur(6px); }
`;
const TOUCH_CSS = `.touch { position: fixed; width: 54px; height: 54px; margin: -27px 0 0 -27px; border-radius: 50%; background: rgba(255,255,255,.35);
  border: 2px solid rgba(255,255,255,.8); pointer-events: none; z-index: 99; transition: opacity .25s, transform .25s; } .touch.up { opacity: 0; transform: scale(1.6); }`;

app.on("browser-window-created", (_e, win) => win.webContents.once("did-finish-load", async () => {
  if (started) return; started = true;
  const wc = win.webContents, js = (s) => wc.executeJavaScript(s);
  const until = async (src, ms = 30000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await js(src).catch(() => false)) return; await sleep(80); } throw new Error("timed out: " + src); };
  const call = async (name, a = {}) => { const r = await js(`fwsynthAgent.call(${JSON.stringify(name)}, ${JSON.stringify(a)})`); if (r.error) throw new Error(`${name}: ${r.error}`); return r.result; };
  const play = (name, a) => js(`fwsynthAgent.call(${JSON.stringify(name)}, ${JSON.stringify(a)})`); // (not awaited: it plays on while the scene goes on)
  const sections = async (open) => {
    for (const id of ["fw", "engine", "amp", "board", "controls"]) await call("show_section", { section: id, open: open.includes(id) }).catch(() => {});
    await sleep(500); await js(`document.querySelector('#deck').scrollTop = 0`);
  };
  const cap = (title, sub = "", top = false) => js(`(() => { const c = document.querySelector('#promo .cap'); c.classList.remove('on');
    setTimeout(() => { c.innerHTML = ${JSON.stringify(`<b>${title}</b>${sub ? `<span>${sub}</span>` : ""}`)}; c.classList.toggle('top', ${top}); c.classList.add('on'); }, 250); })()`);
  const capOff = () => js(`document.querySelector('#promo .cap').classList.remove('on')`);
  const card = (html) => js(`(() => { const c = document.querySelector('#promo .card'); c.innerHTML = ${JSON.stringify(html)}; c.classList.add('on'); })()`);
  const cardOff = () => js(`document.querySelector('#promo .card').classList.remove('on')`);

  // ffmpeg: the window and the cable, together
  let rec = null, outUs = 0, outAt = 0;
  const marks = [];
  const mark = (name) => { const t = (outUs / 1e6) + (Date.now() - outAt) / 1000; marks.push({ name, t: +t.toFixed(3) }); console.log(`  ${t.toFixed(2)}s  ${name}`); };
  const BEAT = 60000 / 90;                                    // 90 BPM
  const CHORDS = [["A3", "C4", "E4"], ["F3", "A3", "C4"], ["C4", "E4", "G4"], ["G3", "B3", "D4"]];
  const loop = (n, extra = {}) => ({ bpm: 90, gate: 0.95, velocity: 84, steps: Array.from({ length: 4 * n }, (_, i) => ({ notes: CHORDS[i % 4], beats: 4 })), ...extra });

  try {
    fs.mkdirSync(OUT, { recursive: true });
    await js(`localStorage.clear(); localStorage.setItem("fwsynth.mode", '"fm1"'); location.reload()`).catch(() => {});
    await sleep(1500);
    await until(`!!window.fwsynthAgent && document.querySelector('#fw').options.length > 2 && document.querySelector('#lcdnote').textContent === ""`, 90000);

    // sound into the cable only
    await until(`document.querySelector('#hearon').options.length > 1`, 15000).catch(() => {});
    console.log("outputs:", await js(`[...document.querySelector('#hearon').options].map((o) => o.text).join(' | ')`));
    // (Hear on never lists the cable, so it's added for this take: the engine then plays into it alone)
    const hear = await js(`(async () => { const d = (await navigator.mediaDevices.enumerateDevices()).find((d) => d.kind === "audiooutput" && /vb-audio|cable input|synthforge/i.test(d.label) && d.deviceId !== "default" && d.deviceId !== "communications");
      if (!d) return null; const s = document.querySelector('#hearon'); const o = new Option(d.label, d.deviceId); s.append(o); s.value = d.deviceId; return d.label; })()`);
    if (!hear) throw new Error("no VB-CABLE output to play into");
    console.log("hear on:", hear);

    // the stage: amp, saved sounds for Live, the overlay
    if (namFile) await js(`fwsynth.addFile(new File([${JSON.stringify(fs.readFileSync(namFile, "utf8"))}], ${JSON.stringify(path.basename(namFile))}), "nam")`);
    await call("set_amp", { on: false });
    await call("set_master", { percent: 100 });
    await js(`(() => { const st = document.createElement('style'); st.textContent = ${JSON.stringify(CSS)}; document.head.append(st);
      const p = document.createElement('div'); p.id = 'promo'; p.innerHTML = '<div class="card"></div><div class="cap"></div><div class="phone"></div><div class="glow"></div>'; document.body.append(p); })()`);
    await call("set_firmware", { firmware: "NEON" }).catch(() => {});
    await sections(["fw", "amp"]);
    // full screen and in front for the whole take: anything that takes focus brings the taskbar back over it
    win.setKiosk(true); win.setAlwaysOnTop(true, "screen-saver"); win.focus();
    const front = setInterval(() => { if (!win.isDestroyed() && !win.isFocused()) { win.setAlwaysOnTop(true, "screen-saver"); win.moveTop(); win.focus(); } }, 250);
    app.on("will-quit", () => clearInterval(front));
    await sleep(2500);
    await card(`<div><img src="brand/logo.png"><h1>Make music. <em>No studio required.</em></h1></div>`);
    await sleep(900);

    rec = spawn("ffmpeg", ["-hide_banner", "-y", "-thread_queue_size", "1024", "-f", "gdigrab", "-framerate", "30", "-draw_mouse", "0", "-offset_x", "0", "-offset_y", "0", "-video_size", "1920x1080", "-i", "desktop",
      "-thread_queue_size", "1024", "-f", "dshow", "-audio_buffer_size", "40", "-i", "audio=SynthForge (VB-Audio Virtual Cable)",
      "-c:v", "libx264", "-preset", "ultrafast", "-crf", "14", "-pix_fmt", "yuv420p", "-c:a", "pcm_s16le", "-progress", "pipe:1", path.join(OUT, "take.mkv")],
      { stdio: ["pipe", "pipe", "pipe"] });
    rec.stdout.on("data", (d) => { const m = /out_time_us=(\d+)/.exec(String(d)); if (m) { outUs = +m[1]; outAt = Date.now(); } });
    let log = ""; rec.stderr.on("data", (d) => { log += d; });
    rec.on("exit", (c) => { if (c) console.log("ffmpeg:", log.slice(-1500)); });
    const t0 = Date.now(); while (!outAt && Date.now() - t0 < 15000) await sleep(50);
    if (!outAt) throw new Error("ffmpeg didn't start: " + log.slice(-800));
    await sleep(800);

    // 0. title
    mark("title");
    await sleep(3200);

    // 1. Community: hundreds of firmwares, their own screens
    mark("community");
    await cardOff(); await sleep(400);
    await cap("Hundreds of synths. <em>Free.</em>", "Real community firmwares for the M-VAVE FM-1, running in an emulator");
    await call("play_sequence", { bpm: 140, gate: 0.6, velocity: 100, steps: ["A3", "C4", "E4", "A4", "G4", "E4", "C4", "D4", "E4", "rest", "E4", "D4", "C4", "A3"].map((n) => ({ notes: [n], beats: n === "rest" ? 0.5 : 0.5 })) });
    await sleep(300);

    // 2. DX7
    mark("cut:dx7-load");
    await capOff();
    await call("set_mode", { mode: "dx7" });
    await call("load_dx7_patch", { name: "E.PIANO 1" });
    await sections(["engine", "board"]);
    await sleep(600);
    mark("dx7");
    await cap("A classic FM synth. <em>No vintage Yamaha.</em>", "Every operator of the DX7 to edit, and the chords you play, named");
    let seq = play("play_sequence", loop(1));
    await sleep(4 * 4 * BEAT * 0.9);

    // 3. computer keyboard: a melody over the chords
    mark("qwerty");
    await cap("No MIDI controller? <em>Use your keyboard.</em>", "A W S E D F… play like piano keys");
    await js(`document.querySelector('#promo .glow').style.cssText = (() => { const r = document.querySelector('#kbd').getBoundingClientRect(); return 'left:' + (r.left + 4) + 'px;top:' + (r.top + 2) + 'px;width:' + (r.width - 8) + 'px;height:' + (r.height - 6) + 'px'; })(); document.querySelector('#promo .glow').classList.add('on')`);
    const KEYS = { C4: "A", D4: "S", E4: "D", F4: "F", G4: "G", A4: "H", B4: "J", C5: "K", D5: "L", E5: ";", F5: "'" };
    const melody = [["E5", 1], ["C5", 1], ["A4", 2], ["A4", 1], ["C5", 1], ["F5", 2], ["E5", 1], ["D5", 1], ["C5", 2], ["D5", 1], ["B4", 1], ["G4", 2]];
    seq = await seq; seq = play("play_sequence", loop(1));
    for (const [n, b] of melody) {
      wc.sendInputEvent({ type: "keyDown", keyCode: KEYS[n] });
      await sleep(b * BEAT * 0.85);
      wc.sendInputEvent({ type: "keyUp", keyCode: KEYS[n] });
      await sleep(b * BEAT * 0.15);
    }
    await js(`document.querySelector('#promo .glow').classList.remove('on')`);

    // 4. the phone: the QR code, then the phone page itself
    mark("phone");
    await cap("…or play it from <em>your phone.</em>", "Scan the code on the same Wi-Fi. No app to install.", true);
    const st = await js(`fwsynthNative.phone.set(true)`);
    const lan = st.urls.find((u) => !u.virtual) || st.urls[0];
    await js(`document.querySelector('#phonebtn').click()`);
    await sleep(2600);
    await js(`document.querySelector('#phoneclose').click()`);
    await js(`document.querySelector('#promo .phone').innerHTML = '<iframe src="${lan.url}"></iframe>'`);
    let pf = null;
    for (let i = 0; i < 100 && !pf; i++) { pf = wc.mainFrame.framesInSubtree.find((f) => f.url.includes("/p/")); if (!pf) await sleep(100); }
    const pjs = (s) => pf.executeJavaScript(s);
    for (let i = 0; i < 100; i++) { if (await pjs(`document.querySelector('#dot')?.classList.contains('ok')`).catch(() => false)) break; await sleep(100); }
    await pjs(`(() => { const s = document.createElement('style'); s.textContent = ${JSON.stringify(TOUCH_CSS)}; document.head.append(s);
      document.querySelector('#status').textContent = 'Playing SynthForge'; document.querySelector('#octup').click(); })()`);
    await js(`document.querySelector('#promo .phone').classList.add('on')`);
    seq = await seq; seq = play("play_sequence", loop(1));
    const touch = (n, down, id) => pjs(`(() => { const k = document.querySelector('#keys [data-note="${n}"]'); if (!k) return; const r = k.getBoundingClientRect();
      const x = r.left + r.width / 2, y = r.top + r.height * (k.classList.contains('bk') ? .5 : .78);
      if (${down}) { const t = document.createElement('div'); t.className = 'touch'; t.id = 't${id}'; t.style.left = x + 'px'; t.style.top = y + 'px'; document.body.append(t);
        document.querySelector('#keys').dispatchEvent(new PointerEvent('pointerdown', { pointerId: ${id}, bubbles: true, clientX: x, clientY: y })); }
      else { const t = document.querySelector('#t${id}'); t?.classList.add('up'); setTimeout(() => t?.remove(), 300);
        window.dispatchEvent(new PointerEvent('pointerup', { pointerId: ${id}, bubbles: true, clientX: x, clientY: y })); } })()`);
    const NOTE = { G4: 67, A4: 69, B4: 71, C5: 72, D5: 74, E5: 76, F5: 77, G5: 79 };
    const melody2 = [["A4", 0.5], ["C5", 0.5], ["E5", 1], ["G5", 1], ["E5", 1], ["F5", 1.5], ["E5", 0.5], ["C5", 2], ["G5", 1], ["E5", 1], ["C5", 2], ["D5", 1], ["B4", 1], ["G4", 1.5], ["rest", 0.5]];
    let id = 1;
    for (const [n, b] of melody2) {
      if (n === "rest") { await sleep(b * BEAT); continue; }
      await touch(NOTE[n], true, id); await sleep(b * BEAT * 0.82); await touch(NOTE[n], false, id); await sleep(b * BEAT * 0.18); id++;
    }
    await js(`document.querySelector('#promo .phone').classList.remove('on')`);

    // 5. pedals, amp and cab
    mark("pedals");
    await cap("No pedals, amps or cabs <em>to buy.</em>", "19 stompboxes and real neural amp models, in any order");
    await sections(["amp", "board"]);
    seq = await seq; seq = play("play_sequence", loop(1));
    for (const [type, knobs] of [["drive", {}], ["chorus", {}], ["pingpong", {}], ["hall", {}]]) {
      await call("add_pedal", { type, knobs }).catch((e) => console.log("  (pedal)", e.message));
      await js(`document.querySelector('#sec-board').scrollIntoView({ block: 'start' })`);
      if (type === "drive" && namFile) await call("set_amp", { on: true, drive_db: 2 });
      await sleep(BEAT * 3);
    }

    // 6. the Assistant
    let asked = false;
    if (model) {
      seq = await seq;
      mark("assistant");
      await cap("No technical know-how? <em>Just ask.</em>", "The Assistant sets it all up, and explains what it did", true);
      await call("clear_pedals", {}); await call("set_amp", { on: false });
      await js(`window.fwsynthNative.agent.set({ provider: "ollama", model: { provider: "ollama", id: ${JSON.stringify(model)} } })`);
      await js(`document.querySelector('#agentbtn').click()`); await until(`document.body.classList.contains('agent-open')`);
      await js(`document.querySelector('#agsettings').hidden = true`);
      await sections(["engine", "board"]);
      const q = "Make it dreamy, like an 80s ballad: the STRINGS 1 patch, a chorus and a big hall reverb.";
      for (let i = 1; i <= q.length; i++) { await js(`document.querySelector('#aginput').value = ${JSON.stringify(q.slice(0, i))}`); await sleep(28); }
      await sleep(400);
      await js(`document.querySelector('#agform').requestSubmit()`);
      await sleep(1500);
      mark("cut:thinking");
      await until(`!document.querySelector('#agent').classList.contains('busy')`, 300000);
      await js(`document.querySelector('#aglog').scrollTop = 1e6`);
      await sleep(300);
      mark("answer");
      await sleep(2500);
      seq = play("play_sequence", loop(1));
      asked = true;
    }

    // 7. Live
    seq = await seq;
    mark("live");
    await capOff();
    if (asked) await js(`document.querySelector('#agclose').click()`);
    for (const n of ["Intro pad", "Verse keys", "Chorus lead", "Bridge bells", "Outro drone"]) await call("save_preset", { name: n });
    await call("load_preset", { name: "Verse keys" });
    await js(`document.querySelector('#livebtn').click()`); await until(`!document.querySelector('#live').hidden`);
    await cap("Take it on <em>stage.</em>", "Big tiles, one tap or footswitch per song");
    seq = play("play_sequence", loop(1));
    await sleep(BEAT * 6); await js(`document.querySelector('#livenext').click()`);
    await sleep(BEAT * 6); await js(`document.querySelector('#livenext').click()`);
    await sleep(BEAT * 4);

    // 8. end card
    mark("end");
    seq = await seq;
    await call("hold_notes", { notes: ["A2", "A3", "C4", "E4"] }).catch(() => {});
    await capOff();
    await card(`<div><img src="brand/logo.png"><h1>Make music. <em>No studio required.</em></h1><p>Free for Windows · works offline · bring any gear, or none</p><div class="url">github.com/amosroger91/SynthForge</div></div>`);
    await sleep(4200);
    await call("release_notes", {}).catch(() => {});
    await sleep(2500);
    mark("stop");
    rec.stdin.write("q"); await new Promise((r) => rec.on("exit", r));
    await js(`fwsynthNative.phone.set(false)`).catch(() => {});
    fs.writeFileSync(path.join(OUT, "marks.json"), JSON.stringify(marks, null, 2));
    console.log("wrote", path.join(OUT, "take.mkv"));
  } catch (e) {
    console.log("FAIL:", e.stack || e.message);
    if (rec) { rec.stdin.write("q"); await new Promise((r) => setTimeout(r, 2000)); }
    fs.writeFileSync(path.join(OUT, "marks.json"), JSON.stringify(marks, null, 2));
    app.exit(1); return;
  }
  app.exit(0);
}));
