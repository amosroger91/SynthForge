// Music theory for the assistant: exact answers (chord notes, scales, the chords of a key, roman
// numeral progressions, intervals, naming held notes), so a small model never has to count
// semitones itself. Pure, no DOM.
import { identify } from "../chords.js";

const SHARP = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const FLAT = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"];
const LETTER = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const mod = (n, m = 12) => ((n % m) + m) % m;

// "C", "c#", "Bb", "Ebb", "F#3", "Bb-1" -> { pc, octave|null, name }
export function parseNote(s) {
  const m = /^\s*([A-Ga-g])(#{1,2}|b{1,2}|♯|♭)?(-?\d)?\s*$/.exec(String(s));
  if (!m) return null;
  const acc = (m[2] || "").replace("♯", "#").replace("♭", "b");
  const pc = mod(LETTER[m[1].toUpperCase()] + (acc.startsWith("#") ? acc.length : -acc.length));
  return { pc, octave: m[3] != null ? +m[3] : null, name: m[1].toUpperCase() + acc };
}
// which accidentals a key is written with
const flatKey = (tonic, minorish) => {
  const t = parseNote(tonic); if (!t) return false;
  if (/b/.test(t.name.slice(1))) return true;
  const rel = minorish ? mod(t.pc + 3) : t.pc;                      // a minor key: its relative major
  return [5, 10, 3, 8, 1, 6].includes(rel) && !/#/.test(t.name);  // F Bb Eb Ab Db Gb
};
const spell = (pc, flats) => (flats ? FLAT : SHARP)[mod(pc)];
const midiName = (n, flats) => spell(n, flats) + (Math.floor(n / 12) - 1);

// ---------------------------------------------------------------- chords
const CHORDS = [
  // [suffixes (first = how it's written), intervals, what it is]
  [["", "maj", "M", "major"], [0, 4, 7], "major triad: bright, stable"],
  [["m", "min", "-", "minor"], [0, 3, 7], "minor triad: darker, sad"],
  [["5", "power"], [0, 7], "power chord (root + fifth): neither major nor minor, the rock staple"],
  [["dim", "°", "o"], [0, 3, 6], "diminished triad: tense, unstable"],
  [["aug", "+"], [0, 4, 8], "augmented triad: dreamy, unresolved"],
  [["sus2"], [0, 2, 7], "suspended 2nd: open, ambiguous"],
  [["sus4", "sus"], [0, 5, 7], "suspended 4th: wants to resolve to the major"],
  [["6", "maj6"], [0, 4, 7, 9], "major sixth: sweet, vintage"],
  [["m6", "min6"], [0, 3, 7, 9], "minor sixth: noir, bittersweet"],
  [["7", "dom7"], [0, 4, 7, 10], "dominant seventh: bluesy, pulls to the chord a fifth below"],
  [["maj7", "M7", "Δ7", "Δ", "ma7"], [0, 4, 7, 11], "major seventh: lush, soft"],
  [["m7", "min7", "-7"], [0, 3, 7, 10], "minor seventh: smooth, soulful"],
  [["mMaj7", "m(maj7)", "minmaj7"], [0, 3, 7, 11], "minor-major seventh: spy-movie tension"],
  [["m7b5", "ø", "ø7", "half-dim"], [0, 3, 6, 10], "half-diminished: the ii of a minor key"],
  [["dim7", "°7", "o7"], [0, 3, 6, 9], "diminished seventh: maximum tension, symmetrical"],
  [["7sus4", "7sus"], [0, 5, 7, 10], "dominant seventh suspended"],
  [["add9", "add2"], [0, 4, 7, 14], "major with an added ninth: shimmering"],
  [["madd9", "m(add9)"], [0, 3, 7, 14], "minor with an added ninth: wistful"],
  [["6/9", "69"], [0, 4, 7, 9, 14], "six-nine: jazzy, open"],
  [["9", "dom9"], [0, 4, 7, 10, 14], "dominant ninth: funky"],
  [["maj9", "M9"], [0, 4, 7, 11, 14], "major ninth: neo-soul"],
  [["m9", "min9"], [0, 3, 7, 10, 14], "minor ninth: warm, jazzy"],
  [["7b9"], [0, 4, 7, 10, 13], "dominant flat-nine: dark jazz tension"],
  [["7#9"], [0, 4, 7, 10, 15], "\"Hendrix chord\": gritty major/minor clash"],
  [["11"], [0, 4, 7, 10, 14, 17], "dominant eleventh"],
  [["m11", "min11"], [0, 3, 7, 10, 14, 17], "minor eleventh: modal, open"],
  [["13"], [0, 4, 7, 10, 14, 21], "dominant thirteenth"],
];
const SDEG = ["1", "b2", "2", "b3", "3", "4", "#4", "5", "b6", "6", "b7", "7"]; // scale degrees
const DEGREE = { 0: "1", 1: "b9", 2: "9", 3: "b3", 4: "3", 5: "4", 6: "b5", 7: "5", 8: "#5", 9: "6", 10: "b7", 11: "7", 13: "b9", 14: "9", 15: "#9", 17: "11", 21: "13" };

// "Am7", "F#m7b5", "Bbmaj7/D", "Csus4" -> notes from a root octave
export function chord(symbol, octave = 4) {
  const m = /^\s*([A-Ga-g](?:#|b|♯|♭)?)(.*?)(?:\/([A-Ga-g](?:#|b|♯|♭)?))?\s*$/.exec(String(symbol));
  if (!m) throw new Error(`"${symbol}" isn't a chord symbol (e.g. C, Am7, F#m7b5, Bbmaj7/D)`);
  const root = parseNote(m[1]), suf = m[2].trim();
  const def = CHORDS.find(([names]) => names.includes(suf)) || CHORDS.find(([names]) => names.some((n) => n.toLowerCase() === suf.toLowerCase() && n.length > 1));
  if (!def) throw new Error(`Unknown chord type "${suf}" in ${symbol}. Known: ${CHORDS.map(([n]) => n[0] || "(major)").join(", ")}`);
  const flats = /b/.test(root.name.slice(1)) || (!/#/.test(root.name) && flatKey(root.name, /^m(?!aj)/.test(suf)));
  const base = (octave + 1) * 12 + root.pc;
  let midi = def[1].map((i) => base + i);
  if (m[3]) { const b = parseNote(m[3]); let bn = (octave + 1) * 12 + b.pc; while (bn >= midi[0]) bn -= 12; midi = [bn, ...midi.filter((n) => mod(n) !== b.pc)]; }
  const name = root.name + def[0][0] + (m[3] ? "/" + parseNote(m[3]).name : "");
  return { name, notes: midi.map((n) => midiName(n, flats)), midi, formula: def[1].map((i) => DEGREE[i]).join(" "), quality: def[2] };
}

// ---------------------------------------------------------------- scales and keys
const SCALES = {
  major: [0, 2, 4, 5, 7, 9, 11], ionian: [0, 2, 4, 5, 7, 9, 11], dorian: [0, 2, 3, 5, 7, 9, 10], phrygian: [0, 1, 3, 5, 7, 8, 10],
  lydian: [0, 2, 4, 6, 7, 9, 11], mixolydian: [0, 2, 4, 5, 7, 9, 10], minor: [0, 2, 3, 5, 7, 8, 10], aeolian: [0, 2, 3, 5, 7, 8, 10],
  locrian: [0, 1, 3, 5, 6, 8, 10], "harmonic minor": [0, 2, 3, 5, 7, 8, 11], "melodic minor": [0, 2, 3, 5, 7, 9, 11],
  "major pentatonic": [0, 2, 4, 7, 9], "minor pentatonic": [0, 3, 5, 7, 10], blues: [0, 3, 5, 6, 7, 10], "major blues": [0, 2, 3, 4, 7, 9],
  "whole tone": [0, 2, 4, 6, 8, 10], "diminished half-whole": [0, 1, 3, 4, 6, 7, 9, 10], "diminished whole-half": [0, 2, 3, 5, 6, 8, 9, 11],
  "phrygian dominant": [0, 1, 4, 5, 7, 8, 10], "hungarian minor": [0, 2, 3, 6, 7, 8, 11], chromatic: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
};
const MOOD = { major: "happy, bright", dorian: "minor but hopeful (jazz, funk, Santana)", phrygian: "dark, Spanish/metal", lydian: "dreamy, floating (film scores)",
  mixolydian: "major but bluesy (rock, funk)", minor: "sad, serious", locrian: "unstable, rare", "harmonic minor": "exotic, classical, neoclassical metal",
  "melodic minor": "jazz minor, smooth", "major pentatonic": "country, pop, never clashes", "minor pentatonic": "rock and blues solos", blues: "minor pentatonic + the blue note",
  "whole tone": "dreamlike, no tonal centre", "phrygian dominant": "Middle-Eastern, flamenco" };
const scaleName = (m) => { const k = String(m || "major").toLowerCase().replace(/\s+scale$/, "").replace(/natural minor/, "minor").trim(); if (!SCALES[k]) throw new Error(`Unknown scale "${m}". Known: ${Object.keys(SCALES).join(", ")}`); return k; };
const minorish = (k) => SCALES[k].includes(3) && !SCALES[k].includes(4);

// spells a 7-note scale with one letter per degree (so F major has Bb, not A#)
function spellScale(tonic, steps) {
  const t = parseNote(tonic);
  if (steps.length !== 7) return steps.map((s) => spell(t.pc + s, flatKey(t.name, steps.includes(3) && !steps.includes(4))));
  const letters = "CDEFGAB", start = letters.indexOf(t.name[0]);
  return steps.map((s, i) => {
    const L = letters[(start + i) % 7], diff = mod(t.pc + s - LETTER[L] + 6) - 6;
    return Math.abs(diff) > 2 ? spell(t.pc + s, flatKey(t.name, true)) : L + (diff > 0 ? "#".repeat(diff) : "b".repeat(-diff));
  });
}
export function scale(tonic, mode = "major") {
  const k = scaleName(mode), t = parseNote(tonic);
  if (!t) throw new Error(`"${tonic}" isn't a note`);
  return { name: `${t.name} ${k}`, notes: spellScale(t.name, SCALES[k]), formula: SCALES[k].map((s) => SDEG[s]).join(" "), mood: MOOD[k] || undefined };
}
// a key as people write it: "E minor", "Em", "Emin", "F# dorian", "Bb" (+ an explicit mode wins)
export function parseKey(key, mode) {
  const m = /^\s*([A-Ga-g](?:#|b|♯|♭)?)\s*(.*)$/.exec(String(key || "C"));
  if (!m || !parseNote(m[1])) throw new Error(`"${key}" isn't a key (e.g. C, F#, Bb minor, D dorian)`);
  let rest = m[2].trim().toLowerCase().replace(/^(major|maj)$/, "major").replace(/^(m|min|minor|-)$/, "minor");
  if (rest && !SCALES[rest.replace(/natural minor/, "minor")]) rest = "";
  return { tonic: m[1][0].toUpperCase() + m[1].slice(1), mode: mode || rest || "major" };
}
const ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII"];
// the chords of a key: triads and sevenths on each degree, with their roman numerals
export function keyChords(tonic, mode = "major") {
  const k = scaleName(mode); if (SCALES[k].length !== 7) throw new Error("The chords of a key need a 7-note scale (major, minor, a mode, harmonic or melodic minor).");
  const names = spellScale(tonic, SCALES[k]), st = SCALES[k];
  return names.map((n, i) => {
    const iv = (j) => mod(st[(i + j) % 7] - st[i]);
    const tri = [iv(2), iv(4)].join(), sev = iv(6);
    const q = tri === "4,7" ? (sev === 11 ? ["", "maj7"] : ["", "7"]) : tri === "3,7" ? (sev === 10 ? ["m", "m7"] : ["m", "mMaj7"]) : tri === "3,6" ? (sev === 10 ? ["dim", "m7b5"] : ["dim", "dim7"]) : ["aug", "maj7#5"];
    const rn = q[0] === "" || q[0] === "aug" ? ROMAN[i] : ROMAN[i].toLowerCase();
    return { degree: i + 1, roman: rn + (q[0] === "dim" ? "°" : q[0] === "aug" ? "+" : ""), triad: n + q[0], seventh: n + q[1] };
  });
}
// "I-V-vi-IV", "ii V I", "i bVII bVI V", "I IV7 V7" in a key -> chord names (and notes)
export function progression(spec, tonic, octave = 3) {
  const t = parseNote(tonic); if (!t) throw new Error(`"${tonic}" isn't a key`);
  const major = SCALES.major, flats = flatKey(t.name, false) || /b/.test(String(spec));
  return String(spec).split(/[\s,|–—-]+/).filter(Boolean).map((tok) => {
    const m = /^(b|#|♭|♯)?(VII|VI|IV|V|III|II|I|vii|vi|iv|v|iii|ii|i)(°|o|ø|\+)?(.*)$/.exec(tok);
    if (!m) throw new Error(`"${tok}" isn't a roman numeral (I, ii, bVII, V7, viiø7...)`);
    const deg = ROMAN.indexOf(m[2].toUpperCase()), lower = m[2] === m[2].toLowerCase();
    const pc = t.pc + major[deg] + (m[1] === "b" || m[1] === "♭" ? -1 : m[1] ? 1 : 0);
    let suf = m[3] === "°" || m[3] === "o" ? (m[4] === "7" ? "dim7" : "dim") : m[3] === "ø" ? "m7b5" : m[3] === "+" ? "aug" : lower ? "m" + m[4] : m[4];
    if (suf === "mmaj7") suf = "mMaj7";
    const c = chord(spell(pc, flats) + suf, octave);
    return { roman: tok, chord: c.name, notes: c.notes };
  });
}
export const PROGRESSIONS = [
  ["pop / axis", "I-V-vi-IV"], ["50s doo-wop", "I-vi-IV-V"], ["jazz ii-V-I", "ii7-V7-Imaj7"], ["sad pop / emo", "vi-IV-I-V"],
  ["12-bar blues", "I7-I7-I7-I7-IV7-IV7-I7-I7-V7-IV7-I7-V7"], ["Andalusian cadence (flamenco)", "i-bVII-bVI-V"], ["epic minor (film, metal)", "i-bVI-bIII-bVII"],
  ["Pachelbel canon", "I-V-vi-iii-IV-I-IV-V"], ["royal road (J-pop)", "IVmaj7-V7-iii7-vi"], ["neo-soul", "Imaj7-iii7-vi7-ii7"], ["dorian vamp (funk)", "i7-IV7"],
  ["mixolydian rock", "I-bVII-IV-I"], ["synthwave", "vi-IV-I-V"], ["house / deep house", "ii7-iii7-vi7"], ["trap / dark minor", "i-bVI-bVII-i"],
];

const IV = ["unison", "minor second", "major second", "minor third", "major third", "perfect fourth", "tritone", "perfect fifth", "minor sixth", "major sixth", "minor seventh", "major seventh", "octave"];
export function interval(a, b) {
  const x = parseNote(a), y = parseNote(b); if (!x || !y) throw new Error("interval needs two notes, e.g. C4 and G4");
  const d = (y.octave ?? 4) * 12 + y.pc - ((x.octave ?? 4) * 12 + x.pc), s = Math.abs(d);
  return { from: x.name, to: y.name, semitones: d, name: (s > 12 ? `${IV[s % 12] || "octave"} + ${Math.floor(s / 12)} octave${s >= 24 ? "s" : ""}` : IV[s]) + (d < 0 ? " down" : d > 0 ? " up" : "") };
}
export function name(notes) {
  const midi = notes.map((n) => { const p = parseNote(n); if (!p) throw new Error(`"${n}" isn't a note`); return (p.octave ?? 4) * 12 + 12 + p.pc; });
  const c = identify(midi);
  return { notes, chord: c?.name || null, note: c ? undefined : "no standard chord: maybe a cluster, a single note or an incomplete chord" };
}
export function transpose(notes, semitones) {
  return notes.map((n) => { const p = parseNote(n); if (!p) throw new Error(`"${n}" isn't a note`); const m = (p.octave ?? 4) * 12 + 12 + p.pc + (semitones | 0); return p.octave == null ? spell(m, /b/.test(p.name)) : midiName(m, /b/.test(p.name)); });
}

export const PRIMER = `Music theory, the short version.
Notes: 12 semitones per octave: C C#/Db D D#/Eb E F F#/Gb G G#/Ab A A#/Bb B. Middle C = C4 = MIDI 60; A4 = 440 Hz.
Intervals (semitones): m2 1, M2 2, m3 3, M3 4, P4 5, tritone 6, P5 7, m6 8, M6 9, m7 10, M7 11, octave 12.
Major scale: W W H W W W H (1 2 3 4 5 6 7). Natural minor: 1 2 b3 4 5 b6 b7. Relative minor = the 6th degree of the major (C major / A minor share notes).
Modes of major (brightest to darkest): lydian (#4), ionian/major, mixolydian (b7), dorian (b3 b7), aeolian/minor, phrygian (b2), locrian (b2 b5).
Triads: major 1 3 5, minor 1 b3 5, dim 1 b3 b5, aug 1 3 #5, sus2 1 2 5, sus4 1 4 5. Sevenths: maj7 adds 7, dominant 7 adds b7, m7 = minor + b7, m7b5 = dim + b7.
Chords of a major key: I ii iii IV V vi vii°. Minor key: i ii° bIII iv v bVI bVII (V often made major for a stronger pull home).
Function: tonic (I, vi: home), subdominant (IV, ii: away), dominant (V, vii°: tension that resolves to I). A cadence V-I is the strongest ending.
Common progressions: I-V-vi-IV (pop), ii-V-I (jazz), 12-bar blues, i-bVII-bVI-V (Andalusian), i-bVI-bIII-bVII (epic minor).
Voice leading: move each chord tone to the nearest note of the next chord; keep common tones; inversions (C/E) smooth the bass.
Circle of fifths: C G D A E B F#/Gb Db Ab Eb Bb F: neighbours share all but one note; going round anticlockwise is how V-I keeps resolving.
Rhythm: 4/4 = four quarter-note beats per bar; at 120 BPM a beat is 0.5 s. Eighths = 2 per beat, sixteenths = 4, triplets = 3. Swing delays every other eighth.
Ranges on a keyboard: bass C1-C3, chords/pads C3-C5, leads C4-C6. Wide pads: spread the notes (root low, 3rd and 7th up an octave).
Sound design: bright = more harmonics (more FM modulator level, open filter); a pad = slow attack and release, a pluck = fast attack, short decay, no sustain; reverb and chorus widen; drive adds harmonics and compresses.`;
