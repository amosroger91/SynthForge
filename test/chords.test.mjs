import test from "node:test";
import assert from "node:assert/strict";
import { identify, suggest, voice, noteName } from "../app/chords.js";

test("names triads, sevenths and inversions", () => {
  assert.equal(identify([60, 64, 67]).name, "C");
  assert.equal(identify([57, 60, 64]).name, "Am");
  assert.equal(identify([64, 67, 72]).name, "C/E");
  assert.equal(identify([67, 71, 74, 77]).name, "G7");
  assert.equal(identify([62, 65, 69, 72]).name, "Dm7");
  assert.equal(identify([60, 64, 67, 71, 74]).name, "Cmaj9");
  assert.equal(identify([60, 67]).name, "C5");
  assert.equal(identify([60, 64, 67, 69]).name, "C6", "the bass decides between C6 and Am7");
  assert.equal(identify([57, 60, 64, 67]).name, "Am7");
});

test("no chord: one note, or notes that make none", () => {
  assert.equal(identify([60]), null);
  assert.equal(identify([60, 72]), null);
  assert.equal(identify([60, 61, 62]), null);
});

test("one note: the chords built on it", () => {
  const s = suggest([60]);
  assert.equal(s[0].name, "C5", "one note missing beats two");
  assert.ok(s.every((c) => c.root === 0));
  assert.deepEqual(s.find((c) => c.name === "C").missing, [4, 7]);
});

test("two notes: the closest chords first", () => {
  const s = suggest([60, 64]);
  assert.equal(s[0].name, "C");
  assert.deepEqual(s[0].missing, [7]);
  assert.ok(s.some((c) => c.name === "Am"), "C and E are also A minor's");
  assert.equal(s.filter((c) => c.name.endsWith("aug")).length, 1, "one augmented chord, not its three names");
});

test("missing notes go above the lowest held one", () => {
  assert.deepEqual(voice([60, 64], [7]), [67]);
  assert.deepEqual(voice([64], [0, 7]), [72, 67]);
  assert.equal(noteName(60), "C4");
});
