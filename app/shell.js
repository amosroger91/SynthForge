// The shell: opens the MPK Mini over Web MIDI, turns its controls into the current mode's actions
// (mapping.js) and posts them into the engine iframe (fm1/ the emulator, dx7/ the DX7). It draws
// the MPK with everything that's pressed, and in firmware mode the firmware's screen and LEDs (the
// emulator's page runs hidden). Only the shell opens the controller: on Windows a MIDI input can
// be open in one place at a time.
import {
  KNOBS, CONTROLS, isKnob, defaultProfile, matchControl, bindingFrom, MODES, targetLabel, targetsFor, extraTargets, Relative, fm1KeyId,
} from "./mapping.js";
import { identify, suggest, voice, noteName, NOTE_NAMES } from "./chords.js";
import { initSound } from "./sound.js";
import { guessFromAbout, countSounding, learn as learnVoices, badge, limitOf, markMono } from "./voices.js";

const $ = (s) => document.querySelector(s);
const LS = {
  get(k, d) { try { const v = localStorage.getItem("fwsynth." + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem("fwsynth." + k, JSON.stringify(v)); } catch { /* private window */ } },
};

let mode = LS.get("mode", "fm1");
if (!MODES[mode]) mode = "fm1";
let profile = { ...defaultProfile(), ...LS.get("profile", {}) };
const maps = Object.fromEntries(Object.keys(MODES).map((m) => [m, { ...MODES[m].defaults, ...LS.get("map." + m, {}) }]));
let midiCh = LS.get("midich", 0);          // 0 = as the controller sends
let panelKeys = LS.get("panelkeys", false);
let rel = new Relative(LS.get("step", 2));
let learning = false, learnCtl = null, bank = "A";
let leds = [];                             // the firmware's LED levels by FM-1 matrix id
const frame = $("#engine"), hint = $("#hint");

// ---------------------------------------------------------------- engine iframe
const post = (m, transfer) => frame.contentWindow?.postMessage({ source: "fwsynth", ...m }, location.origin, transfer);
async function exists(url) { try { return (await fetch(url, { method: "HEAD" })).ok; } catch { return false; } }
async function load() {
  const src = mode === "fm1" ? "fm1/index.html" : "dx7/index.html";
  const ok = await exists(src);
  frame.src = ok ? src + (mode === "fm1" ? "?autostart=1" : "") : "missing.html?mode=" + mode;
  document.body.classList.toggle("nobuild", !ok);
  if (mode === "fm1") $("#lcdnote").textContent = ok ? "starting…" : "the emulator isn't built: npm run build:fm1";
}

function setMode(m) {
  mode = m;
  LS.set("mode", m);
  rel = new Relative(rel.step);
  leds = [];
  for (const b of document.querySelectorAll("#modes button")) b.classList.toggle("on", b.dataset.mode === m);
  document.body.classList.toggle("mode-fm1", m === "fm1");
  document.body.classList.toggle("mode-dx7", m === "dx7");
  renderMpk();
  renderEditor();
  updateChords();
  loadCh();
  load();
}
for (const b of document.querySelectorAll("#modes button")) b.addEventListener("click", () => mode !== b.dataset.mode && setMode(b.dataset.mode));

// ---------------------------------------------------------------- from the engine
const lcd = $("#lcd").getContext("2d");
const lcdImg = new ImageData(240, 240), lcdPx = new Uint32Array(lcdImg.data.buffer);
const RGBA = new Uint32Array(65536);       // RGB565 -> canvas RGBA (little-endian ABGR)
for (let p = 0; p < 65536; p++) {
  const r = Math.round(((p >> 11) * 255) / 31), g = Math.round((((p >> 5) & 63) * 255) / 63), b = Math.round(((p & 31) * 255) / 31);
  RGBA[p] = 0xff000000 | (b << 16) | (g << 8) | r;
}
addEventListener("message", (e) => {
  const m = e.data;
  if (e.origin !== location.origin || !m) return;
  if (m.source === "fm1-bridge") {
    if (m.type === "lcd") {
      for (let i = 0; i < 57600; i++) lcdPx[i] = RGBA[m.px[i]];
      lcd.putImageData(lcdImg, 0, 0);
      $("#lcdnote").textContent = "";
    } else if (m.type === "leds") { leds = m.leds; showLeds(); }
    else if (m.type === "status") $("#emustatus").textContent = m.text;
    else if (m.type === "firmwares") fillFirmwares(m);
  } else if (m.source === "dx7" && m.type === "status" && !learning) hint.textContent = m.text;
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

// ---------------------------------------------------------------- MIDI in
let access = null;
const inSel = $("#midiin");
function connect() {
  if (!access) return;
  const names = [...access.inputs.values()].map((i) => i.name);
  const want = inSel.value || LS.get("input", "") || names.find((n) => /mpk/i.test(n)) || "";
  inSel.length = 1;
  for (const n of names) inSel.add(new Option(n, n));
  inSel.value = names.includes(want) ? want : "";
  for (const i of access.inputs.values()) i.onmidimessage = i.name === inSel.value ? onMidi : null;
  if (!inSel.value) hint.textContent = names.length ? "Pick your controller at the top." : "No MIDI input found: plug in the MPK.";
}
inSel.addEventListener("change", () => { LS.set("input", inSel.value); connect(); });
if (navigator.requestMIDIAccess) {
  navigator.requestMIDIAccess().then((a) => { access = a; a.onstatechange = connect; connect(); },
    () => (hint.textContent = "MIDI access was refused"));
} else hint.textContent = "no Web MIDI here";

let actOff = 0;
function onMidi(e) { handle(Array.from(e.data)); }
function handle(bytes) {
  if (!bytes.length || bytes[0] >= 0xf8) return;          // clock, active sensing
  $("#act").classList.add("on");
  clearTimeout(actOff);
  actOff = setTimeout(() => $("#act").classList.remove("on"), 100);

  if (learning && learnCtl) return learn(bytes);
  if (pbLearn) return learnPedal(bytes);
  const m = matchControl(profile, bytes);
  if (m) return control(m);

  const st = bytes[0] & 0xf0;
  if (st === 0xe0) stick(((bytes[2] << 7) | bytes[1]) / 8192 - 1, null);
  if (st === 0xb0 && bytes[1] === 1) stick(null, bytes[2] / 127);
  if (st === 0xb0 && bytes[1] === 64) $("#sustain").classList.toggle("lit", bytes[2] >= 64);
  if (st === 0x90 || st === 0x80) noteShown(bytes[1], st === 0x90 && bytes[2] > 0);
  if (mode === "fm1" && panelKeys && (st === 0x90 || st === 0x80)) {
    const id = fm1KeyId(bytes[1]);
    if (id >= 0) post({ type: "key", id, down: st === 0x90 && bytes[2] > 0 });
    return;
  }
  if (midiCh && bytes[0] < 0xf0) bytes[0] = (bytes[0] & 0xf0) | (midiCh - 1);
  post({ type: "midi", bytes });
  if (mode === "fm1" && st === 0x90 && bytes[2] > 0) checkHeard((bytes[0] & 15) + 1);
}

function control({ ctl, value, down, momentary }) {
  show(ctl, value, down);
  const t = maps[mode][ctl];
  if (!t || t === "none") return;
  if (t.startsWith("pb:")) return sound.board.control(t, value, down);
  if (mode === "fm1") {
    if (t.startsWith("enc:")) {
      const n = rel.clicks(ctl, value);
      if (n) post({ type: "enc", i: Number(t.slice(4)), clicks: n });
    } else if (t === "pot") post({ type: "pot", value: Math.round((value / 127) * 1023) });
    else if (t.startsWith("btn:")) {
      const id = Number(t.slice(4));
      post({ type: "key", id, down });
      if (momentary) setTimeout(() => post({ type: "key", id, down: false }), 90);
    } else if (t.startsWith("step:") && down) {
      const [, i, d] = t.split(":");
      post({ type: "enc", i: Number(i), clicks: Number(d) });
    }
  } else if (t.startsWith("p:")) post({ type: "param", name: t.slice(2), value });
  else if (down) post({ type: "action", name: t });
}

// ---------------------------------------------------------------- a pedal's knob or footswitch -> the MPK
// right-click on the board, then turn a knob (for a pedal knob) or hit a pad (for a footswitch):
// that MPK control now plays it, in the mode you're in (Escape cancels)
let pbLearn = null;
function startPedalLearn(target, kind, label) {
  pbLearn = { target, kind, label };
  document.body.classList.add("pblearn");
  hint.textContent = `${kind === "knob" ? "Turn a knob" : "Hit a pad"} on the MPK for “${label}” (Escape cancels).`;
}
function learnPedal(bytes) {
  const m = matchControl(profile, bytes);
  if (!m || (pbLearn.kind === "knob") !== isKnob(m.ctl) || (pbLearn.kind === "pad" && !m.down)) return;
  for (const c of CONTROLS) if (maps[mode][c] === pbLearn.target) maps[mode][c] = MODES[mode].defaults[c] === pbLearn.target ? "none" : MODES[mode].defaults[c];
  maps[mode][m.ctl] = pbLearn.target;
  saveMap();
  const what = isKnob(m.ctl) ? `Knob ${m.ctl.slice(1)}` : `Pad ${m.ctl.slice(1)} (bank ${m.ctl[0]})`;
  hint.textContent = `${what} now plays “${pbLearn.label}” in ${MODES[mode].name} mode.`;
  pbLearn = null;
  document.body.classList.remove("pblearn");
  renderMpk(); renderEditor();
}
addEventListener("keydown", (e) => { if (e.key === "Escape" && pbLearn) { pbLearn = null; document.body.classList.remove("pblearn"); hint.textContent = ""; } });
function saveMap() {
  LS.set("map." + mode, Object.fromEntries(Object.entries(maps[mode]).filter(([k, v]) => MODES[mode].defaults[k] !== v)));
}

// ---------------------------------------------------------------- learning
function learn(bytes) {
  const b = bindingFrom(bytes, learnCtl);
  if (!b) return;
  for (const c of CONTROLS)                     // one MIDI message, one control
    if (c !== learnCtl && profile[c] && profile[c].kind === b.kind && profile[c].ch === b.ch && profile[c].num === b.num) profile[c] = null;
  profile[learnCtl] = b;
  LS.set("profile", profile);
  hint.textContent = `${learnCtl} learned (${bindText(b)}). Click another control, or Learn again to finish.`;
  learnCtl = null;
  renderMpk();
  renderEditor();
}
function setLearning(on) {
  learning = on;
  learnCtl = null;
  $("#learn").classList.toggle("on", on);
  document.body.classList.toggle("learning", on);
  hint.textContent = on ? `Click a knob or pad on the drawing (pads learn for bank ${bank}; click BANK to switch), then move or hit it on the MPK.` : "";
  renderMpk();
}
$("#learn").addEventListener("click", () => setLearning(!learning));
$("#edit").addEventListener("click", () => {
  $("#editor").hidden = !$("#editor").hidden;
  $("#edit").classList.toggle("on", !$("#editor").hidden);
});
$("#resetmap").addEventListener("click", () => {
  maps[mode] = { ...MODES[mode].defaults };
  LS.set("map." + mode, {});
  renderMpk();
  renderEditor();
});
$("#resetprofile").addEventListener("click", () => {
  profile = defaultProfile();
  LS.set("profile", {});
  renderEditor();
});
$("#bankbtn").addEventListener("click", () => setBank(bank === "A" ? "B" : "A"));
$("#bankbtn").style.cursor = "pointer";

// ---------------------------------------------------------------- the MPK drawing
const bindText = (b) => (!b ? "unset" : `${b.kind === "cc" ? "CC" : b.kind === "note" ? "note" : "PC"} ${b.num} · ch ${b.ch + 1}`);
const label = (ctl) => targetLabel(mode, ctl, maps[mode][ctl]);
function renderMpk() {
  // pads as on the device: 5-8 on top, 1-4 below; each shows both banks, the live one large
  $("#pads").replaceChildren(...[5, 6, 7, 8, 1, 2, 3, 4].map((n) => {
    const el = document.createElement("div");
    el.className = "pad" + (learnCtl === bank + n ? " learning" : "");
    el.dataset.pad = n;
    el.innerHTML = `<span class="n">${n}</span><span class="a"></span><span class="b"></span>`;
    el.querySelector(".a").textContent = label("A" + n);
    el.querySelector(".b").textContent = label("B" + n);
    el.title = `Pad ${n}\nBank A: ${label("A" + n)} (${bindText(profile["A" + n])})\nBank B: ${label("B" + n)} (${bindText(profile["B" + n])})`;
    el.addEventListener("click", () => startLearn(bank + n));
    return el;
  }));
  $("#knobs").replaceChildren(...KNOBS.map((k) => {
    const el = document.createElement("div");
    el.className = "knob" + (learnCtl === k ? " learning" : "");
    el.dataset.ctl = k;
    el.innerHTML = `<div class="cap"></div><span class="t"></span><span class="k">${k}</span>`;
    el.querySelector(".t").textContent = label(k);
    el.title = `${k}: ${label(k)} (${bindText(profile[k])})`;
    if (knobVal[k] !== undefined) el.style.setProperty("--v", knobVal[k] / 127);
    el.addEventListener("click", () => startLearn(k));
    return el;
  }));
  showLeds();
}
function startLearn(ctl) {
  if (!learning) return;
  learnCtl = ctl;
  hint.textContent = `Move or hit ${isKnob(ctl) ? "knob " + ctl : "pad " + ctl.slice(1) + " (bank " + ctl[0] + ")"} on the MPK…`;
  renderMpk();
}
function setBank(b) {
  bank = b;
  $("#mpk").classList.toggle("bankB", b === "B");
  $("#bankbtn").textContent = "BANK " + b;
  $("#bankbtn").classList.toggle("lit", b === "B");
}
const knobVal = {};
function show(ctl, value, down) {
  if (isKnob(ctl)) {
    const el = document.querySelector(`.knob[data-ctl="${ctl}"]`);
    knobVal[ctl] = value;
    if (!el) return;
    el.style.setProperty("--v", value / 127);
    el.classList.add("hit");
    clearTimeout(el._t);
    el._t = setTimeout(() => el.classList.remove("hit"), 250);
    return;
  }
  if (ctl[0] !== bank) setBank(ctl[0]);          // a pad from the other bank: the MPK's BANK was pressed
  document.querySelector(`.pad[data-pad="${ctl.slice(1)}"]`)?.classList.toggle("down", !!down);
}
// pads whose FM-1 button is lit by the firmware light up too (PLAY green, REC red...)
const FM1_BTN_NAMES = ["OCT-", "OCT+", "FX", "SCL", "ENV", "LFO", "EDIT", "GLO", "HOME", "SAVE", "ARP", "SEQ", "PLAY", "REC"];
function showLeds() {
  for (const el of document.querySelectorAll(".pad")) {
    const t = maps[mode][bank + el.dataset.pad] || "";
    const id = mode === "fm1" && t.startsWith("btn:") ? Number(t.slice(4)) : -1;
    const on = id >= 0 && (leds[id] || 0) > 0.3;
    el.classList.toggle("lit", on);
    el.classList.toggle("red", on && id === 13);
  }
  const box = $("#leds");
  if (box.children.length !== 14) box.replaceChildren(...FM1_BTN_NAMES.map((n) => Object.assign(document.createElement("span"), { className: "led", innerHTML: `<i></i>${n}` })));
  [...box.children].forEach((el, i) => { el.classList.toggle("on", (leds[i] || 0) > 0.3); el.classList.toggle("red", i === 13); });
}
function stick(x, y) {
  const s = $("#stick");
  if (x !== null) s.style.setProperty("--x", x.toFixed(3));
  if (y !== null) s.style.setProperty("--y", y.toFixed(3));
}

// the 25 keys; the MPK's OCT buttons only shift the notes it sends, so the drawn range follows
// the notes (and the OCT lights show how far it's shifted from C3..C5)
const NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
let base = 48;
const held = new Set();
function renderKeys() {
  const box = $("#keys");
  box.replaceChildren();
  const whites = [];
  for (let i = 0; i < 25; i++) if (![1, 3, 6, 8, 10].includes(i % 12)) whites.push(i);
  const w = 100 / whites.length;
  for (let i = 0; i < 25; i++) {
    const n = base + i, black = [1, 3, 6, 8, 10].includes(i % 12);
    const el = document.createElement("div");
    el.className = black ? "bk" : "wk";
    el.dataset.note = n;
    if (black) { const left = whites.filter((x) => x < i).length; el.style.left = `calc(${left * w}% - ${w * 0.3}%)`; el.style.width = `${w * 0.6}%`; }
    else if (i % 12 === 0) el.textContent = NAMES[0] + (n / 12 - 1);
    if (held.has(n)) el.classList.add("down");
    box.append(el);
  }
  applyGhosts();
  const shift = (base - 48) / 12;
  $("#octdn").classList.toggle("lit", shift < 0);
  $("#octup").classList.toggle("lit", shift > 0);
  $("#octdn").textContent = shift < 0 ? `OCT ${shift}` : "OCT −";
  $("#octup").textContent = shift > 0 ? `OCT +${shift}` : "OCT +";
}
function noteShown(n, on) {
  if (on) held.add(n); else held.delete(n);
  if (on && (n < base || n > base + 24)) {
    while (n < base) base -= 12;
    while (n > base + 24) base += 12;
    return renderKeys();
  }
  document.querySelector(`#keys [data-note="${n}"]`)?.classList.toggle("down", on);
  chosen = 0;
  updateChords();
  overLimit();
  if (mode === "fm1") listenSoon();
}

// ---------------------------------------------------------------- voices (Community mode)
// MONO / POLY for the running firmware: its description's guess until fwsynth has heard it. While
// two or more keys are held it listens to the firmware's output for each note's pitch; a held key
// that stays silent shows the limit. Held keys past the limit turn red.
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
  for (const el of document.querySelectorAll(".vbadge")) {
    el.textContent = b.text;
    el.className = "vbadge " + b.cls;
    el.title = b.title;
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
    if (p < 1e-4 && !document.body.classList.contains("over"))
      hint.textContent = `No sound from ${$("#fwname").textContent} on MIDI channel ${ch}. Try another Ch at the top: it's remembered for this firmware.`;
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
// pointer is on) shows its missing notes on the drawing in blue, above the lowest key held.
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
  for (const el of document.querySelectorAll("#keys .ghost")) {
    el.classList.remove("ghost");
    const n = Number(el.dataset.note);
    if (el.classList.contains("wk")) el.textContent = n % 12 === 0 ? "C" + (n / 12 - 1) : "";
  }
  for (const n of ghosts) {
    const el = document.querySelector(`#keys [data-note="${n}"]`);
    if (!el || held.has(n)) continue;
    el.classList.add("ghost");
    el.dataset.label = NOTE_NAMES[n % 12];
    if (el.classList.contains("wk")) el.textContent = NOTE_NAMES[n % 12];
  }
}

// ---------------------------------------------------------------- map editor
function renderEditor() {
  $("#edtitle").textContent = `What the MPK does in ${MODES[mode].name}`;
  $("#edgrid").replaceChildren(...CONTROLS.map((ctl) => {
    const l = document.createElement("label");
    l.textContent = isKnob(ctl) ? `Knob ${ctl.slice(1)}` : `Pad ${ctl.slice(1)} · bank ${ctl[0]}`;
    const sel = document.createElement("select");
    for (const t of targetsFor(mode, ctl)) sel.add(new Option(t.label, t.id));
    sel.value = maps[mode][ctl] || "none";
    if (sel.value !== (maps[mode][ctl] || "none")) { sel.add(new Option("(a removed pedal)", maps[mode][ctl])); sel.value = maps[mode][ctl]; }
    sel.addEventListener("change", () => {
      maps[mode][ctl] = sel.value;
      saveMap();
      renderMpk();
    });
    const small = document.createElement("small");
    small.textContent = bindText(profile[ctl]);
    l.append(sel, small);
    return l;
  }));
}

// ---------------------------------------------------------------- Send to: a second output
// The engine's output (its window.fwsynthOut) also goes to a MediaStream played on the chosen
// device, so the sound can reach a virtual cable (VB-CABLE, which the installer
// names "fwsynth": Audacity records the input "fwsynth")
// while it still plays here. Kept by the device's name: the ids change with the app's port.
const sendSel = $("#sendto"), sendEl = new Audio();
let sendOut = null, sendDest = null;
async function listOutputs() {
  // never chosen (null): the VB-CABLE the installer put in, so other apps can record fwsynth
  const saved = LS.get("sendto", null);
  const want = sendSel.value ? sendSel.selectedOptions[0].text : saved;
  const all = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "audiooutput");
  const outs = all.filter((d) => d.deviceId !== "default" && d.deviceId !== "communications");
  listHear(outs, all.find((d) => d.deviceId === "default"));
  sendSel.length = 1;
  for (const d of outs) sendSel.add(new Option(d.label || "output " + (sendSel.length), d.deviceId));
  // the installer names the cable "fwsynth" (an existing VB-CABLE keeps its "CABLE" names)
  const cable = [...sendSel.options].find((o) => /VB-Audio Virtual Cable/i.test(o.text));
  const recName = cable && /^fwsynth/i.test(cable.text) ? "fwsynth" : "CABLE Output";
  $("#recname").textContent = recName;
  $("#recinfo").title = `Other apps record fwsynth from the input called “${recName}”: pick it as the recording device in Audacity, a DAW or OBS.`;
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
const CABLE = /VB-Audio Virtual Cable/i;
function listHear(outs, def) {
  const want = hearSel.value !== undefined && hearSel.options.length ? hearSel.selectedOptions[0]?.text : LS.get("hearon", null);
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
  if (!ctx?.setSinkId || !hearSel.options.length) return;
  try { if (ctx.sinkId !== hearSel.value) await ctx.setSinkId(hearSel.value); }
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
    if (sendOut && sendDest) try { sendOut.disconnect(sendDest); } catch {} // (the pre-amp tap, once the chain is in)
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
// no cable yet: "Install recording device" (VB-Audio's VB-CABLE, named "fwsynth"); once it
// shows up, fwsynth sends to it
$("#cableinstall").addEventListener("click", async () => {
  const b = $("#cableinstall");
  b.disabled = true; b.textContent = "Installing… (allow it in Windows' prompt)";
  const r = await window.fwsynthNative.installCable();
  if (r.ok) {
    LS.set("sendto", null); // send to the new cable
    for (let i = 0; i < 20 && $("#recinfo").hidden; i++) { await listOutputs(); await new Promise((ok) => setTimeout(ok, 500)); }
    hint.textContent = $("#recinfo").hidden ? "Recording device installed: restart Windows to finish." : "Recording device ready: pick “fwsynth” as the input in Audacity, a DAW or OBS.";
  } else hint.textContent = r.error === "cancelled" ? "Install cancelled." : "Couldn't install the recording device: " + r.error;
  b.disabled = false; b.textContent = "Install recording device";
});
sendSel.addEventListener("change", () => { LS.set("sendto", sendSel.value ? sendSel.selectedOptions[0].text : ""); sendOut = null; listOutputs(); });
navigator.mediaDevices?.addEventListener("devicechange", listOutputs);
setInterval(() => { if (sendSel.value && finalOut() !== sendOut) wireSend(); }, 1000);
listOutputs();

const sound = initSound({ LS, hint, frame, onLearn: startPedalLearn });
// the pedals' knobs and footswitches, as targets for the MPK map (and its labels)
function syncPedalTargets() {
  const t = sound.board.targets(), key = JSON.stringify(t);
  if (key === syncPedalTargets.key) return;
  syncPedalTargets.key = key;
  extraTargets.knob = t.knob; extraTargets.pad = t.pad;
  renderMpk(); if (!$("#editor").hidden) renderEditor();
}
setInterval(syncPedalTargets, 300);
syncPedalTargets();
renderKeys();
setMode(mode);
window.fwsynth = { handle, measureVoices, board: () => sound.board, maps: () => maps[mode], fx: () => sound.status(), addFile: (f, k) => sound.addFile(f, k), hear: () => ({ sink: frame.contentWindow?.fwsynthOut?.context.sinkId, picked: hearSel.selectedOptions[0]?.text }), send: () => ({ playing: !sendEl.paused, sink: sendEl.sinkId, tracks: sendEl.srcObject?.getAudioTracks().length || 0 }) };                 // (the smoke test plays through this, as the MPK would)
