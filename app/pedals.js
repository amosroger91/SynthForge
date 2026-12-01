// The pedals on the board: Tone.js effects (MIT, https://tonejs.github.io) with the knobs each
// one shows. Shared by the board's UI (sound.js) and the audio side (fx/fx-src.js, in the engine
// page). A knob: [param, label, min, max, default, unit, opts] where param is the Tone.js
// option name, opts.log maps the knob logarithmically and opts.step rounds it.
export const PEDALS = {
  comp:     { name: "Compressor", tone: "Compressor", color: "#3a86ff", knobs: [
    ["threshold", "Thresh", -60, 0, -24, "dB"], ["ratio", "Ratio", 1, 20, 4, ":1"], ["attack", "Attack", 0.001, 0.3, 0.01, "s", { log: true }], ["release", "Release", 0.01, 1, 0.2, "s", { log: true }]] },
  gate:     { name: "Noise Gate", tone: "Gate", color: "#6c757d", knobs: [
    ["threshold", "Thresh", -100, 0, -50, "dB"], ["smoothing", "Smooth", 0, 0.5, 0.1, "s"]] },
  drive:    { name: "Overdrive", tone: "Distortion", color: "#ff9f1c", options: { oversample: "4x" }, knobs: [
    ["distortion", "Drive", 0, 1, 0.4, ""], ["wet", "Mix", 0, 1, 1, ""]] },
  crush:    { name: "Bit Crusher", tone: "BitCrusher", color: "#e63946", knobs: [
    ["bits", "Bits", 1, 16, 6, "", { step: 1 }], ["wet", "Mix", 0, 1, 1, ""]] },
  fuzz:     { name: "Fuzz", tone: "Chebyshev", color: "#c1121f", options: { oversample: "4x" }, knobs: [
    ["order", "Fuzz", 1, 60, 20, "", { step: 1 }], ["wet", "Mix", 0, 1, 0.6, ""]] },
  wah:      { name: "Auto-Wah", tone: "AutoWah", color: "#8338ec", knobs: [
    ["baseFrequency", "Freq", 50, 800, 150, "Hz", { log: true }], ["octaves", "Range", 1, 8, 4, "oct"], ["sensitivity", "Sens", -40, 0, -20, "dB"], ["Q", "Q", 1, 10, 2, ""], ["wet", "Mix", 0, 1, 1, ""]] },
  filter:   { name: "Auto-Filter", tone: "AutoFilter", color: "#06d6a0", start: true, knobs: [
    ["frequency", "Rate", 0.1, 10, 1, "Hz", { log: true }], ["depth", "Depth", 0, 1, 0.8, ""], ["baseFrequency", "Freq", 50, 2000, 200, "Hz", { log: true }], ["octaves", "Range", 0, 8, 3, "oct"], ["wet", "Mix", 0, 1, 1, ""]] },
  chorus:   { name: "Chorus", tone: "Chorus", color: "#4cc9f0", start: true, knobs: [
    ["frequency", "Rate", 0.1, 8, 1.5, "Hz", { log: true }], ["delayTime", "Delay", 2, 20, 3.5, "ms"], ["depth", "Depth", 0, 1, 0.7, ""], ["wet", "Mix", 0, 1, 0.5, ""]] },
  phaser:   { name: "Phaser", tone: "Phaser", color: "#f72585", knobs: [
    ["frequency", "Rate", 0.1, 8, 0.5, "Hz", { log: true }], ["octaves", "Range", 1, 6, 3, "oct"], ["baseFrequency", "Freq", 100, 2000, 350, "Hz", { log: true }], ["wet", "Mix", 0, 1, 0.5, ""]] },
  tremolo:  { name: "Tremolo", tone: "Tremolo", color: "#ffbe0b", start: true, knobs: [
    ["frequency", "Rate", 0.1, 20, 5, "Hz", { log: true }], ["depth", "Depth", 0, 1, 0.6, ""], ["wet", "Mix", 0, 1, 1, ""]] },
  vibrato:  { name: "Vibrato", tone: "Vibrato", color: "#b5179e", knobs: [
    ["frequency", "Rate", 0.1, 20, 5, "Hz", { log: true }], ["depth", "Depth", 0, 1, 0.2, ""], ["wet", "Mix", 0, 1, 1, ""]] },
  delay:    { name: "Delay", tone: "FeedbackDelay", color: "#2ec4b6", options: { maxDelay: 2 }, knobs: [
    ["delayTime", "Time", 0.02, 1.5, 0.3, "s", { log: true }], ["feedback", "Repeats", 0, 0.95, 0.35, ""], ["wet", "Mix", 0, 1, 0.3, ""]] },
  pingpong: { name: "Ping-Pong", tone: "PingPongDelay", color: "#00b4d8", options: { maxDelay: 2 }, knobs: [
    ["delayTime", "Time", 0.02, 1, 0.25, "s", { log: true }], ["feedback", "Repeats", 0, 0.9, 0.3, ""], ["wet", "Mix", 0, 1, 0.3, ""]] },
  room:     { name: "Room Verb", tone: "Freeverb", color: "#90be6d", knobs: [
    ["roomSize", "Size", 0, 0.98, 0.75, ""], ["dampening", "Tone", 500, 10000, 3000, "Hz", { log: true }], ["wet", "Mix", 0, 1, 0.3, ""]] },
  hall:     { name: "Hall Verb", tone: "Reverb", color: "#43aa8b", slow: ["decay", "preDelay"], knobs: [
    ["decay", "Decay", 0.2, 15, 3, "s", { log: true }], ["preDelay", "Pre", 0, 0.2, 0.01, "s"], ["wet", "Mix", 0, 1, 0.35, ""]] },
  eq:       { name: "EQ", tone: "EQ3", color: "#adb5bd", knobs: [
    ["low", "Low", -24, 24, 0, "dB"], ["mid", "Mid", -24, 24, 0, "dB"], ["high", "High", -24, 24, 0, "dB"], ["lowFrequency", "Lo X", 80, 800, 400, "Hz", { log: true }], ["highFrequency", "Hi X", 1500, 8000, 2500, "Hz", { log: true }]] },
  pitch:    { name: "Pitch Shift", tone: "PitchShift", color: "#ef476f", knobs: [
    ["pitch", "Pitch", -12, 12, 12, "st", { step: 1 }], ["wet", "Mix", 0, 1, 0.5, ""]] },
  widener:  { name: "Widener", tone: "StereoWidener", color: "#a2d2ff", knobs: [
    ["width", "Width", 0, 1, 0.7, ""]] },
  limiter:  { name: "Limiter", tone: "Limiter", color: "#495057", knobs: [
    ["threshold", "Ceiling", -24, 0, -3, "dB"]] },
};
// the order of the "add pedal" menu: dynamics, drive, filters, modulation, time, utility
export const PEDAL_ORDER = ["comp", "gate", "drive", "fuzz", "crush", "wah", "filter", "chorus", "phaser", "tremolo", "vibrato",
  "delay", "pingpong", "room", "hall", "eq", "pitch", "widener", "limiter"];

