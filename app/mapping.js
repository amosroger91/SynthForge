// The translation layer, for any MIDI controller: every thing SynthForge can do is a target (an
// FM-1 button, a DX7 parameter, a pedal's knob, the next performance preset...), and each target
// can be bound to one MIDI message: a CC, a note or a program change on a channel. Bindings are
// learned from whatever the controller sends. Pure: no DOM, no Web MIDI, so node's test runner
// covers it (test/mapping.test.mjs).
//
// A target is a knob (takes a CC's 0..127) or a button (pressed and released: a note, a CC that
// goes high and low, or a program change, which presses and lets go).

// ---------------------------------------------------------------- the targets
const FM1_BUTTONS = ["OCT-", "OCT+", "FX", "SCL", "ENV", "LFO", "EDIT", "GLO", "HOME", "SAVE", "ARP", "SEQ", "PLAY", "REC"];
// fm1-emu's panel encoder order (its panel::ENCS): turn(i, clicks) takes these indices
export const FM1_ENCODERS = ["SELECT", "PRESETS", "ALGORITHM", "KNOB1", "KNOB2", "KNOB3", "KNOB4"];
export { FM1_BUTTONS };

const DX7_PARAMS = [
  ["op.volume", "Op level", 0, 99], ["op.freqCoarse", "Op coarse", 0, 31], ["op.freqFine", "Op fine", 0, 99],
  ["op.detune", "Op detune", -7, 7], ["op.rate0", "Op attack", 0, 99], ["op.rate1", "Op decay 1", 0, 99],
  ["op.level2", "Op sustain", 0, 99], ["op.rate3", "Op release", 0, 99], ["op.velocitySens", "Op velocity", 0, 7],
  ["op.pan", "Op pan", -50, 50], ["feedback", "Feedback", 0, 7], ["algorithm", "Algorithm", 1, 32],
  ["lfoSpeed", "LFO speed", 0, 99], ["lfoDelay", "LFO delay", 0, 99], ["lfoPitchModDepth", "LFO pitch", 0, 99],
  ["lfoAmpModDepth", "LFO amp", 0, 99], ["lfoWaveform", "LFO wave", 0, 5], ["reverb", "Reverb", 0, 100],
  ["volume", "Volume", 0, 100],
];
export const DX7_RANGES = Object.fromEntries(DX7_PARAMS.map(([id, , lo, hi]) => [id, [lo, hi]]));

const K = (id, label) => ({ id, label, type: "knob" }), B = (id, label) => ({ id, label, type: "button" });
const MODE_GROUPS = {
  fm1: [
    { name: "Buttons", items: FM1_BUTTONS.map((n, i) => B("btn:" + i, n)) },
    { name: "Encoders", items: [...FM1_ENCODERS.map((n, i) => K("enc:" + i, n)), K("pot", "MASTER")] },
    { name: "Encoder steps", items: FM1_ENCODERS.flatMap((n, i) => [B(`step:${i}:-1`, n + " −"), B(`step:${i}:1`, n + " +")]) },
  ],
  dx7: [
    { name: "Parameters", items: DX7_PARAMS.map(([id, label]) => K("p:" + id, label)) },
    { name: "Operators", items: [1, 2, 3, 4, 5, 6].flatMap((i) => [B("sel:" + i, "Edit OP" + i), B("mute:" + i, "Mute OP" + i)]) },
    { name: "Patches", items: [B("preset:-1", "Preset −"), B("preset:1", "Preset +"), B("bank:-1", "Bank −"), B("bank:1", "Bank +"), B("panic", "Notes off"), B("revert", "Revert")] },
  ],
};
export const MODES = { fm1: { name: "Community" }, dx7: { name: "DX7" } };

// targets that work in every mode ("g:" the app, "pb:" the pedalboard's knobs and footswitches)
export const GLOBAL_GROUP = {
  name: "Performance",
  items: [B("g:perf:-1", "Previous preset"), B("g:perf:1", "Next preset"), B("g:live", "Live mode"),
    K("g:master", "Master volume"), B("g:amp", "Amp on/off"), B("g:cab", "Cab on/off"), K("g:drive", "Amp drive"), K("g:mix", "Cab mix"),
    B("g:aux", "Aux input on/off")],
};

