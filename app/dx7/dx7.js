// DX7 mode: Matt Montag's dx7-synth-js engine (MIT, vendor/dx7-synth-js) with our own page.
// Plays MIDI the shell posts in; knobs set parameters of the selected operator or the voice; pads
// pick operators, presets and banks. Loads 32-voice .syx banks (file picker or drag and drop).
// Bundled by esbuild: npm run build:dx7 -> app/dx7/bundle.js
const config = require("../../vendor/dx7-synth-js/src/config");
const Synth = require("../../vendor/dx7-synth-js/src/synth");
const FMVoice = require("../../vendor/dx7-synth-js/src/voice-dx7");
const SysexDX7 = require("../../vendor/dx7-synth-js/src/sysex-dx7");
import { DX7_RANGES, scale } from "../mapping.js";

const $ = (s) => document.querySelector(s);
const LS = {
  get(k, d) { try { const v = localStorage.getItem("fwsynth.dx7." + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem("fwsynth.dx7." + k, JSON.stringify(v)); } catch { /* full or private */ } },
};

// ---------------------------------------------------------------- audio
// the audio buffer the app's Latency setting picked (shared with the FM-1 page: "fm1.latency")
const ctx = new AudioContext({ latencyHint: (() => { try { return ["interactive", "balanced", "playback"].find((w) => w === localStorage.getItem("fm1.latency")) || "interactive"; } catch { return "interactive"; } })() });
config.sampleRate = ctx.sampleRate;
const synth = new Synth(FMVoice, 16);
const master = ctx.createGain();
const reverb = ctx.createConvolver();
const reverbGain = ctx.createGain();
const proc = ctx.createScriptProcessor(512, 0, 2);
proc.onaudioprocess = (e) => {
  const L = e.outputBuffer.getChannelData(0), R = e.outputBuffer.getChannelData(1);
  for (let i = 0; i < L.length; i++) {
    const o = synth.render();
    L[i] = o[0];
    R[i] = o[1];
  }
};
proc.connect(master);
proc.connect(reverb);
reverb.connect(reverbGain);
reverbGain.connect(master);
master.connect(ctx.destination);
window.fwsynthOut = master;                  // (the shell taps it: Send to)
fetch("impulse.wav").then((r) => r.arrayBuffer()).then((b) => ctx.decodeAudioData(b)).then((buf) => (reverb.buffer = buf)).catch(() => {});
const resume = () => ctx.state === "suspended" && ctx.resume();
addEventListener("pointerdown", resume);
addEventListener("keydown", resume);

// ---------------------------------------------------------------- banks and the voice
const toStr = (buf) => { const u = new Uint8Array(buf); let s = ""; for (const b of u) s += String.fromCharCode(b); return s; };
const isBank = (s) => s.length >= 4104 && s.charCodeAt(0) === 0xf0 && s.charCodeAt(1) === 0x43 && s.charCodeAt(3) === 0x09;
let banks = [];                                  // { name, data (binary string), presets }
let bank = 0, preset = LS.get("preset", 10), op = 0;
let params = null;
const ui = { reverb: LS.get("reverb", 25), volume: LS.get("volume", 80) };

function addBank(name, data, save) {
  const presets = SysexDX7.loadBank(data);
  banks.push({ name, data, presets });
  if (save) LS.set("banks", banks.slice(1).map((b) => ({ name: b.name, data: b.data })));
  renderBanks();
}
function applyAll() {
  FMVoice.setParams(params);
  for (let i = 0; i < 6; i++) {
    const o = params.operators[i];
    FMVoice.setOutputLevel(i, o.volume);
    FMVoice.updateFrequency(i);
    FMVoice.setPan(i, o.pan);
  }
  FMVoice.setFeedback(params.feedback);
  FMVoice.updateLFO();
}
function choose(b, p) {
  bank = (b + banks.length) % banks.length;
  preset = (p + 32) % 32;
  params = structuredClone(banks[bank].presets[preset]);
  applyAll();
  LS.set("preset", preset);
  LS.set("bank", bank);
  render();
}
// A performance owns the edited voice, not just its position in a factory bank.
function snapshot() {
  return params && structuredClone({ version: 1, bank, preset, bankName: banks[bank].name, params, ui, op });
}
function restore(state) {
  if (!state || !banks.length) return;
  const named = banks.findIndex((b) => b.name === state.bankName);
  choose(named >= 0 ? named : Math.min(Math.max(0, state.bank | 0), banks.length - 1), state.preset | 0);
  if (state.params) {
    params = structuredClone(state.params);
    op = Math.min(5, Math.max(0, state.op | 0));
    for (const key of ["reverb", "volume"]) if (Number.isFinite(state.ui?.[key])) {
      ui[key] = Math.min(100, Math.max(0, state.ui[key])); LS.set(key, ui[key]);
    }
    applyAll(); mix(); render();
  }
}
// the banks and their patches by name, and picking one (for the assistant)
const list = () => banks.map((b, i) => ({ bank: i, name: b.name, presets: b.presets.map((p) => p.name.trim()) }));
const pick = (b, p) => { choose(Math.min(Math.max(0, b | 0), banks.length - 1), p | 0); return snapshot(); };
window.fwsynthDx7 = { snapshot, restore, list, pick };
function setParam(name, v) {
  const o = params.operators[op];
  if (name.startsWith("op.")) {
    const k = name.slice(3);
    const env = /^(rate|level)(\d)$/.exec(k);
    if (env) o[env[1] + "s"][Number(env[2])] = v;
    else o[k] = v;
    if (k === "volume") FMVoice.setOutputLevel(op, v);
    if (k === "freqCoarse" || k === "freqFine" || k === "detune" || k === "oscMode") FMVoice.updateFrequency(op);
    if (k === "pan") FMVoice.setPan(op, v);
  } else if (name === "reverb" || name === "volume") {
    ui[name] = v;
    LS.set(name, v);
    mix();
  } else {
    params[name] = v;
    if (name === "feedback") FMVoice.setFeedback(v);
    if (name.startsWith("lfo")) FMVoice.updateLFO();
  }
  render();
}
function mix() {
  reverbGain.gain.value = (4 * ui.reverb) / 100;
  master.gain.value = (ui.volume / 100) ** 2 * 1.5;
}
function action(name) {
  const [a, n] = name.split(":");
  if (a === "sel") op = Number(n) - 1;
  else if (a === "mute") { const o = params.operators[Number(n) - 1]; o.enabled = !o.enabled; }
  else if (a === "preset") return choose(bank, preset + Number(n));
  else if (a === "bank") return choose(bank + Number(n), preset);
  else if (a === "panic") synth.panic();
  else if (a === "revert") return choose(bank, preset);
  render();
}

// ---------------------------------------------------------------- from the shell
addEventListener("message", (e) => {
  const m = e.data;
  if (e.source !== window.parent || !m || m.source !== "fwsynth") return;
  resume();
  if (m.type === "midi") synth.processMidiEvent({ data: m.bytes });
  else if (m.type === "param" && DX7_RANGES[m.name]) setParam(m.name, scale(m.value, DX7_RANGES[m.name]));
  else if (m.type === "action") action(m.name);
  else if (m.type === "choose") choose(Math.min(Math.max(0, m.bank | 0), banks.length - 1), m.preset | 0); // a performance preset
  else if (m.type === "restore") restore(m.state);
});

// ---------------------------------------------------------------- page
const ratio = (o) => o.oscMode ? `${Math.round(Math.pow(10, o.freqCoarse % 4) * (1 + (o.freqFine / 99) * 8.772))} Hz`
  : `×${((o.freqCoarse || 0.5) * (1 + o.freqFine / 100)).toFixed(2)}`;
function envPath(o) {
  // the four stages as a shape: time from the rate (slow = long), height from the level
  const w = (r) => 4 + (99 - r) * 0.35;
  let x = 0, d = `M0 ${40 - (o.levels[3] / 99) * 36}`;
  for (let i = 0; i < 4; i++) {
    x += w(o.rates[i]) + (i === 2 ? 14 : 0);
    d += ` L${x.toFixed(1)} ${(40 - (o.levels[i] / 99) * 36).toFixed(1)}`;
  }
  return `<svg viewBox="0 0 ${Math.max(x, 60)} 42" preserveAspectRatio="none"><path d="${d}"/></svg>`;
}
const FIELDS = [
  ["volume", "Level", 0, 99], ["freqCoarse", "Coarse", 0, 31], ["freqFine", "Fine", 0, 99], ["detune", "Detune", -7, 7],
  ["rate0", "R1", 0, 99], ["rate1", "R2", 0, 99], ["rate2", "R3", 0, 99], ["rate3", "R4", 0, 99],
  ["level0", "L1", 0, 99], ["level1", "L2", 0, 99], ["level2", "L3", 0, 99], ["level3", "L4", 0, 99],
  ["velocitySens", "Vel", 0, 7], ["pan", "Pan", -50, 50],
];
const get = (o, k) => { const env = /^(rate|level)(\d)$/.exec(k); return env ? o[env[1] + "s"][Number(env[2])] : o[k]; };
function slider(label, value, lo, hi, on) {
  const l = document.createElement("label");
  l.innerHTML = `<span>${label}</span><input type="range" min="${lo}" max="${hi}" value="${value}"><output>${value}</output>`;
  l.querySelector("input").addEventListener("input", (e) => on(Number(e.target.value)));
  l.paint = (v) => { l.querySelector("input").value = v; l.querySelector("output").value = v; };
  return l;
}
function renderBanks() {
  const s = $("#bank");
  s.replaceChildren(...banks.map((b, i) => new Option(b.name, i)));
  s.value = bank;
}
const voiceFields = [
  ["algorithm", "Algorithm", 1, 32], ["feedback", "Feedback", 0, 7],
  ["lfoSpeed", "LFO speed", 0, 99], ["lfoDelay", "LFO delay", 0, 99],
  ["lfoPitchModDepth", "LFO pitch", 0, 99], ["lfoAmpModDepth", "LFO amp", 0, 99],
  ["lfoWaveform", "LFO wave", 0, 5], ["reverb", "Reverb", 0, 100], ["volume", "Volume", 0, 100],
];
const voiceControls = new Map(), operatorCards = [];
function render() {
  if (!params) return;
  $("#bank").value = bank;
  const ps = $("#preset");
  if (ps.dataset.bank !== String(bank)) {
    ps.replaceChildren(...banks[bank].presets.map((p, i) => new Option(`${String(i + 1).padStart(2, "0")} ${p.name.trim()}`, i)));
    ps.dataset.bank = bank;
  }
  ps.value = preset;
  $("#alg").textContent = params.algorithm;
  if (!voiceControls.size) for (const [key, label, lo, hi] of voiceFields) {
    const control = slider(label, 0, lo, hi, (v) => setParam(key, v));
    control.dataset.param = key; voiceControls.set(key, control); $("#voice").append(control);
  }
  for (const [key, control] of voiceControls) control.paint(key === "reverb" || key === "volume" ? ui[key] : params[key]);
  if (!operatorCards.length) params.operators.forEach((o, i) => {
    const card = document.createElement("section");
    card.className = "op"; card.tabIndex = 0; card.setAttribute("aria-label", `Operator ${i + 1}`);
    card.innerHTML = `<header><b>OP${i + 1}</b><span>${ratio(o)}</span><button title="on/off">${o.enabled ? "on" : "off"}</button></header>${envPath(o)}`;
    card.querySelector("button").addEventListener("click", (e) => { e.stopPropagation(); action("mute:" + (i + 1)); });
    card.addEventListener("pointerdown", () => { if (op !== i) { op = i; render(); } });
    card.addEventListener("focusin", () => { if (op !== i) { op = i; render(); } });
    const controls = new Map();
    for (const [k, label, lo, hi] of FIELDS) {
      const control = slider(label, get(o, k), lo, hi, (v) => { op = i; setParam("op." + k, v); });
      control.dataset.param = k; controls.set(k, control); card.append(control);
    }
    operatorCards.push({ card, controls }); $("#ops").append(card);
  });
  operatorCards.forEach(({ card, controls }, i) => {
    const o = params.operators[i];
    card.classList.toggle("sel", i === op); card.classList.toggle("off", !o.enabled);
    card.querySelector("header span").textContent = ratio(o);
    const mute = card.querySelector("button"); mute.textContent = o.enabled ? "on" : "off";
    mute.setAttribute("aria-pressed", String(o.enabled)); mute.setAttribute("aria-label", `Operator ${i + 1} enabled`);
    card.querySelector("svg").outerHTML = envPath(o);
    for (const [key, control] of controls) control.paint(get(o, key));
  });
  window.parent.postMessage({ source: "dx7", type: "status",
    text: `${banks[bank].name} · ${params.name.trim()} · ALG ${params.algorithm} · editing OP${op + 1}`, bank, preset, bankName: banks[bank].name, patch: snapshot() }, location.origin);
}

$("#bank").addEventListener("change", (e) => choose(Number(e.target.value), preset));
$("#preset").addEventListener("change", (e) => choose(bank, Number(e.target.value)));
$("#load").addEventListener("click", () => $("#file").click());
async function loadFiles(files) {
  for (const f of files) {
    const s = toStr(await f.arrayBuffer());
    if (!isBank(s)) { alert(`${f.name} isn't a DX7 32-voice bank (4104-byte .syx)`); continue; }
    addBank(f.name.replace(/\.syx$/i, ""), s, true);
    choose(banks.length - 1, 0);
  }
}
$("#file").addEventListener("change", (e) => loadFiles(e.target.files));
addEventListener("dragover", (e) => e.preventDefault());
addEventListener("drop", (e) => { e.preventDefault(); loadFiles(e.dataTransfer.files); });

// computer keyboard: A W S E D F T G Y H U J K = C4..C5, Z X octave
const KEYS = "awsedftgyhujk";
let octave = 0;
const held = new Map();
addEventListener("keydown", (e) => {
  if (e.repeat || e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
  if (e.key === "z") octave = Math.max(-3, octave - 1);
  if (e.key === "x") octave = Math.min(3, octave + 1);
  const i = KEYS.indexOf(e.key.toLowerCase());
  if (i < 0) return;
  resume();
  const n = 60 + i + 12 * octave;
  held.set(e.code, n);
  synth.processMidiEvent({ data: [0x90, n, 100] });
});
addEventListener("keyup", (e) => {
  const n = held.get(e.code);
  if (n === undefined) return;
  held.delete(e.code);
  synth.processMidiEvent({ data: [0x80, n, 0] });
});

// ---------------------------------------------------------------- start
mix();
fetch("roms/ROM1A.SYX").then((r) => r.arrayBuffer()).then((buf) => {
  addBank("ROM1A", toStr(buf), false);
  for (const b of LS.get("banks", [])) { try { addBank(b.name, b.data, false); } catch { /* bad entry */ } }
  choose(Math.min(LS.get("bank", 0), banks.length - 1), preset);
});
