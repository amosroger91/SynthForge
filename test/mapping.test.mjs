import test from "node:test";
import assert from "node:assert/strict";
import { startingBinds, migrate, match, bindingFrom, assign, typeOf, scopeOf, targetGroups, Relative, fm1KeyId, scale, describe } from "../app/mapping.js";

test("starting bindings: an MPK's knobs are CC 1-8 on ch 1, pads notes 36-51 on ch 10", () => {
  const b = startingBinds("fm1");
  assert.deepEqual(match([b], [0xb0, 3, 64]), { target: "enc:5", value: 64 });
  assert.deepEqual(match([b], [0x99, 36, 100]), { target: "btn:4", down: true });
  assert.deepEqual(match([b], [0x89, 51, 0]), { target: "step:0:1", down: false });
  assert.deepEqual(match([b], [0x99, 44, 0]), { target: "btn:0", down: false }, "note on with velocity 0 is a release");
});

test("unbound keys, bend and sustain go through as MIDI", () => {
  const b = startingBinds("dx7");
  assert.equal(match([b], [0x90, 60, 100]), null);
  assert.equal(match([b], [0xe0, 0, 64]), null);
  assert.equal(match([b], [0xb0, 64, 127]), null);
  assert.equal(match([b], [0xf8]), null);
});

test("learning: knobs take CCs, buttons take CCs, notes and program changes", () => {
  assert.deepEqual(bindingFrom([0xb1, 20, 127], "button"), { kind: "cc", ch: 1, num: 20 });
  assert.deepEqual(bindingFrom([0xc0, 5], "button"), { kind: "pc", ch: 0, num: 5 });
  assert.equal(bindingFrom([0x90, 60, 100], "knob"), null);
  assert.equal(bindingFrom([0x90, 60, 0], "button"), null, "a release doesn't teach");
  const t = { fm1: {}, all: {} };
  assign(t, "g:perf:1", "all", { kind: "pc", ch: 0, num: 5 });
  assert.deepEqual(match([t.fm1, t.all], [0xc0, 5]), { target: "g:perf:1", down: true, momentary: true }, "a foot controller's program change");
  assign(t, "btn:2", "fm1", { kind: "cc", ch: 0, num: 80 });
  assert.deepEqual(match([t.fm1], [0xb0, 80, 127]), { target: "btn:2", down: true });
  assert.deepEqual(match([t.fm1], [0xb0, 80, 0]), { target: "btn:2", down: false });
  assign(t, "g:amp", "all", { kind: "cc", ch: 0, num: 80 });
  assert.equal(t.fm1["btn:2"], undefined, "one message, one target");
});

test("migrating an old MPK profile and map", () => {
  const b = migrate("fm1", { A1: { kind: "note", ch: 0, num: 60 } }, { A1: "btn:12", K1: "none" });
  assert.deepEqual(b["btn:12"], { kind: "note", ch: 0, num: 60 });
  assert.equal(b["enc:3"], undefined, "K1 was cleared");
});

test("types, scopes and groups", () => {
  assert.equal(typeOf("enc:0"), "knob"); assert.equal(typeOf("btn:3"), "button");
  assert.equal(typeOf("pb:x1:time"), "knob"); assert.equal(typeOf("pb:x1:on"), "button");
  assert.equal(scopeOf("pb:x1:on", "fm1"), "all"); assert.equal(scopeOf("btn:1", "fm1"), "fm1");
  assert.ok(targetGroups("dx7", { knob: [{ id: "pb:a:time", label: "Delay time" }], pad: [] }).some((g) => g.name === "Pedals"));
  assert.match(describe([0x99, 36, 100]), /note C2 \(36\) on · ch 10/);
});

test("a knob's movement becomes encoder clicks", () => {
  const r = new Relative(2);
  assert.equal(r.clicks("K1", 64), 0, "the first value only sets the reference");
  assert.equal(r.clicks("K1", 65), 0);
  assert.equal(r.clicks("K1", 66), 1, "remainders carry over");
  assert.equal(r.clicks("K1", 60), -3);
  assert.equal(r.clicks("K2", 0), 0, "each knob on its own");
});

test("FM-1 key ids: F3..G5 = 14..40, C4 = 21", () => {
  assert.equal(fm1KeyId(60), 21);
  assert.equal(fm1KeyId(53), 14);
  assert.equal(fm1KeyId(79), 40);
  assert.equal(fm1KeyId(52), -1);
});

test("knob values scale onto a parameter's range", () => {
  assert.equal(scale(0, [1, 32]), 1);
  assert.equal(scale(127, [1, 32]), 32);
  assert.equal(scale(127, [-7, 7]), 7);
});
