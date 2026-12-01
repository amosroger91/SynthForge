// This processor belongs only to the microphone/aux path, before its pedals.
export async function createVoiceCleanup(ctx, workletURL) {
  await ctx.audioWorklet.addModule(workletURL);
  const input = ctx.createGain(), output = ctx.createGain();
  const filter = (type, frequency, gain = 0, q = 0.707) => {
    const node = ctx.createBiquadFilter(); node.type = type; node.frequency.value = frequency; node.Q.value = q; node.gain.value = gain; return node;
  };
  const rumble = filter("highpass", 85), mud = filter("peaking", 250, -2.5, 0.8);
  const presence = filter("peaking", 3200, 2, 0.9), hiss = filter("lowpass", 12000);
  const gate = new AudioWorkletNode(ctx, "synthforge-voice-gate");
  const compressor = ctx.createDynamicsCompressor();
  compressor.threshold.value = -20; compressor.knee.value = 15; compressor.ratio.value = 3;
  compressor.attack.value = 0.008; compressor.release.value = 0.18;
  const makeup = ctx.createGain(); makeup.gain.value = 1.35;
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -3; limiter.knee.value = 0; limiter.ratio.value = 12;
  limiter.attack.value = 0.003; limiter.release.value = 0.1;
  const nodes = [input, rumble, mud, presence, hiss, gate, compressor, makeup, limiter, output];
  for (let i = 1; i < nodes.length; i++) nodes[i - 1].connect(nodes[i]);
  return { input, output, rumble, hiss, dispose: () => nodes.forEach(n => n.disconnect()) };
}
