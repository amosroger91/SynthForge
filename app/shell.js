// The shell: listens to your MIDI controllers (any of them, all at once) over Web MIDI, turns
// their knobs, pads, buttons and switches into what they're bound to (mapping.js: an FM-1 button,
// a DX7 parameter, a pedal, the next preset...) and posts that into the engine iframe (fm1/ the
// emulator, dx7/ the DX7). Everything bindable is a menu item in Controls: it lights up when its
// control is pressed and learns from whatever you move. A keyboard at the bottom shows what's
// held. In firmware mode it also shows the firmware's screen (the emulator's page runs hidden).
// Only the shell opens the controllers: on Windows a MIDI input can be open in one place at a time.
import {
  MODES, targetGroups, typeOf, scopeOf, match, bindingFrom, assign, bindText, describe, startingBinds, migrate,
  Relative, fm1KeyId, FM1_BUTTONS,
} from "./mapping.js";
import { identify, suggest, voice, noteName, NOTE_NAMES } from "./chords.js";
import { initSound } from "./sound.js";
import { initPerf } from "./perf.js";
import { initOffline } from "./offline.js";
import { initMetronome } from "./metronome.js";
import { HeldNotes } from "./notes.js";
import { initSections, summary, isOpen } from "./sections.js";
import { initAgent } from "./agent/chat.js";
import { initInputs } from "./inputs.js";
import { guessFromAbout, countSounding, learn as learnVoices, badge, limitOf, markMono } from "./voices.js";

