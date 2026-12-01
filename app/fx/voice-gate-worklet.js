import { VoiceGate } from "../voice-gate.js";

class VoiceGateProcessor extends AudioWorkletProcessor {
  constructor() { super(); this.gate = new VoiceGate(sampleRate); }
  process(inputs, outputs) { this.gate.process(inputs[0] || [], outputs[0]); return true; }
}
registerProcessor("synthforge-voice-gate", VoiceGateProcessor);
