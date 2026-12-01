import test from "node:test";
import assert from "node:assert/strict";
import { HeldNotes } from "../app/notes.js";

test("releasing one controller preserves the other controller's note", () => {
  const held = new HeldNotes();
  assert.equal(held.process([0x90, 60, 100], "A").forward, true);
  assert.equal(held.process([0x90, 60, 110], "B").forward, false, "one engine note-on for a shared pitch");
  assert.equal(held.process([0x80, 60, 0], "A").forward, false);
  assert.deepEqual([...held.notes], [60]);
  assert.equal(held.process([0x90, 60, 0], "B").forward, true);
  assert.equal(held.notes.size, 0);
});

test("channels remain independent, including when remapped to one destination", () => {
  const held = new HeldNotes();
  held.process([0x90, 60, 100], "A"); held.process([0x91, 60, 100], "A");
  assert.equal(held.process([0x80, 60, 0], "A").forward, true);
  assert.ok(held.notes.has(60));
  held.release();
  held.process([0x90, 60, 100], "A", 3); held.process([0x91, 60, 100], "B", 3);
  assert.equal(held.process([0x80, 60, 0], "A", 3).forward, false);
  assert.deepEqual(held.process([0x81, 60, 0], "B", 4).bytes, [0x82, 60, 0], "release uses the channel the note started on");
});

test("disconnect and engine reset release only the notes they own", () => {
  const held = new HeldNotes();
  held.process([0x90, 60, 100], "A"); held.process([0x90, 60, 100], "B");
  held.process([0x90, 64, 100], "A");
  assert.deepEqual(held.release("A"), [[0x80, 64, 0]]);
  assert.deepEqual([...held.notes], [60]);
  assert.deepEqual(held.release(), [[0x80, 60, 0]]);
  assert.equal(held.notes.size, 0); assert.equal(held.owners.size, 0);
});