const $ = (s) => document.querySelector(s);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const LS = {
  get(k, d) { try { const v = localStorage.getItem("fwsynth." + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem("fwsynth." + k, JSON.stringify(v)); } catch { /* private window */ } },
};

initSections();
$("#settingsbtn").addEventListener("click", () => $("#settingsdlg").showModal());
$("#settingsclose").addEventListener("click", () => $("#settingsdlg").close());
$("#panicbtn").addEventListener("click", allNotesOff);

let mode = LS.get("mode", "fm1");
if (!MODES[mode]) mode = "fm1";
// bindings: one table per mode, and one ("all") for what works in every mode (pedals, presets...)
const binds = { all: LS.get("binds.all", null) || {} };
for (const m of Object.keys(MODES)) {
  binds[m] = LS.get("binds." + m, null);
  if (!binds[m]) { // first run, or settings from before (the MPK profile + map)
    binds[m] = migrate(m, LS.get("profile", null), LS.get("map." + m, null));
    for (const t of Object.keys(binds[m])) if (scopeOf(t, m) === "all") { binds.all[t] ||= binds[m][t]; delete binds[m][t]; }
  }
}
const saveBinds = () => { for (const k of Object.keys(binds)) LS.set("binds." + k, binds[k]); };
const bindOf = (t) => binds[scopeOf(t, mode)][t];
let midiCh = LS.get("midich", 0);          // 0 = as the controller sends
let panelKeys = LS.get("panelkeys", false);
let rel = new Relative(LS.get("step", 2));
let leds = [];                             // the firmware's LED levels by FM-1 matrix id
const frame = $("#engine"), hint = $("#hint");
let sound = null, perf = null;             // (sound.js, perf.js: made further down)

// ---------------------------------------------------------------- engine iframe
const post = (m, transfer) => frame.contentWindow?.postMessage({ source: "fwsynth", ...m }, location.origin, transfer);
async function exists(url) { try { return (await fetch(url, { method: "HEAD" })).ok; } catch { return false; } }
let loadGeneration = 0;
async function load() {
  const generation = ++loadGeneration, requestedMode = mode;
  allNotesOff();
  const src = requestedMode === "fm1" ? "fm1/index.html" : "dx7/index.html";
  const ok = await exists(src);
  if (generation !== loadGeneration) return;
  const loaded = new Promise((resolve) => frame.addEventListener("load", resolve, { once: true }));
  frame.src = ok ? src + (requestedMode === "fm1" ? "?autostart=1" : "") : "missing.html?mode=" + requestedMode;
  document.body.classList.toggle("nobuild", !ok);
  if (mode === "fm1") $("#lcdnote").textContent = ok ? "starting…" : "the emulator isn't built: npm run build:fm1";
  await loaded;
  if (!ok) throw new Error("The selected engine isn't built.");
}

function setMode(m) {
  allNotesOff();
  mode = m;
  LS.set("mode", m);
  rel = new Relative(rel.step);
  leds = [];
  for (const b of document.querySelectorAll("#modes button")) b.classList.toggle("on", b.dataset.mode === m);
  document.body.classList.toggle("mode-fm1", m === "fm1");
  document.body.classList.toggle("mode-dx7", m === "dx7");
  $("#refreshfw").textContent = m === "fm1" ? "↻ Refresh firmware" : "↻ Restart engine";
  renderMenu();
  updateChords();
  loadCh();
  return load();
}
for (const b of document.querySelectorAll("#modes button")) b.addEventListener("click", () => mode !== b.dataset.mode && setMode(b.dataset.mode).catch((e) => { hint.textContent = e.message; }));

// The DX7 page takes the height its content needs (its own Voice / Operators sections fold too,
// and it posts its height), so the deck scrolls as one page. The firmware's page keeps its fixed
// off-screen size.
frame.addEventListener("load", () => { frame.style.height = ""; });

// ---------------------------------------------------------------- from the engine
const lcd = $("#lcd").getContext("2d");
const lcdImg = new ImageData(240, 240), lcdPx = new Uint32Array(lcdImg.data.buffer);
const RGBA = new Uint32Array(65536);       // RGB565 -> canvas RGBA (little-endian ABGR)
for (let p = 0; p < 65536; p++) {
  const r = Math.round(((p >> 11) * 255) / 31), g = Math.round((((p >> 5) & 63) * 255) / 63), b = Math.round(((p & 31) * 255) / 31);
  RGBA[p] = 0xff000000 | (b << 16) | (g << 8) | r;
}
let dx7Patch = null;
addEventListener("message", (e) => {
  const m = e.data;
  if (e.origin !== location.origin || !m) return;
  if (m.source === "fm1-bridge") {
    if (m.type === "lcd") {
      for (let i = 0; i < 57600; i++) lcdPx[i] = RGBA[m.px[i]];
      lcd.putImageData(lcdImg, 0, 0);
      $("#lcdnote").textContent = "";
    } else if (m.type === "leds") { leds = m.leds; paintStates(); }
    else if (m.type === "status") $("#emustatus").textContent = m.text;
    else if (m.type === "firmwares") fillFirmwares(m);
  } else if (m.source === "dx7" && m.type === "height") {
    if (mode === "dx7" && e.source === frame.contentWindow) frame.style.height = Math.ceil(m.height) + "px";
  } else if (m.source === "dx7" && m.type === "status") {
    dx7Patch = m.patch || { bank: m.bank, preset: m.preset };
    const parts = (m.text || "").split(" · "); dx7Bank = parts[0] || ""; dx7Name = (parts[1] || "").trim();
    if (!armed && !document.body.classList.contains("over")) hint.textContent = m.text;
  }
});

// ---------------------------------------------------------------- firmware picker
const fwSel = $("#fw");
function showInfo(info) {
  if (!info) return;
  $("#fwname").textContent = info.name ? `${info.name} ${info.version}`.trim() : "–";
  $("#fwby").textContent = info.author ? `by ${info.author}` : "";
  $("#fwabout").textContent = info.about || "";
  const links = $("#fwlinks");
  links.replaceChildren();
  if (info.license) links.append(Object.assign(document.createElement("span"), { className: "tag", textContent: info.license }));
  if (info.repo) links.append(Object.assign(document.createElement("a"), { href: info.repo, target: "_blank", rel: "noopener", textContent: "source ↗" }));
}
function fillFirmwares({ options, value, info }) {
  showInfo(info);
  setVoices(value, info);
  fwSel.replaceChildren();
  const groups = new Map();
  for (const o of options) {
    let parent = fwSel;
    if (o.group) {
      if (!groups.has(o.group)) { const g = document.createElement("optgroup"); g.label = o.group; groups.set(o.group, g); fwSel.append(g); }
      parent = groups.get(o.group);
    }
    parent.append(new Option(o.text, o.value));
  }
  fwSel.value = value;
}
fwSel.addEventListener("change", () => { $("#lcdnote").textContent = "loading…"; post({ type: "fw", id: fwSel.value }); fwSel.blur(); });
$("#open").addEventListener("click", () => $("#file").click());
$("#file").addEventListener("change", (e) => {
  const f = e.target.files[0];
  if (f) { $("#lcdnote").textContent = "loading…"; post({ type: "open", file: f }); }
  e.target.value = "";
});
// a .fwsc dropped anywhere on the window
addEventListener("dragover", (e) => mode === "fm1" && e.preventDefault());
addEventListener("drop", (e) => {
  if (mode !== "fm1") return;
  e.preventDefault();
  const f = e.dataTransfer.files[0];
  if (f) post({ type: "open", file: f });
});

// ---------------------------------------------------------------- header controls
const chSel = $("#midich");
chSel.add(new Option("as sent", 0));
for (let c = 1; c <= 16; c++) chSel.add(new Option(String(c), c));
chSel.value = midiCh;
chSel.addEventListener("change", () => LS.set(chKey(), (midiCh = Number(chSel.value))));
// The channel is remembered per firmware: firmwares listen on different ones. Defaults measured
// with scripts/sound-probe.cjs (X0X plays MIDI notes on 2 and 3, not 1).
const CH_DEFAULT = { x0x: 2 };
const chKey = () => (mode === "fm1" ? "midich.fw." + fwId : "midich.dx7");
function loadCh() {
  midiCh = LS.get(chKey(), mode === "fm1" ? CH_DEFAULT[fwId] ?? LS.get("midich", 0) : 0);
  chSel.value = midiCh;
}
$("#panelkeys").checked = panelKeys;
$("#panelkeys").addEventListener("change", (e) => LS.set("panelkeys", (panelKeys = e.target.checked)));
$("#step").value = rel.step;
$("#step").addEventListener("change", (e) => {
  rel = new Relative(Math.max(1, Math.min(16, Number(e.target.value) || 2)));
  LS.set("step", rel.step);
});
// the audio buffer both engines open their AudioContext with (the FM-1 page's own setting)
const latSel = $("#latency");
latSel.value = (() => { try { return localStorage.getItem("fm1.latency") || "interactive"; } catch { return "interactive"; } })();
latSel.addEventListener("change", async () => {
  const patch = mode === "dx7" ? frame.contentWindow?.fwsynthDx7?.snapshot() : null;
  try { localStorage.setItem("fm1.latency", latSel.value); } catch {}
  hint.textContent = `Latency: ${latSel.selectedOptions[0].text}. Restarting the engine…`;
  latSel.blur();
  try {
    await load();
    if (patch) { await engineReady(() => !!frame.contentWindow?.fwsynthDx7?.snapshot()); frame.contentWindow.fwsynthDx7.restore(patch); }
  } catch (e) { hint.textContent = e.message; }
});

// ---------------------------------------------------------------- MIDI in: every controller at once
// All inputs are listened to unless you untick one (Controllers menu): a keyboard, a pad box and a
// foot controller (an M-VAVE Chocolate, say) together. Bindings learned from one only answer it.
let access = null;
const offIns = new Set(LS.get("inputs.off", []));
function connect() {
  if (!access) return;
  const ins = [...access.inputs.values()];
  for (const i of ins) i.onmidimessage = offIns.has(i.name) ? null : (e) => handle(Array.from(e.data), i.name, i.id);
  const enabled = new Set(ins.filter((i) => !offIns.has(i.name)).map((i) => i.id));
  for (const source of new Set([...noteTracker.owners.values()].map((o) => o.source))) {
    if (source !== "screen" && source !== "qwerty" && !String(source).startsWith("phone:") && !enabled.has(source)) releaseSource(source);
  }
  const on = ins.filter((i) => !offIns.has(i.name));
  $("#ctlcount").textContent = on.length ? `(${on.length})` : "(none)";
  const menu = $("#ctlmenu");
  menu.replaceChildren(...(ins.length ? ins.map((i) => {
    const l = el("label"), c = el("input");
    c.type = "checkbox"; c.checked = !offIns.has(i.name);
    c.addEventListener("change", () => { if (c.checked) offIns.delete(i.name); else offIns.add(i.name); LS.set("inputs.off", [...offIns]); connect(); });
    l.append(c, document.createTextNode(i.name));
    return l;
  }) : [el("span", "dim", "No MIDI controller found: plug one in.")]));
  if (!ins.length) hint.textContent = "No MIDI controller found: plug one in (any USB MIDI keyboard, pads or foot controller).";
  else if (hint.textContent.startsWith("No MIDI controller")) hint.textContent = "";
}
$("#ctlbtn").addEventListener("click", () => { $("#ctlmenu").hidden = !$("#ctlmenu").hidden; });
document.addEventListener("pointerdown", (e) => { if (!e.target.closest(".pop")) $("#ctlmenu").hidden = true; });
if (navigator.requestMIDIAccess) {
  navigator.requestMIDIAccess().then((a) => { access = a; a.onstatechange = connect; connect(); },
    () => (hint.textContent = "MIDI access was refused"));
} else hint.textContent = "no Web MIDI here";

let actOff = 0;
function handle(bytes, dev = "", source = dev) {
  if (!bytes.length || bytes[0] >= 0xf8) return;          // clock, active sensing
  $("#act").classList.add("on");
  clearTimeout(actOff);
  actOff = setTimeout(() => $("#act").classList.remove("on"), 100);

  if (armed) { const done = learnFrom(bytes, dev); if (done) return; }
  const m = match([binds[mode], binds.all], bytes, dev);
  lastIn(bytes, dev, m);
  if (m) return run(m);
  through(bytes, source);
}
// a message no control is bound to: it plays (notes, bend, mod, sustain...)
function through(bytes, source = "screen") {
  const st = bytes[0] & 0xf0;
  if (st === 0xe0) wheel("bend", ((bytes[2] << 7) | bytes[1]) / 8192 - 1);
  if (st === 0xb0 && bytes[1] === 1) wheel("mod", bytes[2] / 127);
  if (st === 0xb0 && bytes[1] === 64) $("#sustain").classList.toggle("lit", bytes[2] >= 64);
  if (st === 0x90 || st === 0x80) {
    // DX7 is one part: its vendor engine releases by pitch, not by channel.
    // Fold its musical channels together; keep its ignored drum channel separate.
    const channel = mode === "fm1" && panelKeys ? 1 : mode === "dx7"
      ? ((midiCh ? midiCh - 1 : bytes[0] & 15) === 9 ? 10 : 1) : midiCh;
    const result = noteTracker.process(bytes, source, channel);
    noteShown(bytes[1], result.held);
    if (!result.forward) return;
    bytes = result.bytes;
  }
  if (mode === "fm1" && panelKeys && (st === 0x90 || st === 0x80)) {
    const id = fm1KeyId(bytes[1]);
    if (id >= 0) post({ type: "key", id, down: st === 0x90 && bytes[2] > 0 });
    return;
  }
  bytes = bytes.slice();
  if (midiCh && bytes[0] < 0xf0 && st !== 0x90 && st !== 0x80) bytes[0] = (bytes[0] & 0xf0) | (midiCh - 1);
  post({ type: "midi", bytes });
  if (mode === "fm1" && st === 0x90 && bytes[2] > 0) checkHeard((bytes[0] & 15) + 1);
}
// what came in last, and what it did: the way to see what a pad or switch really sends
let lastT = 0;
function lastIn(bytes, dev, m) {
  const d = describe(bytes); if (!d) return;
  const st = bytes[0] & 0xf0;
  if ((st === 0x80 || (st === 0x90 && !bytes[2])) && Date.now() - lastT < 1500 && !m) return; // (keep a note-on's line readable)
  lastT = Date.now();
  const what = m ? "→ " + labelOf(m.target) : st === 0x90 || st === 0x80 ? "→ plays a note" : "→ not bound (right-click a control to bind it)";
  $("#lastin").textContent = `${d} ${what}`;
  $("#lastin").title = dev ? "from " + dev : "";
}

const vals = {};                           // last value of each knob target (0..127), for the menu
function run({ target: t, value, down, momentary }) {
  light(t, value, down);
  if (t.startsWith("pb:")) return sound.control(t, value, down);
  if (t.startsWith("g:")) return global(t, value, down);
  if (mode === "fm1") {
    if (t.startsWith("enc:")) {
      const n = rel.clicks(t, value);
      if (n) post({ type: "enc", i: Number(t.slice(4)), clicks: n });
    } else if (t === "pot") post({ type: "pot", value: Math.round((value / 127) * 1023) });
    else if (t.startsWith("btn:")) {
      const id = Number(t.slice(4));
      post({ type: "key", id, down });
      if (momentary) setTimeout(() => { post({ type: "key", id, down: false }); light(t, null, false); }, 90);
    } else if (t.startsWith("step:") && down) {
      const [, i, d] = t.split(":");
      post({ type: "enc", i: Number(i), clicks: Number(d) });
    }
  } else if (t.startsWith("p:")) post({ type: "param", name: t.slice(2), value });
  else if (down) post({ type: "action", name: t });
  if (momentary && !t.startsWith("btn:")) setTimeout(() => light(t, null, false), 120);
}
function global(t, value, down) {
  const [, what, d] = t.split(":");
  if (what === "master" || what === "drive" || what === "mix") { sound.setLevel(what, value / 127); return; }
  if (!down) return;
  if (what === "perf") perf.step(Number(d));
  else if (what === "live") perf.toggleLive();
  else if (what === "amp") sound.toggleSlot("nam");
  else if (what === "cab") sound.toggleSlot("ir");
  else if (what === "aux") sound.setAuxOn(!sound.state().aux);
  setTimeout(paintStates, 50);
}

// ---------------------------------------------------------------- the Controls menu
// Every target as a menu item, grouped. A button item is pressed with the mouse too, a knob item
// is dragged sideways (or wheeled). Right-click (or Learn, then click) to bind it: the next thing
// you move or hit on any controller.
let learning = false, armed = null, pedalTargets = { knob: [], pad: [] };
const menuEl = $("#menu");
const itemOf = (t) => menuEl.querySelector(`.mi[data-t="${CSS.escape(t)}"]`);
function labelOf(t) {
  for (const g of targetGroups(mode, pedalTargets)) { const i = g.items.find((x) => x.id === t); if (i) return i.label; }
  return t;
}
function renderMenu() {
  menuEl.replaceChildren(...targetGroups(mode, pedalTargets).map((g) => {
    const box = el("div", "grp");
    box.append(el("h4", null, g.name));
    const items = el("div", "items");
    for (const it of g.items) items.append(item(it));
    box.append(items);
    return box;
  }));
  paintStates();
}
function item({ id, label, type }) {
  const b = bindOf(id);
  const mi = el("button", `mi ${type}` + (b ? "" : " unbound") + (armed === id ? " armed" : ""));
  mi.dataset.t = id;
  mi.type = "button";
  mi.append(el("span", "l", label), el("small", "b", bindText(b)));
  if (type === "knob") {
    const bar = el("i", "bar"); mi.append(bar); if (vals[id] != null) mi.style.setProperty("--v", vals[id] / 127);
    mi.setAttribute("role", "slider"); mi.setAttribute("aria-label", label);
    mi.setAttribute("aria-valuemin", "0"); mi.setAttribute("aria-valuemax", "127"); mi.setAttribute("aria-valuenow", vals[id] ?? 64);
  }
  mi.title = `${label}: ${bindText(b)}${b?.dev ? " on " + b.dev : ""}\n${type === "knob" ? "Drag sideways or use the wheel to turn it." : "Click to press it."} Right-click: bind it to your controller.`;
  mi.addEventListener("contextmenu", (e) => { e.preventDefault(); arm(id); });
  let pointerHandled = false;
  mi.addEventListener("click", (e) => {
    // A pointer gesture already pressed/released the control. Keyboard and
    // assistive activation arrive as clicks without a pointer-down.
    if (pointerHandled && e.detail) return;
    if (learning) { arm(id); return; }
    if (type === "button") {
      run({ target: id, down: true });
      setTimeout(() => run({ target: id, down: false }), 90);
    }
  });
  if (type === "knob") mi.addEventListener("keydown", (e) => {
    const delta = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 10, PageDown: -10 }[e.key];
    if (delta === undefined && e.key !== "Home" && e.key !== "End") return;
    e.preventDefault();
    if (learning) { arm(id); return; }
    const value = e.key === "Home" ? 0 : e.key === "End" ? 127 : Math.min(127, Math.max(0, (vals[id] ?? 64) + delta));
    run({ target: id, value });
  });
  mi.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    pointerHandled = true;
    if (learning) { arm(id); return; }
    mi.setPointerCapture(e.pointerId);
    if (type === "button") {
      run({ target: id, down: true });
      const up = () => { mi.removeEventListener("pointerup", up); mi.removeEventListener("pointercancel", up); run({ target: id, down: false }); setTimeout(() => { pointerHandled = false; }, 0); };
      mi.addEventListener("pointerup", up); mi.addEventListener("pointercancel", up);
    } else {
      const x0 = e.clientX, v0 = vals[id] ?? 64;
      const move = (ev) => run({ target: id, value: Math.max(0, Math.min(127, Math.round(v0 + (ev.clientX - x0) / 2))) });
      const up = () => { mi.removeEventListener("pointermove", move); mi.removeEventListener("pointerup", up); mi.removeEventListener("pointercancel", up); setTimeout(() => { pointerHandled = false; }, 0); };
      mi.addEventListener("pointermove", move); mi.addEventListener("pointerup", up); mi.addEventListener("pointercancel", up);
    }
  });
  if (type === "knob") mi.addEventListener("wheel", (e) => { e.preventDefault(); run({ target: id, value: Math.max(0, Math.min(127, (vals[id] ?? 64) + (e.deltaY < 0 ? 3 : -3))) }); }, { passive: false });
  return mi;
}
// a control fired: its item lights (held while a button is down; a flash for a knob)
function light(t, value, down) {
  const mi = itemOf(t);
  if (value != null) { vals[t] = value; mi?.style.setProperty("--v", value / 127); mi?.setAttribute("aria-valuenow", value); }
  if (!mi) return;
  if (typeOf(t) === "knob") {
    mi.classList.add("hit"); clearTimeout(mi._t); mi._t = setTimeout(() => mi.classList.remove("hit"), 250);
  } else mi.classList.toggle("down", !!down);
}
// what's on: the firmware's lit buttons (PLAY green, REC red...), pedals, amp, cab, aux, live
function paintStates() {
  const st = sound?.state?.();
  for (const mi of menuEl.querySelectorAll(".mi")) {
    const t = mi.dataset.t;
    let on = false, red = false;
    if (mode === "fm1" && t.startsWith("btn:")) { const id = Number(t.slice(4)); on = (leds[id] || 0) > 0.3; red = id === 13; }
    else if (t.endsWith(":on") && t.startsWith("pb:")) on = sound.pedalOn(t.split(":")[1]);
    else if (st && t === "g:amp") on = st.amp;
    else if (st && t === "g:cab") on = st.cab;
    else if (st && t === "g:aux") on = st.aux;
    else if (t === "g:live") on = document.body.classList.contains("live");
    mi.classList.toggle("lit", on);
    if (typeOf(t) !== "knob") mi.setAttribute("aria-pressed", String(on));
    mi.classList.toggle("red", on && red);
  }
  if (st && vals["g:master"] == null) itemOf("g:master")?.style.setProperty("--v", st.master / 150);
  perf?.refresh();
}

