import test from "node:test";
import assert from "node:assert/strict";
import { guessFromAbout, countSounding, learn, badge, limitOf, judgeable, hz, markMono } from "../app/voices.js";

test("guesses from catalog descriptions", () => {
  assert.equal(guessFromAbout("A monophonic analog-style bass synth with a step sequencer").kind, "mono");
  assert.deepEqual(guessFromAbout("The Juno-106 emulation of KR-106 ported to the FM-1: six voices on both cores"), { kind: "poly", voices: 6, from: "catalog" });
  assert.equal(guessFromAbout("Eight-voice experimental drone and polyphonic FM synthesizer").kind, "poly");
  assert.equal(guessFromAbout("A groovebox: 909, 808, two 303s and a break player."), null);
  assert.equal(guessFromAbout("eight synthesized TR-808/909/707 voices, no samples"), null, "drum voices aren't polyphony");
});

// a fake spectrum: the notes that sound peak at -50 dB, everything else -150
const spectrum = (sounding) => (f) => (sounding.some((n) => Math.abs(hz(n) - f) < 1) ? -50 : -150);

test("counts the held notes that sound", () => {
  assert.deepEqual(countSounding([60, 64, 67], spectrum([60, 64, 67])), { held: 3, sounding: 3 });
  assert.deepEqual(countSounding([60, 64, 67], spectrum([67])), { held: 3, sounding: 1 });
  assert.deepEqual(countSounding([60, 64], spectrum([72, 76])), { held: 2, sounding: 2 }, "an octave up still counts");
  assert.equal(countSounding([60, 64], spectrum([])), null, "nothing pitched: can't tell");
  // C4 alone sounding with loud harmonics (C5 and G5 louder than C4 itself): still one of two
  const harmonics = (f) => (Math.abs(f - hz(60)) < 1 ? -60 : Math.abs(f - hz(72)) < 1 || Math.abs(f - hz(79)) < 1 ? -40 : -150);
  assert.deepEqual(countSounding([60, 67], harmonics), { held: 2, sounding: 1 }, "harmonics an octave up don't count as notes");
  assert.equal(countSounding([60], spectrum([60])), null, "one key tells nothing");
  assert.equal(judgeable([60, 72]), false, "an octave sits on a harmonic");
});

test("learns mono, a voice limit, or poly", () => {
  const mono = learn(null, { held: 3, sounding: 1 });
  assert.equal(mono.kind, "mono");
  assert.equal(limitOf(mono), 1);
  assert.equal(badge(mono).text, "MONO");
  const poly = learn(null, { held: 3, sounding: 3 });
  assert.equal(poly.kind, "poly");
  assert.equal(limitOf(poly), Infinity);
  const four = learn(learn(null, { held: 4, sounding: 4 }), { held: 6, sounding: 4 });
  assert.deepEqual([four.kind, four.voices, badge(four).text], ["poly", 4, "POLY · 4"]);
  assert.equal(badge(null).text, "VOICES ?");
  assert.equal(learn(mono, null), mono, "no measurement changes nothing");
});

test("the Mono button wins, both ways", () => {
  assert.equal(limitOf(markMono(true)), 1);
  assert.equal(badge(markMono(true)).text, "MONO");
  assert.equal(limitOf(markMono(false)), Infinity);
  assert.match(badge(markMono(false)).title, /set by you/);
});