// every group for a mode: its own, the app's, and the pedals (pedals = { knob: [...], pad: [...] })
export function targetGroups(mode, pedals = { knob: [], pad: [] }) {
  const g = [...MODE_GROUPS[mode], GLOBAL_GROUP];
  const items = [...pedals.pad.map((t) => B(t.id, t.label)), ...pedals.knob.map((t) => K(t.id, t.label))];
  if (items.length) g.push({ name: "Pedals", items });
  return g;
}
export const typeOf = (id) => (/^(enc:|pot$|p:|g:(master|drive|mix)$)/.test(id) || (id.startsWith("pb:") && !id.endsWith(":on")) ? "knob" : "button");
// where a target's binding is kept: the mode's own targets per mode, the rest for every mode
export const scopeOf = (id, mode) => (id.startsWith("g:") || id.startsWith("pb:") ? "all" : mode);

// ---------------------------------------------------------------- bindings
export const keyOf = (b) => (b ? `${b.kind}:${b.ch}:${b.num}` : "");
export function bindText(b) {
  if (!b) return "unassigned";
  const what = b.kind === "cc" ? `CC ${b.num}` : b.kind === "note" ? `note ${noteLabel(b.num)}` : `PC ${b.num + 1}`;
  return `${what} · ch ${b.ch + 1}`;
}
const NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
export const noteLabel = (n) => `${NAMES[n % 12]}${Math.floor(n / 12) - 1} (${n})`;

// what a raw message is, for the "last input" readout
export function describe(bytes) {
  const [st, d1 = 0, d2 = 0] = bytes, type = st & 0xf0, ch = (st & 15) + 1;
  if (type === 0x90 && d2 > 0) return `note ${noteLabel(d1)} on · ch ${ch}`;
  if (type === 0x80 || type === 0x90) return `note ${noteLabel(d1)} off · ch ${ch}`;
  if (type === 0xb0) return `CC ${d1} = ${d2} · ch ${ch}`;
  if (type === 0xc0) return `program ${d1 + 1} · ch ${ch}`;
  if (type === 0xe0) return `pitch bend · ch ${ch}`;
  if (type === 0xd0 || type === 0xa0) return `pressure · ch ${ch}`;
  return "";
}

// The binding a message gives a target while learning, or null if it can't be one: a knob takes
// a CC; a button a CC, a note-on or a program change.
export function bindingFrom(bytes, type) {
  const [st, d1, d2 = 0] = bytes;
  const t = st & 0xf0, ch = st & 0x0f;
  if (st < 0x80 || st >= 0xf0) return null;
  if (t === 0xb0) return { kind: "cc", ch, num: d1 };
  if (type === "knob") return null;
  if (t === 0x90 && d2 > 0) return { kind: "note", ch, num: d1 };
  if (t === 0xc0) return { kind: "pc", ch, num: d1 };
  return null;
}

// A message from controller `dev` -> { target, value } for a knob, { target, down, momentary } for
// a button, or null. `lists` are binding tables ({ target: binding }) in priority order; a binding
// learned from one controller (b.dev) answers only that controller.
export function match(lists, bytes, dev) {
  const [st, d1 = 0, d2 = 0] = bytes;
  if (st < 0x80 || st >= 0xf0) return null;
  const t = st & 0xf0, ch = st & 0x0f;
  const kind = t === 0xb0 ? "cc" : t === 0x90 || t === 0x80 ? "note" : t === 0xc0 ? "pc" : null;
  if (!kind) return null;
  const key = `${kind}:${ch}:${d1}`;
  for (const list of lists)
    for (const [target, b] of Object.entries(list)) {
      if (keyOf(b) !== key || (b.dev && dev && b.dev !== dev)) continue; // (learned on one controller: only that one)
      if (typeOf(target) === "knob") return kind === "cc" ? { target, value: d2 } : null;
      if (kind === "cc") return { target, down: d2 >= 64 };
      if (kind === "pc") return { target, down: true, momentary: true };
      return { target, down: t === 0x90 && d2 > 0 };
    }
  return null;
}

