// Chords: the name of the notes held, and the chords they could become (with the notes missing).
// Pure, so node's test runner covers it (test/chords.test.mjs).

export const NOTE_NAMES = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"];

// simplest first: a match or a suggestion earlier in this list wins a tie
export const TYPES = [
  ["", [0, 4, 7]], ["m", [0, 3, 7]], ["7", [0, 4, 7, 10]], ["maj7", [0, 4, 7, 11]], ["m7", [0, 3, 7, 10]],
  ["sus4", [0, 5, 7]], ["sus2", [0, 2, 7]], ["5", [0, 7]], ["6", [0, 4, 7, 9]], ["m6", [0, 3, 7, 9]],
  ["dim", [0, 3, 6]], ["aug", [0, 4, 8]], ["add9", [0, 2, 4, 7]], ["m(add9)", [0, 2, 3, 7]], ["7sus4", [0, 5, 7, 10]],
  ["m7b5", [0, 3, 6, 10]], ["dim7", [0, 3, 6, 9]], ["mMaj7", [0, 3, 7, 11]], ["9", [0, 2, 4, 7, 10]],
  ["maj9", [0, 2, 4, 7, 11]], ["m9", [0, 2, 3, 7, 10]],
];

const pcsOf = (notes) => [...new Set(notes.map((n) => ((n % 12) + 12) % 12))];
const chordPcs = (root, iv) => iv.map((i) => (root + i) % 12);

// The chord the held notes make, or null. A bass that isn't the root is written after a slash
// ("C/E"). Fewer than two different notes is no chord.
export function identify(notes) {
  const pcs = pcsOf(notes);
  if (pcs.length < 2) return null;
  const bass = ((Math.min(...notes) % 12) + 12) % 12;
  let best = null;
  for (let t = 0; t < TYPES.length; t++) {
    const [suffix, iv] = TYPES[t];
    if (iv.length !== pcs.length) continue;
    for (const root of pcs) {
      const c = chordPcs(root, iv);
      if (!c.every((p) => pcs.includes(p))) continue;
      // the bass as root beats any other reading of the same notes (C6 = Am7/C: C6 when C is low)
      const score = t + (root === bass ? 0 : 100);
      if (!best || score < best.score) best = { score, root, suffix };
    }
  }
  if (!best) return null;
  const name = NOTE_NAMES[best.root] + best.suffix;
  return { name: best.root === bass ? name : `${name}/${NOTE_NAMES[bass]}`, root: best.root, suffix: best.suffix };
}

// Chords the held notes are part of, the closest first: { name, missing: [pitch classes] }.
// One note held: the chords built on it. More: any chord holding all of them, fewest missing first.
export function suggest(notes, limit = 6) {
  const pcs = pcsOf(notes);
  if (!pcs.length) return [];
  const bass = ((Math.min(...notes) % 12) + 12) % 12;
  const out = [];
  for (let t = 0; t < TYPES.length; t++) {
    const [suffix, iv] = TYPES[t];
    if (iv.length > 4 && pcs.length < 3) continue;           // ninths only once there's a chord to extend
    for (let root = 0; root < 12; root++) {
      if (pcs.length === 1 && root !== pcs[0]) continue;
      const c = chordPcs(root, iv);
      if (!pcs.every((p) => c.includes(p))) continue;
      const missing = c.filter((p) => !pcs.includes(p));
      if (!missing.length) continue;                         // that's the chord already held
      const score = missing.length * 100 + (root === bass ? 0 : 30) + t;
      out.push({ name: NOTE_NAMES[root] + suffix, root, missing, score });
    }
  }
  out.sort((a, b) => a.score - b.score);
  // the same notes under another name (Caug = Eaug = Abaug, C6 = Am7): only the best
  const seen = new Set();
  return out.filter((c) => {
    const k = [...c.missing, ...pcs].sort((a, b) => a - b).join();
    return !seen.has(k) && seen.add(k);
  }).slice(0, limit).map(({ name, root, missing }) => ({ name, root, missing }));
}

// Where to play the missing pitch classes: the nearest above the lowest held note.
export function voice(notes, missing) {
  const low = Math.min(...notes);
  return missing.map((pc) => { let n = low + ((pc - (low % 12) + 12) % 12); if (n === low) n += 12; return n; });
}

export const noteName = (n) => NOTE_NAMES[n % 12] + (Math.floor(n / 12) - 1);