// ---------------------------------------------------------------- learning
function arm(t) {
  armed = t;
  for (const x of menuEl.querySelectorAll(".mi.armed")) x.classList.remove("armed");
  itemOf(t)?.classList.add("armed");
  document.body.classList.add("arming");
  hint.textContent = `${typeOf(t) === "knob" ? "Turn a knob or move a fader" : "Hit a pad, key, button or footswitch"} on your controller for “${labelOf(t)}”. Backspace unbinds it, Esc cancels.`;
}
function disarm(msg = "") {
  armed = null;
  document.body.classList.remove("arming");
  for (const x of menuEl.querySelectorAll(".mi.armed")) x.classList.remove("armed");
  hint.textContent = msg;
}
// true when the message was taken as the binding
function learnFrom(bytes, dev) {
  const b = bindingFrom(bytes, typeOf(armed));
  if (!b) return (bytes[0] & 0xf0) === 0x80 || (bytes[0] & 0xf0) === 0x90; // (a release: ignore; a key for a knob: keep waiting)
  if (dev) b.dev = dev;
  const t = armed;
  assign(binds, t, scopeOf(t, mode), b);
  saveBinds();
  disarm(`“${labelOf(t)}” is now ${bindText(b)}${dev ? " on " + dev : ""}.${learning ? " Click another control to bind it, or Learn to finish." : ""}`);
  renderMenu();
  return true;
}
function setLearning(on) {
  learning = on;
  $("#learn").classList.toggle("on", on);
  document.body.classList.toggle("learning", on);
  if (!on) disarm(); else hint.textContent = "Click a control, then move or hit what should play it on your controller.";
}
$("#learn").addEventListener("click", () => setLearning(!learning));
addEventListener("keydown", (e) => {
  if (!armed || e.target.closest?.("input, select, textarea")) return;
  if (e.key === "Escape") disarm();
  else if (e.key === "Backspace" || e.key === "Delete") {
    e.preventDefault();
    const t = armed;
    assign(binds, t, scopeOf(t, mode), null); saveBinds();
    disarm(`“${labelOf(t)}” is unbound.`); renderMenu();
  }
});
// Reset: this mode's controls back to the starting map, and the knobs back to where they started
// (DX7: the patch's own values, edits undone; Community: the encoders' pickup forgotten)
$("#resetmap").addEventListener("click", () => {
  binds[mode] = startingBinds(mode);
  saveBinds();
  for (const t of Object.keys(vals)) if (!t.startsWith("g:") && !t.startsWith("pb:")) delete vals[t];
  rel = new Relative(rel.step);
  if (mode === "dx7") post({ type: "action", name: "revert" });
  renderMenu();
  hint.textContent = `${MODES[mode].name} controls and knobs are reset: the starting map (an Akai MPK Mini's factory layout)`
    + (mode === "dx7" ? " and the patch as it was loaded." : ".") + " Pedal and preset bindings stay.";
});
// Refresh: restart the engine when a firmware hangs (the same firmware comes back; a DX7 keeps its edits)
$("#refreshfw").addEventListener("click", async () => {
  const b = $("#refreshfw"), patch = mode === "dx7" ? frame.contentWindow?.fwsynthDx7?.snapshot() : null;
  b.disabled = true;
  hint.textContent = mode === "fm1" ? "Restarting the firmware…" : "Restarting the DX7 engine…";
  try {
    await load();
    if (patch) { await engineReady(() => !!frame.contentWindow?.fwsynthDx7?.snapshot()); frame.contentWindow.fwsynthDx7.restore(patch); }
    hint.textContent = mode === "fm1" ? "Firmware restarted." : "DX7 engine restarted.";
  } catch (e) { hint.textContent = e.message; }
  b.disabled = false;
});
// a pedal's knob or footswitch, right-clicked on the board
function learnPedal(target) { arm(target); }

