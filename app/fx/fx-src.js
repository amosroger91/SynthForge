// SynthForge's output chains, loaded into the engine page (FM-1 or DX7) by the shell. Two inputs,
// each with its own chain, summed into one master:
//   synth (window.fwsynthOut) ─┐
//   aux (a guitar or any       ├─ each: pedals before the amp -> amp: a NAM model (drive in,
//   instrument on an input)  ──┘   TONE3000's wasm engine) -> cab/room: an IR (ConvolverNode,
//                                  wet/dry) -> pedals after the cab
//   -> master volume (0-150 %) -> speakers, and window.fwsynthFinal (what Send to records).
// Pedals are Tone.js effects in this same AudioContext. The shell holds the settings and calls
// fwsynthFx.apply(state) whenever they change or the engine page reloads; apply rebuilds only what
// changed, and pedals that stay keep their sound (a delay's tail).
import { NamEngine } from "neural-amp-modeler-wasm/engine";
import * as Tone from "tone";
import { PEDALS } from "../pedals.js";
import { createVoiceCleanup } from "../voice-cleanup.js";

const fx = { ctx: null, master: null, synthIn: null, out: null, chains: {}, engine: null, auxStream: null, auxSrc: null, auxGain: null };
let wiring = Promise.resolve();

// one pedal: in -> effect -> wet -> out, and in -> dry -> out; bypass crossfades wet/dry
class Slot {
  constructor(ctx, p) {
    const def = PEDALS[p.type];
    this.type = p.type; this.def = def; this.ctx = ctx;
    this.in = ctx.createGain(); this.out = ctx.createGain();
    this.wetG = ctx.createGain(); this.dryG = ctx.createGain();
    this.fx = new Tone[def.tone]({ ...(def.options || {}), ...p.params });
    if (def.start) this.fx.start();
    Tone.connect(this.in, this.fx); this.fx.connect(this.wetG);
    this.wetG.connect(this.out);
    this.in.connect(this.dryG); this.dryG.connect(this.out);
    this.params = { ...p.params }; this.on = null; this.slowTimer = 0;
    this.setOn(p.on, true);
  }
  setOn(on, now) {
    if (this.on === on) return;
    this.on = on;
    const t = this.ctx.currentTime, k = now ? 0.001 : 0.015;
    this.wetG.gain.setTargetAtTime(on ? 1 : 0, t, k);
    this.dryG.gain.setTargetAtTime(on ? 0 : 1, t, k);
  }
  set(params) {
    const slow = {}, fast = {};
    for (const [k, v] of Object.entries(params)) {
      if (this.params[k] === v) continue;
      this.params[k] = v;
      (this.def.slow?.includes(k) ? slow : fast)[k] = v;
    }
    if (Object.keys(fast).length) this.fx.set(fast);
    if (Object.keys(slow).length) { // a hall's decay rebuilds its impulse: once the knob rests
      clearTimeout(this.slowTimer);
      this.slowTimer = setTimeout(() => this.fx.set({ ...Object.fromEntries((this.def.slow || []).map((k) => [k, this.params[k]])) }), 150);
    }
  }
  dispose() {
    for (const n of [this.in, this.out, this.wetG, this.dryG]) try { n.disconnect(); } catch {}
    try { this.fx.dispose(); } catch {}
  }
}

