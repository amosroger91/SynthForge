import test from "node:test";
import assert from "node:assert/strict";
import { defaultProfile, matchControl, bindingFrom, Relative, fm1KeyId, MODES, CONTROLS, scale } from "../app/mapping.js";

test("factory profile: knobs are CC 1-8 on ch 1, pads notes 36-51 on ch 10", () => {
  const p = defaultProfile();
  assert.deepEqual(matchControl(p, [0xb0, 3, 64]), { ctl: "K3", value: 64 });
  assert.deepEqual(matchControl(p, [0x99, 36, 100]), { ctl: "A1", down: true });
  assert.deepEqual(matchControl(p, [0x89, 51, 0]), { ctl: "B8", down: false });
  assert.deepEqual(matchControl(p, [0x99, 44, 0]), { ctl: "B1", down: false }, "note on with velocity 0 is a release");
});

test("keys, bend and sustain are not controls: they go through as MIDI", () => {
  const p = defaultProfile();
  assert.equal(matchControl(p, [0x90, 60, 100]), null, "a key on ch 1");
  assert.equal(matchControl(p, [0xe0, 0, 64]), null);
  assert.equal(matchControl(p, [0xb0, 64, 127]), null);
  assert.equal(matchControl(p, [0xf8]), null);
});

test("learning a CC pad and a program-change pad", () => {
  assert.deepEqual(bindingFrom([0xb1, 20, 127], "A1"), { kind: "cc", ch: 1, num: 20 });
  assert.deepEqual(bindingFrom([0xc0, 5], "B2"), { kind: "pc", ch: 0, num: 5 });
  assert.equal(bindingFrom([0x90, 60, 100], "K1"), null, "a knob can't be a note");
  assert.equal(bindingFrom([0x90, 60, 0], "A1"), null, "a release doesn't teach");
  const p = { ...defaultProfile(), A1: { kind: "cc", ch: 1, num: 20 } };
  assert.deepEqual(matchControl(p, [0xb1, 20, 0]), { ctl: "A1", down: false });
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
  assert.equal(fm1KeyId(80), -1);
});

test("every default maps every control to a target that exists", () => {
  for (const [m, def] of Object.entries(MODES))
    for (const c of CONTROLS) {
      const kind = c[0] === "K" ? "knob" : "pad";
      assert.ok(def.targets[kind].some((t) => t.id === def.defaults[c]), `${m} ${c} -> ${def.defaults[c]}`);
    }
});

test("knob values scale onto a parameter's range", () => {
  assert.equal(scale(0, [1, 32]), 1);
  assert.equal(scale(127, [1, 32]), 32);
  assert.equal(scale(127, [-7, 7]), 7);
});
