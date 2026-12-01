import test from "node:test";
import assert from "node:assert/strict";
import { VoiceGate, isMicrophone, cleanupEnabled } from "../app/voice-gate.js";

const rate = 48000, size = 128;
function run(gate, amplitude, seconds) {
  const input = new Float32Array(size), left = new Float32Array(size), right = new Float32Array(size);
  for (let block = 0; block < Math.ceil(rate * seconds / size); block++) {
    for (let i = 0; i < size; i++) input[i] = amplitude * Math.sin((block * size + i) * 2 * Math.PI * 440 / rate);
    gate.process([input], [left, right]);
  }
  const peak = values => Math.max(...values.map(Math.abs));
  return { input: peak(input), output: peak(left), left, right };
}

test("voice cleanup attenuates idle noise without muting normal speech", () => {
  const gate = new VoiceGate(rate);
  const idle = run(gate, 0.0004, 1);
  assert.ok(idle.output / idle.input < 0.04, "idle noise is attenuated by at least 28 dB");
  const speech = run(gate, 0.12, 0.1);
  assert.ok(speech.output / speech.input > 0.99, "speech opens the gate promptly");
  assert.deepEqual(speech.left, speech.right, "stereo channels share the same gain envelope");
  const tail = run(gate, 0.0004, 1);
  assert.ok(tail.output / tail.input < 0.04, "noise closes gently after speech ends");
});

test("missing microphone input produces silence", () => {
  const out = [new Float32Array(128).fill(1)];
  new VoiceGate(rate).process([], out);
  assert.ok(out[0].every(v => v === 0));
});

test("Auto recognizes microphone labels while instruments remain unprocessed", () => {
  for (const label of ["Microphone (USB Audio)", "USB Mic", "Headset (Bluetooth)"]) assert.ok(isMicrophone(label));
  for (const label of ["Line In", "Instrument Input", "USB Audio Interface"]) assert.equal(isMicrophone(label), false);
  assert.equal(cleanupEnabled("auto", true), true);
  assert.equal(cleanupEnabled("auto", false), false);
  assert.equal(cleanupEnabled("on", false), true, "On supports mics connected through an interface");
  assert.equal(cleanupEnabled("off", true), false);
});