// one input's chain: in -> pre pedals -> amp -> cab -> post pedals -> out (-> master)
class Chain {
  constructor(ctx) {
    this.ctx = ctx;
    this.in = ctx.createGain(); this.out = ctx.createGain();
    this.drive = ctx.createGain(); this.conv = ctx.createConvolver();
    this.wet = ctx.createGain(); this.dry = ctx.createGain(); this.sum = ctx.createGain();
    this.nam = null; this.namText = null; this.namInfo = null; this.namError = null;
    this.irBuf = null; this.irData = null; this.irError = null;
    this.slots = new Map(); this.links = []; this.wiredKey = ""; this.pedalError = null;
  }
  async ensureNam(text) {
    if (this.namText === text) return;
    this.namText = text; this.namInfo = null;
    if (!text) return;
    if (!this.nam) {
      fx.engine ||= NamEngine.attach(this.ctx, { assetBaseUrl: new URL("./", import.meta.url).href });
      this.nam = await (await fx.engine).createNode();
    }
    try { this.namInfo = await this.nam.loadModel(text); this.namError = null; }
    catch (e) { this.namError = String(e.message || e); this.namText = null; }
  }
  async ensureIr(data) {
    if (this.irData === data) return;
    this.irData = data; this.irBuf = null;
    if (!data) return;
    try { this.irBuf = await this.ctx.decodeAudioData(data.slice(0)); this.irError = null; }
    catch (e) { this.irError = "not an IR this app can read (" + (e.message || e) + ")"; }
    this.conv.buffer = this.irBuf;
  }
  // pedals: keep the ones that stay, make the new ones, drop the removed ones
  syncSlots(board) {
    const want = new Map([...board.pre, ...board.post].map((p) => [p.id, p]));
    for (const [id, s] of this.slots) if (!want.has(id) || want.get(id).type !== s.type) { s.dispose(); this.slots.delete(id); }
    for (const [id, p] of want) {
      if (!PEDALS[p.type]) continue;
      if (!this.slots.has(id)) {
        try { this.slots.set(id, new Slot(this.ctx, p)); }
        catch (e) { this.pedalError = `${PEDALS[p.type].name}: ${e.message || e}`; continue; }
      }
      const s = this.slots.get(id);
      s.set(p.params); s.setOn(!!p.on);
    }
  }
  wire(s, board) {
    for (const [a, b] of this.links) try { a.disconnect(b); } catch {}
    this.links = [];
    const link = (a, b) => { a.connect(b); this.links.push([a, b]); };
    let src = this.in;
    const lane = (list) => { for (const p of list) { const sl = this.slots.get(p.id); if (sl) { link(src, sl.in); src = sl.out; } } };
    lane(board.pre);
    if (s.namOn && this.nam && this.namText) { link(src, this.drive); link(this.drive, this.nam); src = this.nam; }
    if (s.irOn && this.irBuf) {
      link(src, this.conv); link(this.conv, this.wet); link(src, this.dry);
      link(this.wet, this.sum); link(this.dry, this.sum); src = this.sum;
    }
    lane(board.post);
    link(src, this.out);
  }
  async apply(s) {
    const board = s.board || { pre: [], post: [] };
    await this.ensureNam(s.namOn ? s.namText : this.namText);
    await this.ensureIr(s.irOn ? s.irData : this.irData);
    this.syncSlots(board);
    // rewire only when the route changes (which pedals, their order, amp/cab in or out)
    const key = JSON.stringify([board.pre.map((p) => p.id), board.post.map((p) => p.id), s.namOn && !!this.namText, s.irOn && !!this.irBuf, this.namText?.length, this.irBuf?.length]);
    if (key !== this.wiredKey) { this.wire(s, board); this.wiredKey = key; }
    const t = this.ctx.currentTime;
    this.drive.gain.setTargetAtTime(Math.pow(10, (s.drive || 0) / 20), t, 0.02);
    const mix = Math.min(1, Math.max(0, s.mix ?? 1));
    this.wet.gain.setTargetAtTime(mix, t, 0.02);
    this.dry.gain.setTargetAtTime(1 - mix, t, 0.02);
    this.out.gain.setTargetAtTime(s.on === false ? 0 : 1, t, 0.01);
  }
  status() {
    return { nam: !!(this.nam && this.namText), namInfo: this.namInfo, namError: this.namError, ir: !!this.irBuf, irError: this.irError,
      irSeconds: this.irBuf ? this.irBuf.duration : 0, pedals: [...this.slots].map(([id, s]) => ({ id, type: s.type, on: s.on })), pedalError: this.pedalError };
  }
}