// ---------------------------------------------------------------- the keyboard
// 61 keys (C2..C7); the range follows the notes played. The mouse plays it too (drag across).
const NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const NKEYS = 61;
let base = 36;
const noteTracker = new HeldNotes(), held = noteTracker.notes;
function releaseSource(source) {
  const before = [...held];
  for (const bytes of noteTracker.release(source)) {
    if (mode === "fm1" && panelKeys) { const id = fm1KeyId(bytes[1]); if (id >= 0) post({ type: "key", id, down: false }); }
    else post({ type: "midi", bytes });
  }
  for (const n of before) noteShown(n, held.has(n));
}
function allNotesOff() {
  releaseSource();
  for (let channel = 0; channel < 16; channel++) {
    post({ type: "midi", bytes: [0xb0 | channel, 64, 0] });
    post({ type: "midi", bytes: [0xb0 | channel, 123, 0] });
  }
  if (mode === "dx7") post({ type: "action", name: "panic" });
  mouseNote = null; $("#sustain").classList.remove("lit");
}
let mouseNote = null;
function renderKeys() {
  const box = $("#keys");
  box.replaceChildren();
  const whites = [];
  for (let i = 0; i < NKEYS; i++) if (![1, 3, 6, 8, 10].includes(i % 12)) whites.push(i);
  const w = 100 / whites.length;
  for (let i = 0; i < NKEYS; i++) {
    const n = base + i, black = [1, 3, 6, 8, 10].includes(i % 12);
    const k = el("div", black ? "bk" : "wk");
    k.dataset.note = n;
    if (black) { const left = whites.filter((x) => x < i).length; k.style.left = `calc(${left * w}% - ${w * 0.32}%)`; k.style.width = `${w * 0.64}%`; }
    else if (i % 12 === 0) k.textContent = NAMES[0] + (n / 12 - 1);
    if (held.has(n)) k.classList.add("down");
    box.append(k);
  }
  applyGhosts();
}
function mousePlay(n) {
  if (mouseNote === n) return;
  if (mouseNote != null) through([0x80, mouseNote, 0]);
  mouseNote = n;
  if (n != null) through([0x90, n, 100]);
}
$("#keys").addEventListener("pointerdown", (e) => { const k = e.target.closest("[data-note]"); if (!k || e.button) return; e.preventDefault(); mousePlay(Number(k.dataset.note)); });
$("#keys").addEventListener("pointerover", (e) => { if (mouseNote == null || !e.buttons) return; const k = e.target.closest("[data-note]"); if (k) mousePlay(Number(k.dataset.note)); });
addEventListener("pointerup", () => mousePlay(null));
addEventListener("pointercancel", () => mousePlay(null));
addEventListener("blur", () => mousePlay(null));
// the computer keyboard and phones over Wi-Fi: controllers for when there's no MIDI one (inputs.js)
const inputs = initInputs({ handle, releaseSource, frame, hint, LS });
function noteShown(n, on) {
  // Ownership is updated by HeldNotes; only paint the aggregate here.
  if (on && (n < base || n >= base + NKEYS)) {
    while (n < base) base -= 12;
    while (n >= base + NKEYS) base += 12;
    renderKeys();
  } else document.querySelector(`#keys [data-note="${n}"]`)?.classList.toggle("down", on);
  chosen = 0;
  updateChords();
  overLimit();
  if (mode === "fm1") listenSoon();
}
function wheel(which, v) {
  const w = $("#" + which);
  w.style.setProperty("--v", v.toFixed(3));
  w.classList.toggle("lit", which === "bend" ? Math.abs(v) > 0.02 : v > 0.02);
}

