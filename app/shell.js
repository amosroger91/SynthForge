// The shell: opens the MPK Mini over Web MIDI, turns its controls into the current mode's actions
// (mapping.js) and posts them into the engine iframe (fm1/ the emulator, dx7/ the DX7). Only the
// shell opens the controller: on Windows a MIDI input can be open in one place at a time.
import {
  KNOBS, PADS, CONTROLS, isKnob, defaultProfile, matchControl, bindingFrom, MODES, targetLabel, Relative, fm1KeyId,
} from "./mapping.js";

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
let learning = false, learnCtl = null;
const frame = $("#engine"), status = $("#status");

// ---------------------------------------------------------------- engine iframe
const post = (m) => frame.contentWindow?.postMessage({ source: "fwsynth", ...m }, location.origin);
async function exists(url) { try { return (await fetch(url, { method: "HEAD" })).ok; } catch { return false; } }
async function load() {
  const src = mode === "fm1" ? "fm1/index.html" : "dx7/index.html";
  frame.src = (await exists(src)) ? src : "missing.html?mode=" + mode;
  status.textContent = "";
}
addEventListener("message", (e) => {
  if (e.origin !== location.origin || !e.data) return;
  if (e.data.source === "fm1-bridge" && e.data.type === "ready") status.textContent = "emulator ready — pick a firmware, then Start";
  if (e.data.source === "dx7" && e.data.type === "status") status.textContent = e.data.text;
});

function setMode(m) {
  if (m === mode && frame.src) return;
  mode = m;
  LS.set("mode", m);
  rel = new Relative(rel.step);
  for (const b of document.querySelectorAll("#modes button")) b.classList.toggle("on", b.dataset.mode === m);
  $("#modename").textContent = "→ " + MODES[m].name;
  for (const el of document.querySelectorAll(".fm1only")) el.hidden = m !== "fm1";
  renderMpk();
  load();
}
for (const b of document.querySelectorAll("#modes button")) b.addEventListener("click", () => setMode(b.dataset.mode));

// ---------------------------------------------------------------- header controls
const chSel = $("#midich");
chSel.add(new Option("as sent", 0));
for (let c = 1; c <= 16; c++) chSel.add(new Option(String(c), c));
chSel.value = midiCh;
chSel.addEventListener("change", () => LS.set("midich", (midiCh = Number(chSel.value))));
$("#panelkeys").checked = panelKeys;
$("#panelkeys").addEventListener("change", (e) => LS.set("panelkeys", (panelKeys = e.target.checked)));
$("#panelkeys").parentElement.classList.add("fm1only");
$("#step").parentElement.classList.add("fm1only");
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
  if (!inSel.value) status.textContent = names.length ? "pick your controller" : "no MIDI input found — plug in the MPK";
}
inSel.addEventListener("change", () => { LS.set("input", inSel.value); connect(); });
if (navigator.requestMIDIAccess) {
  navigator.requestMIDIAccess().then((a) => { access = a; a.onstatechange = connect; connect(); },
    () => (status.textContent = "MIDI access was refused"));
} else status.textContent = "no Web MIDI here";

let actOff = 0;
function onMidi(e) {
  const bytes = Array.from(e.data);
  if (!bytes.length || bytes[0] >= 0xf8) return;          // clock, active sensing
  $("#act").classList.add("on");
  clearTimeout(actOff);
  actOff = setTimeout(() => $("#act").classList.remove("on"), 100);

  if (learning && learnCtl) return learn(bytes);
  const m = matchControl(profile, bytes);
  if (m) return control(m);

  const st = bytes[0] & 0xf0;
  if (st === 0xe0) stick(((bytes[2] << 7) | bytes[1]) / 16383 - 0.5, null);
  if (st === 0xb0 && bytes[1] === 1) stick(null, bytes[2] / 127);
  if (mode === "fm1" && panelKeys && (st === 0x90 || st === 0x80)) {
    const id = fm1KeyId(bytes[1]);
    if (id >= 0) post({ type: "key", id, down: st === 0x90 && bytes[2] > 0 });
    return;
  }
  if (midiCh && bytes[0] < 0xf0) bytes[0] = (bytes[0] & 0xf0) | (midiCh - 1);
  post({ type: "midi", bytes });
}