function nodes(ctx) {
  if (fx.ctx === ctx) return;
  fx.ctx = ctx;
  Tone.setContext(new Tone.Context(ctx));
  fx.master = ctx.createGain();
  fx.master.connect(ctx.destination);
  window.fwsynthFinal = fx.master;
  fx.engine = null; fx.out = null; fx.auxSrc = null; fx.auxStream = null;
  fx.auxGain = ctx.createGain();
  fx.cleanup = null; fx.cleanupOn = false; fx.cleanupError = null;
  fx.chains = { synth: new Chain(ctx), aux: new Chain(ctx) };
  fx.auxGain.connect(fx.chains.aux.in);
  for (const c of Object.values(fx.chains)) c.out.connect(fx.master);
}

async function setCleanup(on) {
  if (!on) fx.cleanupError = null;
  if (on && !fx.cleanup) {
    try { fx.cleanup = await createVoiceCleanup(fx.ctx, new URL("./voice-gate-worklet.js", import.meta.url).href); fx.cleanupError = null; }
    catch (e) { fx.cleanupError = "Voice cleanup couldn't start: " + (e.message || e); }
  }
  const enabled = !!(on && fx.cleanup);
  if (enabled === fx.cleanupOn) return;
  if (fx.cleanupOn) { fx.auxGain.disconnect(fx.cleanup.input); fx.cleanup.output.disconnect(fx.chains.aux.in); }
  else fx.auxGain.disconnect(fx.chains.aux.in);
  if (enabled) { fx.auxGain.connect(fx.cleanup.input); fx.cleanup.output.connect(fx.chains.aux.in); }
  else fx.auxGain.connect(fx.chains.aux.in);
  fx.cleanupOn = enabled;
}

// the aux input: a MediaStream the shell opened (an audio interface's input)
function setAux(stream) {
  if (fx.auxStream === stream) return;
  try { fx.auxSrc?.disconnect(); } catch {}
  fx.auxSrc = null; fx.auxStream = stream;
  if (!stream) return;
  try { fx.auxSrc = fx.ctx.createMediaStreamSource(stream); fx.auxSrc.connect(fx.auxGain); fx.auxError = null; }
  catch (e) { fx.auxError = String(e.message || e); }
}

window.fwsynthFx = {
  apply(s) {
    wiring = wiring.then(async () => {
      const out = window.fwsynthOut;
      if (!out) return;
      nodes(out.context);
      if (fx.out !== out) { try { out.disconnect(out.context.destination); } catch {} out.connect(fx.chains.synth.in); fx.out = out; }
      setAux(s.aux?.on ? s.aux.stream || null : null);
      await setCleanup(!!(s.aux?.on && s.aux.cleanup));
      fx.auxGain.gain.setTargetAtTime(Math.pow(10, (s.aux?.gain || 0) / 20), fx.ctx.currentTime, 0.02);
      await fx.chains.synth.apply({ ...s.synth, on: s.synthOn !== false });
      await fx.chains.aux.apply({ ...s.auxChain, on: !!s.aux?.on });
      fx.master.gain.setTargetAtTime(s.master, fx.ctx.currentTime, 0.02);
    }).catch((e) => { fx.error = String(e.message || e); });
    return wiring;
  },
  // the synth chain's status at the top level (as before), the aux chain's under .aux
  status: () => fx.ctx ? ({ ...fx.chains.synth.status(), master: fx.master?.gain.value, rate: fx.ctx.sampleRate, error: fx.error || null,
    baseLatency: fx.ctx.baseLatency, outputLatency: fx.ctx.outputLatency,
    aux: { ...fx.chains.aux.status(), live: !!fx.auxSrc, error: fx.auxError || null,
      cleanup: { enabled: fx.cleanupOn, error: fx.cleanupError } } }) : {},
  // input level of the aux (0..1 peak), for the meter
  auxLevel() {
    if (!fx.auxSrc) return 0;
    if (!fx.auxMeter || fx.auxMeter.context !== fx.ctx) { fx.auxMeter = fx.ctx.createAnalyser(); fx.auxMeter.fftSize = 1024; fx.auxGain.connect(fx.auxMeter); }
    const d = new Float32Array(fx.auxMeter.fftSize); fx.auxMeter.getFloatTimeDomainData(d);
    let p = 0; for (const v of d) p = Math.max(p, Math.abs(v)); return p;
  },
};
