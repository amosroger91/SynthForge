// The assistant end to end, in an isolated profile: every tool against the real app, the MCP
// bridge (spawning mcp/synthforge-mcp.cjs as a client would), and, when given an Ollama model
// that can call tools, one real chat turn through the panel.
//   npx electron scripts/agent-check.cjs [ollama-model]
process.env.FWSYNTH_TEST = "1";
const { app } = require("electron");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
app.commandLine.appendSwitch("disable-features", "CalculateNativeWinOcclusion");
app.commandLine.appendSwitch("disable-background-timer-throttling");
const model = process.argv.slice(2).find((a) => /:/.test(a) && !/\.cjs$/.test(a));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const errors = [];
let checks = 0, failed = false;
app.on("web-contents-created", (_e, wc) => wc.on("console-message", (_ev, level, msg, line, src) => { if (level >= 3) errors.push(`${src}:${line} ${msg}`); }));
require("../main.cjs");
let started = false;
setTimeout(() => { console.log("FAIL: timed out"); app.exit(1); }, 300000);
app.on("browser-window-created", (_e, win) => win.webContents.once("did-finish-load", async () => {
  if (started) return; started = true;
  win.webContents.setAudioMuted(true);
  const wc = win.webContents, js = (s) => wc.executeJavaScript(s);
  const until = async (src, ms = 20000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await js(src)) return; await sleep(80); } throw new Error("timed out: " + src); };
  const call = async (name, args = {}) => { const r = await js(`fwsynthAgent.call(${JSON.stringify(name)}, ${JSON.stringify(args)})`); if (r.error) throw new Error(`${name}: ${r.error}`); return r.result; };
  const check = async (name, f) => { try { await f(); checks++; console.log("PASS:", name); } catch (e) { failed = true; console.log("FAIL:", name, "-", e.message); } };
  try {
    win.setSize(1600, 980);
    await js(`localStorage.clear(); localStorage.setItem("fwsynth.mode", '"dx7"'); location.reload()`).catch(() => {});
    await sleep(1500);
    await until(`!!window.fwsynthAgent && !!document.querySelector('#engine').contentWindow?.fwsynthDx7?.snapshot()`);
    await check("the tool list has schemas for every tool", async () => {
      const t = await js(`fwsynthAgent.tools()`);
      assert.ok(t.length >= 25, "tools: " + t.length);
      for (const x of t) assert.equal(x.parameters.type, "object", x.name);
    });
    await check("get_state describes the DX7 and both chains", async () => {
      const s = await call("get_state");
      assert.equal(s.engine.mode, "dx7"); assert.ok(s.engine.patch); assert.ok(s.chains.synth && s.chains.aux);
    });
    let hall;
    await check("add_pedal puts a hall reverb after the cab with knobs in real units", async () => {
      hall = await call("add_pedal", { type: "hall", knobs: { decay: 8, Mix: 45 } });
      assert.equal(hall.position, "after_cab"); assert.equal(hall.knobs.decay.value, 8); assert.equal(hall.knobs.wet.value, 0.45);
      await until(`document.querySelectorAll('#board .pedal').length === 1`);
      assert.equal(await js(`fwsynth.sound().snapshot().chains.synth.board.post[0].type`), "hall");
    });
    await check("update_pedal turns knobs, switches it off and moves it", async () => {
      const p = await call("update_pedal", { id: hall.id, knobs: { preDelay: 0.05 }, on: false, position: "before_amp" });
      assert.equal(p.on, false); assert.equal(p.position, "before_amp"); assert.equal(p.knobs.preDelay.value, 0.05);
      assert.equal(await js(`document.querySelector('#board .lane[data-lane="pre"] .pedal').classList.contains('on')`), false);
    });
    await check("a drive goes before the amp by default; a wrong knob says which exist", async () => {
      const d = await call("add_pedal", { type: "drive" });
      assert.equal(d.position, "before_amp");
      const r = await js(`fwsynthAgent.call("update_pedal", { id: "${d.id}", knobs: { sparkle: 1 } })`);
      assert.match(r.error, /distortion \(Drive\)/);
      await call("remove_pedal", { id: "drive" });
      await call("remove_pedal", { id: hall.id });
      assert.equal(await js(`document.querySelectorAll('#board .pedal').length`), 0);
    });
    await check("set_amp without a model in the library explains what to do; set_master", async () => {
      const r = await js(`fwsynthAgent.call("set_amp", { on: true })`);
      assert.match(r.error, /no amp model in the library/);
      assert.equal((await call("set_master", { percent: 80 })).master_percent, 80);
      assert.equal(await js(`document.querySelector('#master').value`), "80");
    });
    await check("DX7: list banks, load a patch by name, edit operators", async () => {
      const banks = await call("list_dx7_patches");
      assert.ok(banks.length >= 1 && banks[0].presets.length === 32);
      const name = banks[0].presets[5];
      const v = await call("load_dx7_patch", { name });
      assert.equal(v.patch, name.trim());
      const e = await call("set_dx7_voice", { algorithm: 5, feedback: 6, reverb: 40, operators: [{ op: 2, volume: 70, rates: [50, null, null, 30] }] });
      assert.equal(e.algorithm, 5); assert.equal(e.feedback, 6); assert.equal(e.operators[1].volume, 70); assert.equal(e.operators[1].rates[0], 50); assert.equal(e.operators[1].rates[3], 30);
      assert.equal(await js(`document.querySelector('#engine').contentWindow.fwsynthDx7.snapshot().params.algorithm`), 5);
    });
    await check("play_notes plays a chord through the keyboard", async () => {
      const p = js(`fwsynthAgent.call("play_notes", { notes: ["C4", "E4", "G4"], duration_ms: 400 })`);
      await until(`document.querySelectorAll('#keys .down').length === 3`, 3000);
      await p; assert.equal(await js(`document.querySelectorAll('#keys .down').length`), 0);
    });
    await check("play_sequence plays a riff in time; hold_notes and release_notes keep keys down", async () => {
      const t0 = Date.now();
      const p = js(`fwsynthAgent.call("play_sequence", { bpm: 240, steps: [{ notes: ["C4", "E4", "G4"], beats: 1 }, { notes: ["rest"], beats: 1 }, { notes: ["D4"] }, { notes: ["60"], beats: 2 }] })`);
      await until(`document.querySelectorAll('#keys .down').length === 3`, 3000);
      const r = await p;
      assert.equal(r.result.played_steps, 4); assert.equal(r.result.seconds, 1.25);
      assert.ok(Date.now() - t0 >= 1200, "it takes its time");
      assert.equal(await js(`document.querySelectorAll('#keys .down').length`), 0);
      assert.deepEqual((await call("hold_notes", { notes: ["A3", "E4"] })).holding, [57, 64]);
      await sleep(300);
      assert.equal(await js(`document.querySelectorAll('#keys .down').length`), 2);
      assert.deepEqual((await call("release_notes", { notes: ["A3"] })).still_holding, [64]);
      await call("release_notes", {});
      assert.equal(await js(`document.querySelectorAll('#keys .down').length`), 0);
      assert.match((await js(`fwsynthAgent.call("play_sequence", { steps: [{ notes: ["H9"] }] })`)).error, /isn't a note/);
    });
    await check("music_theory: chords, scales, a key's chords, progressions, intervals, naming notes; chord steps play", async () => {
      assert.deepEqual((await call("music_theory", { op: "chord", chord: "Am7", octave: 3 })).notes, ["A3", "C4", "E4", "G4"]);
      assert.deepEqual((await call("music_theory", { op: "scale", key: "F", mode: "major" })).notes, ["F", "G", "A", "Bb", "C", "D", "E"]);
      assert.deepEqual((await call("music_theory", { op: "scale", key: "D", mode: "dorian" })).notes, ["D", "E", "F", "G", "A", "B", "C"]);
      assert.deepEqual((await call("music_theory", { op: "key_chords", key: "G" })).chords.map((c) => c.triad), ["G", "Am", "Bm", "C", "D", "Em", "F#dim"]);
      assert.deepEqual((await call("music_theory", { op: "progression", key: "Bb", numerals: "ii7 V7 Imaj7" })).chords.map((c) => c.chord), ["Cm7", "F7", "Bbmaj7"]);
      assert.deepEqual((await call("music_theory", { op: "progression", key: "A", numerals: "i-bVII-bVI-V" })).chords.map((c) => c.chord), ["Am", "G", "F", "E"]);
      assert.deepEqual((await call("music_theory", { op: "key_chords", key: "E minor" })).chords.map((c) => c.triad), ["Em", "F#dim", "G", "Am", "Bm", "C", "D"]);
      assert.deepEqual((await call("music_theory", { op: "key_chords", key: "Em" })).chords.map((c) => c.triad)[0], "Em");
      assert.match((await call("music_theory", { op: "key_chords", key: "E" })).note, /major/);
      assert.deepEqual((await call("music_theory", { op: "progression", key: "E minor", numerals: "i-iv-v-i" })).chords.map((c) => c.chord), ["Em", "Am", "Bm", "Em"]);
      assert.equal((await call("music_theory", { op: "interval", notes: ["C4", "G4"] })).name, "perfect fifth up");
      assert.equal((await call("music_theory", { op: "name", notes: ["E3", "G3", "C4"] })).chord, "C/E");
      assert.match((await js(`fwsynthAgent.call("music_theory", { op: "chord", chord: "Cblorp" })`)).error, /Unknown chord type/);
      assert.match((await call("help", { topic: "theory" })).text, /circle of fifths/i);
      const p = js(`fwsynthAgent.call("play_sequence", { bpm: 300, steps: [{ chord: "Cmaj7" }, { chord: "Am7" }] })`);
      await until(`document.querySelectorAll('#keys .down').length === 4`, 3000);
      assert.equal((await p).result.played_steps, 2);
    });
    await check("what_is and describe_ui know the layout and menus, with what's on screen now", async () => {
      const a = await call("what_is", { thing: "the little screen" });
      assert.equal(a.matches[0].name, "Firmware screen"); assert.match(a.matches[0].where, /Right side/);
      const m = await call("what_is", { thing: "where do I set beats per bar?" });
      assert.match(m.matches[0].where + m.matches[0].name, /Metronome/);
      const r = await call("what_is", { thing: "Send to" });
      assert.match(r.matches[0].what, /record/i); assert.match(r.matches[0].where, /Setup/);
      const k = await call("what_is", { thing: "Knob step" }); assert.equal(k.matches[0].name, "Knob step"); assert.match(k.matches[0].where, /left column.*Firmware section/);
      const rec = await call("what_is", { thing: "how do I record SynthForge in OBS" }); assert.equal(rec.matches[0].name, "Send to (recording)");
      const sus = await call("what_is", { thing: "what is the SUS light" }); assert.match(sus.matches[0].what, /sustain/);
      const fold = await call("what_is", { thing: "Refresh firmware" }); assert.match(fold.matches[0].what, /stuck/);
      const u = await call("describe_ui", {});
      assert.ok(u.sections_shown_now.some((s) => s.title === "Amp & cab" && typeof s.open === "boolean"));
      assert.ok(u.parts.some((p) => p.name === "Master" && /%/.test(p.now)), JSON.stringify(u.parts.find((p) => p.name === "Master")));
      assert.ok(u.controls_groups.length > 0);
      const h = await call("describe_ui", { area: "setup" });
      assert.ok(h.parts.length >= 6 && h.parts.every((p) => /Setup/.test(p.where + p.name)), JSON.stringify(h.parts.map((p) => p.name)));
      assert.match((await call("help", { topic: "layout" })).text, /Header › Metronome/);
    });
    await check("controls: list them and press one", async () => {
      const c = await call("list_controls");
      assert.ok(c.some((x) => x.id === "preset:1"));
      const before = await js(`document.querySelector('#engine').contentWindow.fwsynthDx7.snapshot().preset`);
      await call("use_control", { id: "preset:1" });
      await until(`document.querySelector('#engine').contentWindow.fwsynthDx7.snapshot().preset === ${(before + 1) % 32}`);
    });
    await check("presets: save, list, load", async () => {
      await call("save_preset", { name: "Agent pad" });
      assert.deepEqual((await call("list_presets")).presets, ["Agent pad"]);
      assert.equal((await call("load_preset", { name: "agent" })).loaded, "Agent pad");
    });
    await check("help and show_section", async () => {
      assert.match((await call("help", { topic: "dx7" })).text, /algorithm/);
      await call("show_section", { section: "amp", open: false });
      assert.equal(await js(`document.querySelector('#sec-amp').classList.contains('closed')`), true);
      await call("show_section", { section: "amp" });
    });
    await check("Community mode: switch, list firmwares, load another", async () => {
      assert.equal((await call("set_mode", { mode: "fm1" })).mode, "fm1");
      await until(`document.querySelector('#fw').options.length > 2`, 25000);
      const fws = await call("list_firmwares");
      const other = fws.firmwares.find((f) => f.name !== fws.running && f.id && !/open|file/i.test(f.name));
      const r = await call("set_firmware", { firmware: other.name });
      assert.ok(r.running && r.running !== "–", JSON.stringify(r));
      assert.ok((await call("list_controls")).some((x) => x.id.startsWith("btn:")));
    });
    await check("search_firmwares finds firmwares by description; set_firmware loads a described one", async () => {
      const s = await call("search_firmwares", { query: "a granular synth", limit: 5 });
      assert.ok(s.firmwares.length > 0 && s.firmwares.length <= 5);
      assert.ok(s.firmwares.every((f) => f.id && f.name && f.author && "about" in f));
      assert.match(JSON.stringify(s.firmwares[0]).toLowerCase(), /granular/);
      console.log("   granular ->", s.firmwares.slice(0, 3).map((f) => f.name).join(" | "));
      const pick = s.firmwares.find((f) => !f.needs_your_own_file);
      const r = await call("set_firmware", { firmware: pick.id });
      assert.ok(r.running.startsWith(pick.name.split(" ")[0]), JSON.stringify(r) + " vs " + pick.name);
      assert.equal((await call("search_firmwares", { query: "zzqx" })).total, 0);
      assert.match((await js(`fwsynthAgent.call("set_firmware", { firmware: "zzqx" })`)).error, /No firmware like/);
    });
    await check("a mono firmware: chords are refused with why and what to do; single notes play; force overrides", async () => {
      if (await js(`document.querySelector('#monotoggle').getAttribute('aria-pressed')`) !== "true") await js(`document.querySelector('#monotoggle').click()`);
      assert.equal((await call("get_state")).engine.voices, "MONO");
      const chordErr = (await js(`fwsynthAgent.call("play_notes", { notes: ["C4", "E4", "G4"], duration_ms: 100 })`)).error;
      assert.match(chordErr, /one note at a time \(MONO\).*Mono button.*3 notes at once would only sound one.*together: false/);
      assert.equal(await js(`document.querySelectorAll('#keys .down').length`), 0, "nothing played");
      assert.match((await js(`fwsynthAgent.call("play_sequence", { steps: [{ chord: "Am" }] })`)).error, /MONO/);
      assert.match((await js(`fwsynthAgent.call("hold_notes", { notes: ["C4", "G4"] })`)).error, /MONO/);
      assert.equal((await call("play_notes", { notes: ["C4", "E4"], together: false, duration_ms: 80 })).voices, "MONO");
      assert.equal((await call("play_sequence", { bpm: 300, steps: [{ notes: ["C4"] }, { notes: ["D4"] }] })).voices, "MONO");
      assert.deepEqual((await call("play_notes", { notes: ["C4", "G4"], duration_ms: 80, force: true })).played, [60, 67]);
      // the same refusal reaches an MCP client as an error result
      const port = await js(`location.port`), tok = JSON.parse(fs.readFileSync(path.join(app.getPath("userData"), "agent-token.json"), "utf8")).token;
      const r = await (await fetch(`http://127.0.0.1:${port}/agent/call`, { method: "POST", headers: { Authorization: "Bearer " + tok, "Content-Type": "application/json" },
        body: JSON.stringify({ name: "play_notes", args: { notes: ["C4", "E4"] } }) })).json();
      assert.match(r.error, /MONO/);
      await js(`document.querySelector('#monotoggle').click()`);
      assert.notEqual((await call("get_state")).engine.voices, "MONO");
    });
    await check("the MCP bridge: an MCP client lists and calls the tools", async () => {
      const mcp = spawn(process.execPath, [path.join(__dirname, "..", "mcp", "synthforge-mcp.cjs")],
        { env: { ...process.env, ELECTRON_RUN_AS_NODE: "1", SYNTHFORGE_DATA: app.getPath("userData") }, stdio: ["pipe", "pipe", "inherit"] });
      const replies = new Map(); let buf = "";
      mcp.stdout.setEncoding("utf8");
      mcp.stdout.on("data", (c) => { buf += c; let i; while ((i = buf.indexOf("\n")) >= 0) { const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1); replies.set(m.id, m); } });
      const rpc = async (id, method, params) => {
        mcp.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
        const end = Date.now() + 30000; while (!replies.has(id)) { if (Date.now() > end) throw new Error("no reply to " + method); await sleep(30); }
        return replies.get(id);
      };
      try {
        const init = await rpc(1, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "check", version: "1" } });
        assert.equal(init.result.serverInfo.name, "synthforge");
        mcp.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) + "\n");
        const list = await rpc(2, "tools/list", {});
        assert.ok(list.result.tools.some((t) => t.name === "add_pedal" && t.inputSchema.type === "object"));
        const add = await rpc(3, "tools/call", { name: "add_pedal", arguments: { type: "chorus" } });
        assert.equal(add.result.isError, false, add.result.content[0].text);
        assert.equal(JSON.parse(add.result.content[0].text).type, "chorus");
        assert.equal(await js(`fwsynth.sound().snapshot().chains.synth.board.post.at(-1).type`), "chorus");
        const bad = await rpc(4, "tools/call", { name: "load_preset", arguments: { name: "nope" } });
        assert.equal(bad.result.isError, true);
      } finally { mcp.kill(); }
      // the bridge refuses requests without the token
      const port = await js(`location.port`);
      assert.equal((await fetch(`http://127.0.0.1:${port}/agent/tools`)).status, 403);
    });
    await check("the panel opens with the model settings and finds Ollama and the GPU", async () => {
      await js(`window.fwsynthNative.agent.set({ provider: "ollama" })`);
      await js(`document.querySelector('#agentbtn').click()`);
      await until(`!document.querySelector('#agent').hidden && document.body.classList.contains('agent-open')`);
      await js(`if (document.querySelector('#agsettings').hidden) document.querySelector('#agmodel').click()`);
      await until(`/running|installed/.test(document.querySelector('#agsettings').textContent)`, 15000);
      await until(`!/Checking your GPU/.test(document.querySelector('#agsettings').textContent)`, 20000);
      console.log("   settings:", (await js(`document.querySelector('#agsettings').innerText`)).replace(/\s+/g, " ").slice(0, 300));
      const g = await js(`window.fwsynthNative.agent.gpu()`);
      console.log("   GPU:", g.gpu.name, g.gpu.vram.toFixed(1), "GB -> recommends", g.pick.id);
      assert.ok(g.pick.id.startsWith("qwen"));
    });
    await check("TONE3000 tools exist, and found tones show as cards with creator and TONE3000 branding", async () => {
      const names = (await js(`fwsynthAgent.tools()`)).map((t) => t.name);
      for (const n of ["search_tone3000", "load_tone3000"]) assert.ok(names.includes(n), n);
      await js(`fwsynthAgent.showTones([{ id: 1733, title: "Fender Twin Reverb - Breakup", gear: "amp", format: "nam", by: "timr", downloads: 9499, url: "https://www.tone3000.com/tones/1733" },
        { id: 6046, title: "1971 Fender Twin Reverb Oxford 12T6-10", gear: "cab", format: "ir", by: "dahmanmusic", downloads: 21991, url: "https://www.tone3000.com/tones/6046" }], "Fender Twin")`);
      const t = await js(`document.querySelector('#aglog .t3kcards').innerText`);
      assert.match(t, /2 results for “Fender Twin”/); assert.match(t, /Browse TONE3000/); assert.match(t, /timr/); assert.match(t, /cab · IR/);
    });
    win.moveTop(); await sleep(400);
    fs.writeFileSync("agent-check.png", (await wc.capturePage()).toPNG());
    if (model) await check(`a real chat turn with ${model} adds a pedal`, async () => {
      await js(`window.fwsynthNative.agent.set({ provider: "ollama", model: { provider: "ollama", id: ${JSON.stringify(model)} } })`);
      await js(`document.querySelector('#agsettings').hidden = true`);
      await js(`fwsynthAgent.call("clear_pedals", {})`);
      await js(`document.querySelector('#aginput').value = "Add a delay pedal after the cab with 0.4 seconds of time."; document.querySelector('#agform').requestSubmit()`);
      await sleep(500);
      await until(`document.querySelector('#agsend').textContent === 'Send'`, 240000);
      const log = await js(`[...document.querySelectorAll('#aglog > *')].slice(1).map((e) => e.className + ": " + e.textContent.slice(0, 200)).join("\\n")`);
      console.log(log.split("\n").map((l) => "   " + l).join("\n"));
      const post = await js(`fwsynth.sound().snapshot().chains.synth.board.post`);
      assert.ok(post.some((p) => p.type === "delay"), "no delay added");
      win.moveTop(); await sleep(400);
      fs.writeFileSync("agent-chat.png", (await wc.capturePage()).toPNG());
    });
  } catch (e) { failed = true; console.log("FAIL:", e.stack); }
  console.log(errors.length ? "page errors:\n" + errors.join("\n") : "no page errors");
  console.log(`${checks} agent checks passed`);
  app.exit(failed || errors.length ? 1 : 0);
}));