// ---------------------------------------------------------------- voices (Community mode)
// MONO / POLY for the running firmware: its description's guess until SynthForge has heard it.
// While two or more keys are held it listens to the firmware's output for each note's pitch; a
// held key that stays silent shows the limit. Held keys past the limit turn red.
let fwId = "", known = null, an = null, anOut = null, listenT = 0;
function setVoices(id, info) {
  if (id === fwId && known) return paintVoices();
  fwId = id;
  loadCh();
  known = LS.get("voices." + id, null) || guessFromAbout(info?.about || "");
  paintVoices();
}
$("#monotoggle").addEventListener("click", () => {
  known = markMono(!(known && known.kind === "mono"));
  LS.set("voices." + fwId, known);
  paintVoices();
});
function paintVoices() {
  const mono = !!known && known.kind === "mono";
  const t = $("#monotoggle");
  t.classList.toggle("on", mono);
  t.setAttribute("aria-pressed", String(mono));
  t.title = mono ? "Marked mono: holding several keys lights them red. Click to unmark." : "Mark this firmware mono: holding several keys will light them red.";
  const b = badge(known);
  for (const e of document.querySelectorAll(".vbadge")) {
    e.textContent = b.text;
    e.className = "vbadge " + b.cls;
    e.title = b.title;
  }
  overLimit();
}
function overLimit() {
  const over = mode === "fm1" && held.size > limitOf(known);
  document.body.classList.toggle("over", over);
  hint.textContent = over ? `${badge(known).text}: this firmware plays ${limitOf(known) === 1 ? "one note" : limitOf(known) + " notes"} at a time, so not every key you hold sounds.` : hint.textContent.includes("at a time") ? "" : hint.textContent;
}
// a key that brings no sound at all: the firmware isn't listening on this channel
let heardT = 0;
function checkHeard(ch) {
  clearTimeout(heardT);
  heardT = setTimeout(() => {
    const a = analyser();
    if (!a || !held.size) return;
    const d = new Float32Array(a.fftSize);
    a.getFloatTimeDomainData(d);
    let p = 0;
    for (const v of d) if (Math.abs(v) > p) p = Math.abs(v);
    if (p < 1e-4 && !document.body.classList.contains("over") && sound.state().synthOn)
      hint.textContent = `No sound from ${$("#fwname").textContent} on MIDI channel ${ch}. Try another channel in Setup: it's remembered for this firmware.`;
    else if (hint.textContent.startsWith("No sound")) hint.textContent = "";
  }, 450);
}
function analyser() {
  const out = frame.contentWindow?.fwsynthOut;
  if (!out) return null;
  if (out !== anOut) {
    an = out.context.createAnalyser();
    an.fftSize = 16384;
    an.smoothingTimeConstant = 0.2;
    out.connect(an);
    anOut = out;
  }
  return an;
}
function listenSoon() {
  clearTimeout(listenT);
  if (held.size < 2) return;
  // again every 400 ms while they're held: the notes take a moment to reach the output
  const tick = () => { if (held.size >= 2 && mode === "fm1") { measureVoices(); listenT = setTimeout(tick, 400); } };
  listenT = setTimeout(tick, 300);
}
function measureVoices() {
  const a = analyser();
  if (!a || held.size < 2) return { why: a ? "fewer than 2 keys" : "no audio output yet" };
  const d = new Float32Array(a.frequencyBinCount);
  a.getFloatFrequencyData(d);
  const per = a.context.sampleRate / a.fftSize;
  const levelAt = (f) => { const c = Math.round(f / per); let m = -200; for (let i = c - 2; i <= c + 2; i++) if (d[i] > m) m = d[i]; return m; };
  if (known && known.from === "you") return { why: "you set it with the Mono button" };
  const m = countSounding([...held], levelAt);
  if (!m) return { why: "no pitch found", levels: [...held].map((n) => Math.round(levelAt(440 * 2 ** ((n - 69) / 12)))) };
  known = learnVoices(known, m);
  LS.set("voices." + fwId, known);
  paintVoices();
  return m;
}

