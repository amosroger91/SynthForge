// fwsynth's output chain, loaded into the engine page (FM-1 or DX7) by the shell:
//   engine (window.fwsynthOut) -> pedals before the amp
//                              -> amp: a NAM model (drive in, TONE3000's wasm engine)
//                              -> cab/room: an IR (ConvolverNode, wet/dry mix)
//                              -> pedals after the cab
//                              -> master volume (0-150 %) -> speakers, and window.fwsynthFinal
// (what Send to records). Pedals are Tone.js effects in this same AudioContext. The shell holds
// the settings and calls fwsynthFx.apply(state) whenever they change or the engine page reloads;
// apply rebuilds only what changed, and pedals that stay keep their sound (a delay's tail).
import { NamEngine } from "neural-amp-modeler-wasm/engine";
import * as Tone from "tone";
import { PEDALS } from "../pedals.js";

const fx = { state: null, nam: null, namText: null, namInfo: null, irBuf: null, irData: null, ctx: null, out: null,
  slots: new Map(), links: [], wiredKey: "" };
let wiring = Promise.resolve();

function nodes(ctx) {
  if (fx.ctx === ctx) return;
  fx.ctx = ctx;
  Tone.setContext(new Tone.Context(ctx));
  fx.drive = ctx.createGain();
  fx.conv = ctx.createConvolver();
  fx.wet = ctx.createGain();
  fx.dry = ctx.createGain();
  fx.sum = ctx.createGain();
  fx.master = ctx.createGain();
  fx.master.connect(ctx.destination);
  window.fwsynthFinal = fx.master;
  fx.nam = null; fx.namText = null; fx.irData = null; fx.slots = new Map(); fx.links = []; fx.wiredKey = "";
}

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

async function ensureNam(text) {
  if (fx.namText === text) return;
  fx.namText = text; fx.namInfo = null;
  if (!text) return;
  if (!fx.nam) {
    const engine = await NamEngine.attach(fx.ctx, { assetBaseUrl: new URL("./", import.meta.url).href });
    fx.nam = await engine.createNode();
  }
  try { fx.namInfo = await fx.nam.loadModel(text); fx.namError = null; }
  catch (e) { fx.namError = String(e.message || e); fx.namText = null; }
}

async function ensureIr(data) {
  if (fx.irData === data) return;
  fx.irData = data; fx.irBuf = null;
  if (!data) return;
  try { fx.irBuf = await fx.ctx.decodeAudioData(data.slice(0)); fx.irError = null; }
  catch (e) { fx.irError = "not an IR this app can read (" + (e.message || e) + ")"; }
  fx.conv.buffer = fx.irBuf;
}

// pedals: keep the ones that stay, make the new ones, drop the removed ones
function syncSlots(board) {
  const want = new Map([...board.pre, ...board.post].map((p) => [p.id, p]));
  for (const [id, s] of fx.slots) if (!want.has(id) || want.get(id).type !== s.type) { s.dispose(); fx.slots.delete(id); }
  for (const [id, p] of want) {
    if (!PEDALS[p.type]) continue;
    if (!fx.slots.has(id)) {
      try { fx.slots.set(id, new Slot(fx.ctx, p)); }
      catch (e) { fx.pedalError = `${PEDALS[p.type].name}: ${e.message || e}`; continue; }
    }
    const s = fx.slots.get(id);
    s.set(p.params); s.setOn(!!p.on);
  }
}

function wire(s, board) {
  for (const [a, b] of fx.links) try { a.disconnect(b); } catch {}
  fx.links = [];
  const link = (a, b) => { a.connect(b); fx.links.push([a, b]); };
  let src = fx.out;
  const lane = (list) => { for (const p of list) { const sl = fx.slots.get(p.id); if (sl) { link(src, sl.in); src = sl.out; } } };
  lane(board.pre);
  if (s.namOn && fx.nam && fx.namText) { link(src, fx.drive); link(fx.drive, fx.nam); src = fx.nam; }
  if (s.irOn && fx.irBuf) {
    link(src, fx.conv); link(fx.conv, fx.wet); link(src, fx.dry);
    link(fx.wet, fx.sum); link(fx.dry, fx.sum); src = fx.sum;
  }
  lane(board.post);
  link(src, fx.master);
}

function levels(s) {
  const t = fx.ctx.currentTime;
  fx.master.gain.setTargetAtTime(s.master, t, 0.02);
  fx.drive.gain.setTargetAtTime(Math.pow(10, (s.drive || 0) / 20), t, 0.02);
  const mix = Math.min(1, Math.max(0, s.mix ?? 1));
  fx.wet.gain.setTargetAtTime(mix, t, 0.02);
  fx.dry.gain.setTargetAtTime(1 - mix, t, 0.02);
}

window.fwsynthFx = {
  apply(s) {
    wiring = wiring.then(async () => {
      const out = window.fwsynthOut;
      if (!out) return;
      nodes(out.context);
      if (fx.out !== out) { try { out.disconnect(out.context.destination); } catch {} fx.out = out; fx.wiredKey = ""; }
      const board = s.board || { pre: [], post: [] };
      await ensureNam(s.namOn ? s.namText : fx.namText);
      await ensureIr(s.irOn ? s.irData : fx.irData);
      syncSlots(board);
      fx.state = s;
      // rewire only when the route changes (which pedals, their order, amp/cab in or out)
      const key = JSON.stringify([board.pre.map((p) => p.id), board.post.map((p) => p.id), s.namOn && !!fx.namText, s.irOn && !!fx.irBuf, fx.namText?.length, fx.irBuf?.length]);
      if (key !== fx.wiredKey) { wire(s, board); fx.wiredKey = key; }
      levels(s);
    }).catch((e) => { fx.error = String(e.message || e); });
    return wiring;
  },
  status: () => ({ nam: !!(fx.nam && fx.namText), namInfo: fx.namInfo, namError: fx.namError || null, ir: !!fx.irBuf, irError: fx.irError || null,
    irSeconds: fx.irBuf ? fx.irBuf.duration : 0, master: fx.master?.gain.value, rate: fx.ctx?.sampleRate, error: fx.error || null,
    pedals: [...fx.slots].map(([id, s]) => ({ id, type: s.type, on: s.on })), pedalError: fx.pedalError || null }),
};