// Bind `target` to `b` in `tables` (every scope's table): one message, one target.
export function assign(tables, target, scope, b) {
  const k = keyOf(b);
  for (const tbl of Object.values(tables)) for (const [t, x] of Object.entries(tbl)) if (k && keyOf(x) === k && (!x.dev || !b.dev || x.dev === b.dev)) delete tbl[t];
  if (b) tables[scope][target] = b; else delete tables[scope][target];
}

// ---------------------------------------------------------------- the starting bindings
// Out of the box: an Akai MPK Mini's factory program (knobs CC 1-8 on ch 1, pads notes 36-51 on
// ch 10, bank A then B), since that's a common little controller. Every other controller learns.
const MPK_KNOBS = (n) => ({ kind: "cc", ch: 0, num: n });
const MPK_PAD = (i) => ({ kind: "note", ch: 9, num: 36 + i });
const STARTING = {
  fm1: ["enc:3", "enc:4", "enc:5", "enc:6", "enc:0", "enc:2", "enc:1", "pot",
    "btn:4", "btn:5", "btn:2", "btn:3", "btn:6", "btn:7", "btn:10", "btn:11",
    "btn:0", "btn:1", "btn:8", "btn:9", "btn:12", "btn:13", "step:0:-1", "step:0:1"],
  dx7: ["p:op.volume", "p:op.freqCoarse", "p:op.freqFine", "p:op.detune", "p:op.rate0", "p:op.rate3", "p:feedback", "p:algorithm",
    "sel:1", "sel:2", "sel:3", "sel:4", "sel:5", "sel:6", "preset:-1", "preset:1",
    "mute:1", "mute:2", "mute:3", "mute:4", "mute:5", "mute:6", "panic", "revert"],
};
export function startingBinds(mode) {
  const out = {};
  STARTING[mode].forEach((t, i) => (out[t] = i < 8 ? MPK_KNOBS(1 + i) : MPK_PAD(i - 8)));
  return out;
}
// settings from before (an MPK "profile" of K1..K8/A1..B8 and a per-mode map onto targets)
export function migrate(mode, profile, map) {
  const out = startingBinds(mode);
  if (!profile && !map) return out;
  const ctls = [...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => "K" + n), ..."AB".split("").flatMap((b) => [1, 2, 3, 4, 5, 6, 7, 8].map((n) => b + n))];
  const res = {};
  // what was changed first, so a target the defaults also used keeps the changed control
  const order = ctls.map((c, i) => [c, i]).sort(([a], [b]) => (map?.[b] || profile?.[b] ? 1 : 0) - (map?.[a] || profile?.[a] ? 1 : 0));
  for (const [c, i] of order) {
    const target = map?.[c] ?? STARTING[mode][i];
    const b = profile?.[c] ?? (i < 8 ? MPK_KNOBS(1 + i) : MPK_PAD(i - 8));
    if (target && target !== "none" && b && !res[target]) res[target] = b;
  }
  return res;
}

// ---------------------------------------------------------------- knob -> encoder clicks
// A knob is absolute (0..127, end stops); an FM-1 encoder is endless. The knob's movement becomes
// clicks: `step` CC values per click. The first value after start (or after another knob took
// over) only sets the reference.
export class Relative {
  constructor(step = 2) { this.step = step; this.last = new Map(); this.acc = new Map(); }
  clicks(ctl, value) {
    if (!this.last.has(ctl)) { this.last.set(ctl, value); this.acc.set(ctl, 0); return 0; }
    let a = this.acc.get(ctl) + value - this.last.get(ctl);
    this.last.set(ctl, value);
    const n = Math.trunc(a / this.step);
    this.acc.set(ctl, a - n * this.step);
    return n;
  }
}

// FM-1 key ids: 14..40 are F3..G5, id 21 = C4 (MIDI 60)
export const fm1KeyId = (note) => (note - 39 >= 14 && note - 39 <= 40 ? note - 39 : -1);
export const scale = (v127, [lo, hi]) => Math.round(lo + (v127 / 127) * (hi - lo));