// ---------------------------------------------------------------- chords (DX7 mode)
// The chord the held keys make, and the chords they could become: the first (or the one the
// pointer is on) shows its missing notes on the keyboard in blue, above the lowest key held.
let chosen = 0, ghosts = [];
function updateChords() {
  const name = $("#chordname"), box = $("#chordsugg");
  const notes = [...held];
  if (mode !== "dx7" || !notes.length) {
    name.className = "idle";
    name.textContent = "Play some keys: the chord shows here, and the keys that would make one light up blue.";
    box.replaceChildren();
    ghosts = [];
    return applyGhosts();
  }
  const c = identify(notes);
  name.className = "";
  name.textContent = c ? c.name : notes.length === 1 ? noteName(notes[0])
    : [...new Set(notes.sort((a, b) => a - b).map((n) => NOTE_NAMES[n % 12]))].join(" ");
  const s = suggest(notes, 6);
  if (chosen >= s.length) chosen = 0;
  box.replaceChildren(...s.map((x, i) => {
    const chip = document.createElement("span");
    chip.className = "chip" + (i === chosen ? " sel" : "");
    chip.innerHTML = `<b></b><span></span>`;
    chip.querySelector("b").textContent = x.name;
    chip.querySelector("span").textContent = "+ " + x.missing.map((p) => NOTE_NAMES[p]).join(" ");
    chip.addEventListener("pointerenter", () => { chosen = i; updateChords(); });
    return chip;
  }));
  ghosts = s.length ? voice(notes, s[chosen].missing) : [];
  applyGhosts();
}
function applyGhosts() {
  for (const k of document.querySelectorAll("#keys .ghost")) {
    k.classList.remove("ghost");
    const n = Number(k.dataset.note);
    if (k.classList.contains("wk")) k.textContent = n % 12 === 0 ? "C" + (n / 12 - 1) : "";
  }
  for (const n of ghosts) {
    const k = document.querySelector(`#keys [data-note="${n}"]`);
    if (!k || held.has(n)) continue;
    k.classList.add("ghost");
    k.dataset.label = NOTE_NAMES[n % 12];
    if (k.classList.contains("wk")) k.textContent = NOTE_NAMES[n % 12];
  }
}