export const defaults = (type) => Object.fromEntries(PEDALS[type].knobs.map(([k, , , , d]) => [k, d]));
// knob position 0..1 <-> value
export function toValue([, , lo, hi, , , o = {}], x) {
  let v = o.log && lo > 0 ? lo * Math.pow(hi / lo, x) : lo + x * (hi - lo);
  if (o.step) v = Math.round(v / o.step) * o.step;
  return Math.min(hi, Math.max(lo, v));
}
export function toPos([, , lo, hi, , , o = {}], v) {
  const x = o.log && lo > 0 ? Math.log(v / lo) / Math.log(hi / lo) : (v - lo) / (hi - lo);
  return Math.min(1, Math.max(0, x));
}
export function format(knob, v) {
  const [, , lo, hi, , unit] = knob;
  if (!unit && lo === 0 && hi === 1) return Math.round(v * 100) + "%";
  if (unit === "Hz" && v >= 1000) return (v / 1000).toFixed(1) + "k";
  if (unit === "s" && v < 1) return Math.round(v * 1000) + "ms";
  const d = Math.abs(v) >= 100 || Number.isInteger(v) ? 0 : Math.abs(v) >= 10 ? 1 : 2;
  return (unit === "st" && v > 0 ? "+" : "") + v.toFixed(d) + (unit && unit !== "st" ? unit === ":1" ? ":1" : " " + unit : unit === "st" ? " st" : "");
}
export const newId = () => "p" + Math.random().toString(36).slice(2, 8);