function control({ ctl, value, down, momentary }) {
  show(ctl, value, down);
  const t = maps[mode][ctl];
  if (!t || t === "none") return;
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

// ---------------------------------------------------------------- learning
function learn(bytes) {
  const b = bindingFrom(bytes, learnCtl);
  if (!b) return;
  for (const c of CONTROLS)                     // one MIDI message, one control
    if (c !== learnCtl && profile[c] && profile[c].kind === b.kind && profile[c].ch === b.ch && profile[c].num === b.num) profile[c] = null;
  profile[learnCtl] = b;
  LS.set("profile", profile);
  $("#hint").textContent = `${learnCtl} = ${bindText(b)}. Click another control, or Done.`;
  learnCtl = null;
  renderMpk();
}
$("#learn").addEventListener("click", () => {
  learning = !learning;
  learnCtl = null;
  $("#learn").textContent = learning ? "Done" : "Learn controls";
  $("#learn").classList.toggle("on", learning);
  $("#hint").textContent = learning ? "Click a knob or pad below, then move or hit it on the MPK." : "";
  renderMpk();
});
$("#resetmap").addEventListener("click", () => {
  maps[mode] = { ...MODES[mode].defaults };
  LS.set("map." + mode, {});
  renderMpk();
});
$("#resetprofile").addEventListener("click", () => {
  profile = defaultProfile();
  LS.set("profile", {});
  renderMpk();
});

// ---------------------------------------------------------------- the MPK drawing
const bindText = (b) => (!b ? "unset" : `${b.kind === "cc" ? "CC" : b.kind === "note" ? "note" : "PC"} ${b.num} · ch ${b.ch + 1}`);
function cell(ctl) {
  const el = document.createElement("div");
  el.className = (isKnob(ctl) ? "knob" : "pad") + (learnCtl === ctl ? " learning" : "");
  el.dataset.ctl = ctl;
  const sel = document.createElement("select");
  for (const t of MODES[mode].targets[isKnob(ctl) ? "knob" : "pad"]) sel.add(new Option(t.label, t.id));
  sel.value = maps[mode][ctl] || "none";
  sel.title = `${ctl}: ${targetLabel(mode, ctl, sel.value)}`;
  sel.addEventListener("change", () => {
    maps[mode][ctl] = sel.value;
    const diff = Object.fromEntries(Object.entries(maps[mode]).filter(([k, v]) => MODES[mode].defaults[k] !== v));
    LS.set("map." + mode, diff);
  });
  el.innerHTML = isKnob(ctl) ? `<div class="dial"></div><b>${ctl}</b>` : `<b>${ctl.slice(1)}</b>`;
  el.append(sel);
  const small = document.createElement("small");
  small.textContent = bindText(profile[ctl]);
  el.append(small);
  el.addEventListener("click", (e) => {
    if (!learning || e.target === sel) return;
    learnCtl = ctl;
    $("#hint").textContent = `Move or hit ${ctl} on the MPK…`;
    renderMpk();
  });
  return el;
}
function renderMpk() {
  const kn = $("#knobs");
  kn.replaceChildren(...KNOBS.map(cell));
  // pads as on the device: 5-8 on top, 1-4 below
  for (const bank of ["A", "B"]) {
    const order = [5, 6, 7, 8, 1, 2, 3, 4].map((n) => bank + n);
    $("#bank" + bank).replaceChildren(...order.map(cell));
  }
  document.body.classList.toggle("learning", learning);
}
const knobVal = {};
function show(ctl, value, down) {
  const el = document.querySelector(`[data-ctl="${ctl}"]`);
  if (!el) return;
  if (value !== undefined) {
    knobVal[ctl] = value;
    el.style.setProperty("--v", value / 127);
    el.classList.add("hit");
    clearTimeout(el._t);
    el._t = setTimeout(() => el.classList.remove("hit"), 200);
  } else el.classList.toggle("down", !!down);
}
function stick(x, y) {
  const s = $("#stick");
  if (x !== null) s.style.setProperty("--x", x);
  if (y !== null) s.style.setProperty("--y", y);
}

setMode(mode);
