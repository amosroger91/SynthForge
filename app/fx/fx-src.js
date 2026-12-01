// fwsynth's output chain, loaded into the engine page (FM-1 or DX7) by the shell:
//   engine (window.fwsynthOut) -> amp: a NAM model (drive in, TONE3000's wasm engine)
//                              -> cab/room: an IR (ConvolverNode, wet/dry mix)
//                              -> master volume (0-150 %) -> speakers, and window.fwsynthFinal
// (what Send to records). The shell holds the settings and calls fwsynthFx.apply(state) whenever
// they change or the engine page reloads; apply only rebuilds what changed.
import { NamEngine } from "neural-amp-modeler-wasm/engine";

const fx = { state: null, nam: null, namText: null, namInfo: null, irBuf: null, irData: null, ctx: null, out: null };
let wiring = Promise.resolve();

function nodes(ctx) {
  if (fx.ctx === ctx) return;
  fx.ctx = ctx;
  fx.drive = ctx.createGain();
  fx.conv = ctx.createConvolver();
  fx.wet = ctx.createGain();
  fx.dry = ctx.createGain();
  fx.sum = ctx.createGain();
  fx.master = ctx.createGain();
  fx.master.connect(ctx.destination);
  window.fwsynthFinal = fx.master;
  fx.nam = null; fx.namText = null; fx.irData = null;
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

function wire(s) {
  const { out } = fx;
  for (const n of [out, fx.drive, fx.nam, fx.conv, fx.wet, fx.dry, fx.sum]) {
    if (!n) continue;
    try { n === out ? [fx.drive, fx.conv, fx.dry, fx.sum, fx.master, fx.ctx.destination].forEach((t) => { try { out.disconnect(t); } catch {} }) : n.disconnect(); } catch {}
  }
  let src = out;
  if (s.namOn && fx.nam && fx.namText) {
    src.connect(fx.drive); fx.drive.connect(fx.nam); src = fx.nam;
  }
  if (s.irOn && fx.irBuf) {
    src.connect(fx.conv); fx.conv.connect(fx.wet); src.connect(fx.dry);
    fx.wet.connect(fx.sum); fx.dry.connect(fx.sum); src = fx.sum;
  }
  src.connect(fx.master);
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
      const prev = fx.state, structural = !prev || fx.out !== out || prev.namText !== s.namText || prev.irData !== s.irData || prev.namOn !== s.namOn || prev.irOn !== s.irOn;
      fx.state = s;
      if (structural) {
        await ensureNam(s.namOn ? s.namText : fx.namText);
        await ensureIr(s.irOn ? s.irData : fx.irData);
        fx.out = out;
        wire(s);
      }
      levels(s);
    }).catch((e) => { fx.error = String(e.message || e); });
    return wiring;
  },
  status: () => ({ nam: !!(fx.nam && fx.namText), namInfo: fx.namInfo, namError: fx.namError || null, ir: !!fx.irBuf, irError: fx.irError || null,
    irSeconds: fx.irBuf ? fx.irBuf.duration : 0, master: fx.master?.gain.value, rate: fx.ctx?.sampleRate, error: fx.error || null }),
};