// ---------------------------------------------------------------- Send to: a second output
// The final output (window.fwsynthFinal) also goes to a MediaStream played on the chosen device,
// so the sound can reach a virtual cable (VB-CABLE, which the installer names "SynthForge":
// Audacity records the input "SynthForge") while it still plays here. Kept by the device's name:
// the ids change with the app's port.
const sendSel = $("#sendto"), sendEl = new Audio();
let sendOut = null, sendDest = null;
async function listOutputs() {
  // never chosen (null): the VB-CABLE the installer put in, so other apps can record SynthForge
  const saved = LS.get("sendto", null);
  const want = sendSel.value ? sendSel.selectedOptions[0].text : saved;
  const all = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "audiooutput");
  const outs = all.filter((d) => d.deviceId !== "default" && d.deviceId !== "communications");
  listHear(outs, all.find((d) => d.deviceId === "default"));
  sendSel.length = 1;
  for (const d of outs) sendSel.add(new Option(d.label || "output " + (sendSel.length), d.deviceId));
  // the installer names the cable "SynthForge" (older installs "fwsynth"; an existing VB-CABLE keeps "CABLE")
  const cable = [...sendSel.options].find((o) => CABLE.test(o.text));
  const recName = cable && /^(fwsynth|synthforge)/i.test(cable.text) ? cable.text.split(" (")[0] : "CABLE Output";
  $("#recname").textContent = recName;
  $("#recinfo").title = `Other apps record SynthForge from the input called “${recName}”: pick it as the recording device in Audacity, a DAW or OBS.`;
  const o = want === null ? cable : [...sendSel.options].find((o) => o.text === want);
  sendSel.value = o ? o.value : "";
  $("#recinfo").hidden = !cable;
  $("#cableoffer").hidden = !!cable || !window.fwsynthNative;
  $("#recinfo").classList.toggle("on", !!cable && sendSel.value === cable.value);
  wireSend();
}
// Hear on: where the engine itself plays. Installing VB-CABLE makes it Windows' default output,
// which would send the sound only into the cable, so "Windows default" is offered only while the
// default is a real device; otherwise the speakers/headphones are picked. Kept by name.
const hearSel = $("#hearon");
const metronome = initMetronome({ LS,
  getSink: () => ({ id: hearSel.value, available: !!hearSel.options.length }),
  say: text => { hint.textContent = text; }, onChange: () => perf?.refresh(),
});
const CABLE = /VB-Audio Virtual Cable/i;
function listHear(outs, def) {
  const want = hearSel.options.length ? hearSel.selectedOptions[0]?.text : LS.get("hearon", null);
  const defIsCable = !!def && CABLE.test(def.label);
  hearSel.length = 0;
  if (!defIsCable) hearSel.add(new Option("Windows default", ""));
  const real = outs.filter((d) => !CABLE.test(d.label));
  for (const d of real) hearSel.add(new Option(d.label || "output", d.deviceId));
  let o = [...hearSel.options].find((o) => o.text === want);
  if (!o) o = defIsCable ? [...hearSel.options].find((o) => /speaker|headphone|headset/i.test(o.text)) || hearSel.options[0] : hearSel.options[0];
  if (o) hearSel.value = o.value;
  applyHear();
}
async function applyHear() {
  const ctx = frame.contentWindow?.fwsynthOut?.context;
  try {
    if (ctx?.setSinkId && hearSel.options.length && ctx.sinkId !== hearSel.value) await ctx.setSinkId(hearSel.value);
    await metronome.setOutput();
  }
  catch (e) { hint.textContent = "Hear on: " + e.message; }
}
hearSel.addEventListener("change", () => { LS.set("hearon", hearSel.selectedOptions[0].text); applyHear(); });
setInterval(applyHear, 1000); // the engine page reloads with each mode/firmware switch

const finalOut = () => frame.contentWindow?.fwsynthFinal || frame.contentWindow?.fwsynthOut;
async function wireSend() {
  const out = finalOut();
  if (!sendSel.value || !out) {
    if (!sendSel.value) { sendEl.pause(); sendEl.srcObject = null; }
    return;
  }
  if (out !== sendOut) {
    if (sendOut && sendDest) try { sendOut.disconnect(sendDest); } catch {} // (the pre-chain tap, once the chain is in)
    sendDest = out.context.createMediaStreamDestination();
    out.connect(sendDest);
    sendOut = out;
    sendEl.srcObject = sendDest.stream;
  }
  try {
    if (sendEl.sinkId !== sendSel.value) await sendEl.setSinkId(sendSel.value);
    await sendEl.play();
  } catch (e) { hint.textContent = "Send to: " + e.message; }
}
// no cable yet: "Install recording device" (VB-Audio's VB-CABLE, named "SynthForge"); once it
// shows up, SynthForge sends to it
$("#cableinstall").addEventListener("click", async () => {
  const b = $("#cableinstall");
  b.disabled = true; b.textContent = "Installing… (allow it in Windows' prompt)";
  const r = await window.fwsynthNative.installCable();
  if (r.ok) {
    LS.set("sendto", null); // send to the new cable
    for (let i = 0; i < 20 && $("#recinfo").hidden; i++) { await listOutputs(); await new Promise((ok) => setTimeout(ok, 500)); }
    hint.textContent = $("#recinfo").hidden ? "Recording device installed: restart Windows to finish." : "Recording device ready: pick “SynthForge” as the input in Audacity, a DAW or OBS.";
  } else hint.textContent = r.error === "cancelled" ? "Install cancelled." : "Couldn't install the recording device: " + r.error;
  b.disabled = false; b.textContent = "Install recording device";
});
sendSel.addEventListener("change", () => { LS.set("sendto", sendSel.value ? sendSel.selectedOptions[0].text : ""); sendOut = null; listOutputs(); });
navigator.mediaDevices?.addEventListener("devicechange", listOutputs);
setInterval(() => { if (sendSel.value && finalOut() !== sendOut) wireSend(); }, 1000);
listOutputs();

// ---------------------------------------------------------------- sound, presets, offline
// what plays into the pedalboard: its input cable's label
const boardSource = () => mode === "fm1"
  ? { label: $("#fwname").textContent !== "–" ? $("#fwname").textContent : "FM-1 firmware", sub: "Community firmware" }
  : { label: dx7Name || "DX7", sub: "DX7" + (dx7Bank ? " · " + dx7Bank : "") };
