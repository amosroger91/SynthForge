// A soft downward expander: attenuate idle noise without chopping speech tails.
// Browser noise suppression handles background noise while someone is speaking.
export class VoiceGate {
  constructor(rate) {
    this.rate = rate; this.gain = 1; this.envelope = 0; this.open = false; this.hold = 0;
    this.attack = Math.exp(-1 / (rate * 0.005)); this.release = Math.exp(-1 / (rate * 0.1));
  }
  process(input, output) {
    const frames = output[0]?.length || 0;
    if (!input.length || !frames) { for (const ch of output) ch.fill(0); return; }
    let sum = 0;
    for (const ch of input) for (const sample of ch) sum += sample * sample;
    const rms = Math.sqrt(sum / (frames * input.length));
    const smooth = Math.exp(-frames / (this.rate * (rms > this.envelope ? 0.005 : 0.04)));
    this.envelope = rms + smooth * (this.envelope - rms);
    if (this.envelope > 0.0025) { this.open = true; this.hold = this.rate * 0.15; }
    else if (this.envelope < 0.0016) { this.hold -= frames; if (this.hold <= 0) this.open = false; }
    const target = this.open ? 1 : Math.min(1, Math.max(0.015, (this.envelope / 0.0025) ** 2));
    const coefficient = target > this.gain ? this.attack : this.release;
    for (let i = 0; i < frames; i++) {
      this.gain = target + coefficient * (this.gain - target);
      for (let c = 0; c < output.length; c++) output[c][i] = (input[c] || input[0])[i] * this.gain;
    }
  }
}

export const isMicrophone = label => /\bmicrophone\b|\bmic\b|headset|webcam/i.test(label || "");
export const cleanupEnabled = (mode, microphone) => mode === "on" || (mode !== "off" && microphone);
