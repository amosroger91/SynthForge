// The translation layer: an Akai MPK Mini's MIDI -> its physical controls (the "profile") ->
// what each control does in the current mode (the "mode map"). Pure: no DOM, no Web MIDI, so
// node's test runner covers it (test/mapping.test.mjs).

// ---------------------------------------------------------------- the MPK Mini's controls
// Pads are numbered as printed: 1-4 the bottom row, 5-8 the top. Bank A and B are the same pads
// with the PAD BANK button.
export const KNOBS = ["K1", "K2", "K3", "K4", "K5", "K6", "K7", "K8"];
export const PADS = [..."12345678"].map((n) => "A" + n).concat([..."12345678"].map((n) => "B" + n));
export const CONTROLS = [...KNOBS, ...PADS];
export const isKnob = (c) => c[0] === "K";

// The MPK Mini mk II's factory program 1: knobs CC 1-8 on channel 1, pads notes 36-43 (bank A)
// and 44-51 (bank B) on channel 10, keys on channel 1, joystick X = pitch bend, Y = CC 1,
// SUSTAIN = CC 64. (Knob 1 and the joystick's Y share CC 1 in that program: re-learn knob 1
// after giving it another CC in Akai's editor.) Any control can be re-learned in the app.
export function defaultProfile() {
  const p = {};
  KNOBS.forEach((k, i) => (p[k] = { kind: "cc", ch: 0, num: 1 + i }));
  PADS.forEach((k, i) => (p[k] = { kind: "note", ch: 9, num: 36 + i }));
  return p;
}

// What a MIDI message is on the controller: { ctl, value } for a profiled knob (value 0..127),
// { ctl, down } for a profiled pad, or null (keys, bend, sustain... go through as MIDI).
export function matchControl(profile, bytes) {
  const [st, d1 = 0, d2 = 0] = bytes;
  if (st < 0x80 || st >= 0xf0) return null;
  const type = st & 0xf0, ch = st & 0x0f;
  for (const ctl of CONTROLS) {
    const b = profile[ctl];
    if (!b || b.ch !== ch) continue;
    if (b.kind === "cc" && type === 0xb0 && b.num === d1)
      return isKnob(ctl) ? { ctl, value: d2 } : { ctl, down: d2 > 0 };
    if (b.kind === "note" && (type === 0x90 || type === 0x80) && b.num === d1)
      return isKnob(ctl) ? null : { ctl, down: type === 0x90 && d2 > 0 };
    if (b.kind === "pc" && type === 0xc0 && b.num === d1) return isKnob(ctl) ? null : { ctl, down: true, momentary: true };
  }
  return null;
}

// Learning: the binding a message would give a control, or null if it can't be one.
export function bindingFrom(bytes, ctl) {
  const [st, d1] = bytes;
  const type = st & 0xf0, ch = st & 0x0f;
  if (type === 0xb0) return { kind: "cc", ch, num: d1 };
  if (isKnob(ctl)) return null;
  if (type === 0x90 && bytes[2] > 0) return { kind: "note", ch, num: d1 };
  if (type === 0xc0) return { kind: "pc", ch, num: d1 };
  return null;
}

// ---------------------------------------------------------------- modes and their targets
// A knob target is absolute (0..127 -> the whole range) or relative (an encoder: the knob's
// movement becomes clicks). A pad target is held (down/up) or a one-shot on press.
const FM1_BUTTONS = ["OCT-", "OCT+", "FX", "SCL", "ENV", "LFO", "EDIT", "GLO", "HOME", "SAVE", "ARP", "SEQ", "PLAY", "REC"];
// fm1-emu's panel encoder order (its panel::ENCS): turn(i, clicks) takes these indices
export const FM1_ENCODERS = ["SELECT", "PRESETS", "ALGORITHM", "KNOB1", "KNOB2", "KNOB3", "KNOB4"];

const fm1Targets = { knob: [{ id: "none", label: "—" }], pad: [{ id: "none", label: "—" }] };
FM1_ENCODERS.forEach((n, i) => fm1Targets.knob.push({ id: "enc:" + i, label: n }));
fm1Targets.knob.push({ id: "pot", label: "MASTER" });
FM1_BUTTONS.forEach((n, i) => fm1Targets.pad.push({ id: "btn:" + i, label: n }));
FM1_ENCODERS.forEach((n, i) => {
  fm1Targets.pad.push({ id: `step:${i}:-1`, label: n + " −" });
  fm1Targets.pad.push({ id: `step:${i}:1`, label: n + " +" });
});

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
const dx7Targets = { knob: [{ id: "none", label: "—" }], pad: [{ id: "none", label: "—" }] };
DX7_PARAMS.forEach(([id, label]) => dx7Targets.knob.push({ id: "p:" + id, label }));
for (let i = 1; i <= 6; i++) dx7Targets.pad.push({ id: "sel:" + i, label: "Edit OP" + i });
for (let i = 1; i <= 6; i++) dx7Targets.pad.push({ id: "mute:" + i, label: "Mute OP" + i });
dx7Targets.pad.push({ id: "preset:-1", label: "Preset −" }, { id: "preset:1", label: "Preset +" },
  { id: "bank:-1", label: "Bank −" }, { id: "bank:1", label: "Bank +" },
  { id: "panic", label: "Notes off" }, { id: "revert", label: "Revert" });

export const MODES = {
  fm1: {
    name: "Community",
    targets: fm1Targets,
    defaults: {
      K1: "enc:3", K2: "enc:4", K3: "enc:5", K4: "enc:6", K5: "enc:0", K6: "enc:2", K7: "enc:1", K8: "pot",
      A1: "btn:4", A2: "btn:5", A3: "btn:2", A4: "btn:3", A5: "btn:6", A6: "btn:7", A7: "btn:10", A8: "btn:11",
      B1: "btn:0", B2: "btn:1", B3: "btn:8", B4: "btn:9", B5: "btn:12", B6: "btn:13", B7: "step:0:-1", B8: "step:0:1",
    },
  },
  dx7: {
    name: "DX7",
    targets: dx7Targets,
    defaults: {
      K1: "p:op.volume", K2: "p:op.freqCoarse", K3: "p:op.freqFine", K4: "p:op.detune",
      K5: "p:op.rate0", K6: "p:op.rate3", K7: "p:feedback", K8: "p:algorithm",
      A1: "sel:1", A2: "sel:2", A3: "sel:3", A4: "sel:4", A5: "sel:5", A6: "sel:6", A7: "preset:-1", A8: "preset:1",
      B1: "mute:1", B2: "mute:2", B3: "mute:3", B4: "mute:4", B5: "mute:5", B6: "mute:6", B7: "panic", B8: "revert",
    },
  },
};
// targets that live outside a mode (the pedalboard's knobs and footswitches): the shell keeps
// this list current; the MPK map can point any knob or pad at them in either mode
export const extraTargets = { knob: [], pad: [] };
export const targetsFor = (mode, ctl) => [...MODES[mode].targets[isKnob(ctl) ? "knob" : "pad"], ...extraTargets[isKnob(ctl) ? "knob" : "pad"]];
export const targetLabel = (mode, ctl, id) => (targetsFor(mode, ctl).find((t) => t.id === id) || { label: "—" }).label;

// ---------------------------------------------------------------- knob -> encoder clicks
// An MPK knob is absolute (0..127, end stops); an FM-1 encoder is endless. The knob's movement
// becomes clicks: `step` CC values per click. The first value after start (or after another
// knob took over) only sets the reference.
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