let dx7Name = "", dx7Bank = "", lastSource = "";
setInterval(() => { // the firmware or patch changed: relabel the cable
  const k = JSON.stringify(boardSource());
  if (k !== lastSource) { lastSource = k; sound.board.paintRig(); }
}, 500);
sound = initSound({ LS, hint, frame, onLearn: learnPedal, source: boardSource });
sound.onChange = () => paintStates();
// what each folded section is set to, on its title bar
const pick = (sel) => sel?.selectedOptions?.[0]?.text?.trim() || "";
const slot = (k, name) => {
  const s = $(`#slot-${k}`);
  return s.querySelector(".power").getAttribute("aria-pressed") === "true" ? `${name} ${pick(s.querySelector(".pick")) || "on"}` : `${name} off`;
};
function summarize() {
  summary("fw", $("#fwname").textContent !== "–" ? $("#fwname").textContent + " · " + $("#fwbar .vbadge").textContent : "");
  summary("engine", [dx7Name, dx7Bank].filter(Boolean).join(" · ") + " · 6 operators");
  const edit = $("#chainsel .on")?.textContent || "SYNTH";
  summary("amp", `${edit} chain · ${slot("nam", "Amp")} · ${slot("ir", "Cab")}` + ($("#auxon").getAttribute("aria-pressed") === "true" ? " · aux in on" : "") + (sound.status()?.aux?.cleanup?.enabled ? " · voice cleanup on" : ""));
  const peds = [...document.querySelectorAll("#board .pedal")], on = peds.filter((p) => p.classList.contains("on"));
  summary("board", peds.length ? `${on.length} of ${peds.length} on` + (on.length ? " · " + on.map((p) => p.querySelector(".model")?.textContent || "").filter(Boolean).slice(0, 5).join(" → ") : "") : "no pedals yet");
  summary("controls", `${document.querySelectorAll("#menu .mi:not(.unbound)").length} bound · last: ${$("#lastin").textContent}`);
}
setInterval(summarize, 400); summarize();
// the pedals' knobs and footswitches (both chains), as menu items
function syncPedalTargets() {
  const t = sound.targets(), key = JSON.stringify(t);
  if (key === syncPedalTargets.key) return;
  syncPedalTargets.key = key;
  pedalTargets = t;
  renderMenu();
}
setInterval(syncPedalTargets, 300);

// a performance preset: everything you hear and how you play it
const capture = () => JSON.parse(JSON.stringify({
  mode, fw: fwId, ch: midiCh, dx7: mode === "dx7" ? frame.contentWindow?.fwsynthDx7?.snapshot() || dx7Patch : dx7Patch, binds, sound: sound.snapshot(),
}));
function engineReady(test) {
  return new Promise((resolve, reject) => {
    const finish = (error) => { clearTimeout(timer); removeEventListener("message", check); error ? reject(error) : resolve(); };
    const check = () => { try { if (test()) finish(); } catch { /* iframe is navigating */ } };
    const timer = setTimeout(() => finish(new Error("The synth took too long to become ready.")), 15000);
    addEventListener("message", check); check();
  });
}
async function restore(d) {
  allNotesOff();
  if (d.binds) { for (const k of Object.keys(binds)) binds[k] = d.binds[k] || (k === "all" ? {} : startingBinds(k)); saveBinds(); }
  if (d.mode === "fm1" && d.fw) LS.set("midich.fw." + d.fw, d.ch ?? 0);
  if (d.mode === "dx7") LS.set("midich.dx7", d.ch ?? 0);
  if (d.mode && d.mode !== mode) await setMode(d.mode);
  if (mode === "dx7" && d.dx7) {
    await engineReady(() => !!frame.contentWindow?.fwsynthDx7?.snapshot());
    frame.contentWindow.fwsynthDx7.restore(d.dx7);
  }
  if (mode === "fm1" && d.fw) {
    await engineReady(() => fwSel.options.length > 1);
    if (d.fw !== fwId) { $("#lcdnote").textContent = "loading…"; post({ type: "fw", id: d.fw }); await engineReady(() => fwId === d.fw); }
  }
  await sound.restore(d.sound);
  loadCh(); renderMenu();
}
const liveToggles = () => {
  const st = sound.state();
  const items = [
    { label: "AMP", on: st.amp, click: () => sound.toggleSlot("nam") },
    { label: "CAB", on: st.cab, click: () => sound.toggleSlot("ir") },
    { label: "AUX IN", on: st.aux, click: () => sound.setAuxOn(!st.aux) },
    { label: `Metronome · ${metronome.state().bpm} BPM`, on: metronome.state().running, click: () => metronome.toggle().catch(e => { hint.textContent = e.message; }) },
    ...sound.targets().pad.map((p) => ({ label: p.label.replace(/ on\/off$/, ""), on: sound.pedalOn(p.id.split(":")[1]), click: () => sound.control(p.id, null, true) })),
  ];
  return { master: st.master, items, setMaster: (v) => sound.setLevel("master", v / 150) };
};
perf = initPerf({ LS, say: (t) => { hint.textContent = t; }, capture, restore, toggles: liveToggles });
initOffline({ say: (t) => { hint.textContent = t; } });
// the assistant: the app's tools for any model (in the panel) and for MCP clients
initAgent({
  sound, perf, frame, run, handle, allNotesOff, inputs,
  mode: () => mode,
  setMode: (m) => setMode(m),
  // how many notes the running firmware plays at once (catalog guess, heard, or the Mono button)
  voices: () => ({ limit: mode === "fm1" ? limitOf(known) : Infinity, label: mode === "fm1" ? badge(known).text : "POLY · 16", from: mode === "fm1" ? known?.from || null : "dx7" }),
  say: (t) => { hint.textContent = t; },
  menu: () => [...menuEl.querySelectorAll(".mi")].map((mi) => ({ id: mi.dataset.t, label: mi.querySelector(".l")?.textContent || mi.dataset.t,
    type: mi.classList.contains("knob") ? "knob" : "button", binding: mi.querySelector(".b")?.textContent || "", group: mi.closest(".grp")?.querySelector("h4")?.textContent || "" })),
  refresh: async () => {
    const b = $("#refreshfw"); b.click();
    for (let i = 0; i < 300 && !b.disabled; i++) await new Promise((r) => setTimeout(r, 20)); // (it disables itself while restarting)
    while (b.disabled) await new Promise((r) => setTimeout(r, 100));
  },
});

syncPedalTargets();
renderKeys();
setMode(mode).catch((e) => { hint.textContent = e.message; });
// (the test scripts play through this, as a controller would)
window.fwsynth = { handle, measureVoices, board: () => sound.board, binds: () => binds, perf: () => perf, sound: () => sound, metronome: () => metronome,
  fx: () => sound.status(), addFile: (f, k) => sound.addFile(f, k),
  hear: () => ({ sink: frame.contentWindow?.fwsynthOut?.context.sinkId, picked: hearSel.selectedOptions[0]?.text }),
  send: () => ({ playing: !sendEl.paused, sink: sendEl.sinkId, tracks: sendEl.srcObject?.getAudioTracks().length || 0 }) };
