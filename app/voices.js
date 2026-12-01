// How many notes a firmware plays at once. A first guess from its catalog description, then the
// truth from its sound: while two or more keys are held, each note's fundamental is looked for in
// the output. Pure (no audio objects), so node's test runner covers it (test/voices.test.mjs).

const WORDS = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, ten: 10, twelve: 12, sixteen: 16 };

// { kind: "mono" | "poly", voices?: n, from: "catalog" } or null when the description says nothing
export function guessFromAbout(about = "") {
  const t = about.toLowerCase();
  if (/\bmono(phonic)?\b|\bmonosynth\b/.test(t) && !/\bpoly/.test(t)) return { kind: "mono", voices: 1, from: "catalog" };
  const n = /\b(\d{1,2}|two|three|four|five|six|seven|eight|ten|twelve|sixteen)[- ]voices?\b/.exec(t);
  if (n && /synth|poly|chord|pad|piano|organ|juno|cs-80/.test(t)) {
    const v = WORDS[n[1]] || Number(n[1]);
    return { kind: v > 1 ? "poly" : "mono", voices: v, from: "catalog" };
  }
  if (/\bpolyphon|\bpoly synth|\bpolysynth/.test(t)) return { kind: "poly", from: "catalog" };
  return null;
}

export const hz = (note) => 440 * Math.pow(2, (note - 69) / 12);

// Intervals where one note's fundamental sits on another's harmonic (octaves, a twelfth, two
// octaves, the 5th and 6th harmonics): a chord holding one of them can't be judged by pitch.
const AMBIGUOUS = new Set([12, 19, 24, 28, 31, 36]);
export const judgeable = (notes) => notes.every((a) => notes.every((b) => a === b || !AMBIGUOUS.has(Math.abs(a - b))));

// levelAt(hz) -> dB of the output there. Returns { held, sounding } or null when it can't tell (no
// note's pitch found at all: drums, noise, or a transposed firmware the octave search missed).
export function countSounding(notes, levelAt, { floor = -85, spread = 25 } = {}) {
  if (notes.length < 2 || !judgeable(notes)) return null;
  // the notes where they were played; only if none is there, the firmware may be transposed by
  // octaves (its OCT buttons). (Not "the loudest shift": an octave up lands on harmonics.)
  let best = null;
  for (const shift of [0, -12, 12, -24, 24]) {
    const levels = notes.map((n) => levelAt(hz(n + shift)));
    const top = Math.max(...levels);
    if (top >= floor) { best = { top, levels }; break; }
  }
  if (!best) return null;
  const sounding = best.levels.filter((l) => l >= floor && l >= best.top - spread).length;
  return { held: notes.length, sounding };
}

// Folds measurements into what's known: the most notes ever heard at once, and whether some held
// note was ever left silent (then that count is the limit).
export function learn(known, m) {
  if (!m) return known;
  const k = known && known.from === "measured" ? { ...known } : { from: "measured", most: 0, limited: false };
  k.most = Math.max(k.most, m.sounding);
  if (m.sounding < m.held) k.limited = true;
  k.kind = k.limited && k.most <= 1 ? "mono" : "poly";
  k.voices = k.limited ? k.most : undefined;
  return k;
}

// The badge: { text, cls, title }
export function badge(known) {
  if (!known) return { text: "VOICES ?", cls: "unknown", title: "Hold two or more keys and SynthForge listens for how many play" };
  const src = known.from === "you" ? "set by you" : known.from === "measured" ? "heard while you played" : "from the firmware's description";
  if (known.kind === "mono") return { text: "MONO", cls: "mono", title: `One note at a time (${src})` };
  if (known.voices) return { text: `POLY · ${known.voices}`, cls: "poly", title: `Up to ${known.voices} notes at once (${src})` };
  const most = known.most ? ` (≥ ${known.most} heard)` : "";
  return { text: "POLY", cls: "poly", title: `Several notes at once${most} (${src})` };
}

// the Mono button: your say beats the description and the listening, until you switch it off
export const markMono = (on) => (on ? { kind: "mono", voices: 1, from: "you" } : { kind: "poly", from: "you" });

// how many held notes are too many
export const limitOf = (known) => (known && known.voices ? known.voices : known && known.kind === "mono" ? 1 : Infinity);
