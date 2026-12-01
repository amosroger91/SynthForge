// Everything the assistant can see and do in SynthForge, as tools: one list, used by the in-app
// chat (any model) and by MCP clients (synthforge-mcp.cjs, through the app's loopback server).
// Each tool: { name, description, parameters (JSON Schema), run(args) -> result (JSON) }.
import { PEDALS, PEDAL_ORDER, defaults } from "../pedals.js";
import { ART } from "../pedal-art.js";
import { setOpen } from "../sections.js";

const $ = (s) => document.querySelector(s);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (test, ms = 15000) => { const end = Date.now() + ms; while (Date.now() < end) { try { if (test()) return true; } catch { /* navigating */ } await sleep(100); } return false; };
const lc = (s) => String(s ?? "").toLowerCase().trim();
const newId = () => "p" + Math.random().toString(36).slice(2, 8);
const fail = (msg) => { const e = new Error(msg); e.tool = true; throw e; };

// ---------------------------------------------------------------- what the app is (for "what is X?")
export const OVERVIEW = `SynthForge is a desktop synthesizer. Signal path: an instrument (the synth engine, or an audio input) -> pedals before the amp -> amp model -> cab IR -> pedals after the cab -> master volume -> speakers ("Hear on") and optionally a virtual recording cable ("Send to").
Engines (mode): "fm1" = Community firmwares: real firmwares for the FM-1 synth (from The Firmware Hub) running in an emulator, with their own little screen, buttons and encoders. "dx7" = a Yamaha DX7 emulation: 6-operator FM, 32 algorithms, patch banks (ROM1A etc.), every parameter editable.
Two chains: "synth" (the engine) and "aux" (an audio input such as a guitar on an interface). Each chain has its own amp, cab and pedals.
Amp = a Neural Amp Modeler (NAM) capture of a real amp; Cab = an impulse response (IR) of a speaker cabinet or room. Both come from the user's library (TONE3000 downloads or files). Drive = how hard the input hits the amp (dB); Mix = cab IR wet/dry.
Pedals (Tone.js effects): compressor, gate, overdrive, fuzz, bit crusher, auto-wah, auto-filter, chorus, phaser, tremolo, vibrato, delay, ping-pong delay, room reverb, hall reverb, EQ, pitch shift, stereo widener, limiter. Each has knobs in real units.
Performance presets save everything (engine, firmware or patch, both chains, pedals, controller map); setlists order presets for a gig; Live mode is a full-screen view for stage use.
Controls: every MIDI-bindable thing (firmware buttons and encoders, DX7 parameters, pedals, presets, master...). Any MIDI controller works; right-click a control to learn a binding.`;

const HELP = {
  pedals: () => PEDAL_ORDER.map((t) => `${t} (${PEDALS[t].name}, "${ART[t]?.model || ""}"): ` + PEDALS[t].knobs.map(([k, l, lo, hi, d, u]) => `${k}/${l} ${lo}..${hi}${u ? " " + u : ""} (default ${d})`).join(", ")).join("\n"),
  amp: () => "The amp is a NAM model (a neural capture of a real amp/pedal). Turn it on with set_amp, pick a model from list_tones. drive_db (-24..24) sets how hard the signal hits it: more drive = more distortion on high-gain captures. The cab is an IR (speaker cabinet or room). Without an amp model or IR in the library, they can't be turned on: the user loads them with Browse (TONE3000) or File… in the Amp & cab section.",
  dx7: () => "DX7: 6 operators (sine oscillators) combined by one of 32 algorithms. Carriers make sound, modulators change carriers' timbre. Per operator: volume/level 0-99 (output level), freqCoarse 0-31 (ratio; 0 = 0.5), freqFine 0-99, detune -7..7, rates[4] and levels[4] (the envelope: R1-R4 speeds 0-99, L1-L4 levels 0-99; L4 is the release level), velocitySens 0-7, pan -50..50, enabled. Voice: algorithm 1-32, feedback 0-7 (operator self-modulation: grit), lfoSpeed, lfoDelay, lfoPitchModDepth, lfoAmpModDepth (0-99), lfoWaveform 0-5, reverb 0-100, volume 0-100. Brighter = raise modulator levels; softer attack = lower R1 on carriers; longer release = lower R4.",
  firmware: () => "Community firmwares run the FM-1 hardware's firmware in an emulator. Each firmware is a different instrument with its own controls shown on its screen; use list_controls for its buttons (btn:...) and encoders (enc:...), use_control to press or turn them. Panel keys / Mono / knob step are in the Firmware section. Refresh (refresh_engine) restarts a stuck firmware.",
  presets: () => "Performance presets capture everything you hear. save_preset stores the current sound under a name; load_preset recalls one. Setlists (in the Performance section) put presets in song order.",
  controls: () => "Controls lists every MIDI-bindable target. Ids: btn:N (firmware button), enc:N (firmware encoder), pot, step:N:±1, p:<param> (DX7 parameter), sel:N / mute:N (DX7 operator), preset:±1, bank:±1, panic, revert, g:master g:drive g:mix g:amp g:cab g:aux g:live g:perf:±1, pb:<pedalId>:<param|on>. Knobs take 0-127.",
};

// ---------------------------------------------------------------- the tools
export function makeTools(api) {
  const { sound, perf } = api;
  const knob = (type, key) => {
    const k = PEDALS[type].knobs.find(([p, l]) => lc(p) === lc(key) || lc(l) === lc(key)) || (lc(key) === "mix" && PEDALS[type].knobs.find(([p]) => p === "wet"));
    if (!k) fail(`${PEDALS[type].name} has no "${key}" knob. Its knobs: ${PEDALS[type].knobs.map(([p, l]) => `${p} (${l})`).join(", ")}`);
    return k;
  };
  const setKnobs = (p, params = {}) => {
    if (typeof params === "string") { try { params = JSON.parse(params || "{}"); } catch { fail("knobs must be an object like {\"decay\": 6}"); } }
    for (const [key, v] of Object.entries(params || {})) {
      const [param, , lo, hi, , , o = {}] = knob(p.type, key);
      let x = Number(v); if (!Number.isFinite(x)) fail(`${key} must be a number`);
      // a 0..1 knob given as a percentage
      if (hi === 1 && lo === 0 && x > 1 && x <= 100) x /= 100;
      x = Math.min(hi, Math.max(lo, x)); if (o.step) x = Math.round(x / o.step) * o.step;
      p.params[param] = x;
    }
  };
  const pedalOut = (p, lane) => ({
    id: p.id, type: p.type, name: PEDALS[p.type].name, on: p.on, position: lane === "pre" ? "before_amp" : "after_cab",
    knobs: Object.fromEntries(PEDALS[p.type].knobs.map(([k, l, lo, hi, d, u]) => [k, { label: l, value: +(+(p.params[k] ?? d)).toFixed(4), min: lo, max: hi, unit: u || undefined }])),
  });
  const chainName = (c) => { const n = lc(c || sound.snapshot().edit); if (n !== "synth" && n !== "aux") fail('chain is "synth" or "aux"'); return n; };
  const lib = () => sound.library();
  const toneName = (kind, id) => lib()[kind].find((t) => t.id === id)?.name || null;
  async function edit(chain, f) {
    const s = sound.snapshot(), c = chainName(chain);
    const out = f(s.chains[c], s, c);
    await sound.restore(s);
    return out;
  }
  const findPedal = (s, id) => {
    for (const c of ["synth", "aux"]) for (const lane of ["pre", "post"]) {
      const i = s.chains[c].board[lane].findIndex((p) => p.id === id || lc(PEDALS[p.type].name) === lc(id) || p.type === lc(id));
      if (i >= 0) return { c, lane, i, p: s.chains[c].board[lane][i] };
    }
    fail(`No pedal "${id}" on the board. get_state lists the pedals and their ids.`);
  };
  const chainOut = (c) => ({
    amp: { on: !!c.namOn && !!c.nam, model: toneName("nam", c.nam), drive_db: c.drive },
    cab: { on: !!c.irOn && !!c.ir, ir: toneName("ir", c.ir), mix_percent: c.mix },
    pedals: [...c.board.pre.map((p) => pedalOut(p, "pre")), ...c.board.post.map((p) => pedalOut(p, "post"))],
  });
  const dx7 = () => { const w = api.frame.contentWindow?.fwsynthDx7; if (api.mode() !== "dx7" || !w) fail("The DX7 isn't running: set_mode dx7 first."); return w; };
  const voiceOut = (snap) => {
    const p = snap.params;
    return { bank: snap.bankName, patch: (p.name || "").trim(), preset_number: snap.preset + 1, algorithm: p.algorithm, feedback: p.feedback,
      lfoSpeed: p.lfoSpeed, lfoDelay: p.lfoDelay, lfoPitchModDepth: p.lfoPitchModDepth, lfoAmpModDepth: p.lfoAmpModDepth, lfoWaveform: p.lfoWaveform,
      reverb: snap.ui?.reverb, volume: snap.ui?.volume,
      operators: p.operators.map((o, i) => ({ op: i + 1, enabled: o.enabled, volume: o.volume, freqCoarse: o.freqCoarse, freqFine: o.freqFine, detune: o.detune,
        rates: o.rates, levels: o.levels, velocitySens: o.velocitySens, pan: o.pan, oscMode: o.oscMode })) };
  };
  const NOTE = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };
  const midi = (n) => {
    if (Number.isFinite(+n)) return Math.min(127, Math.max(0, Math.round(+n)));
    const m = /^([a-g])([#b]?)(-?\d)$/i.exec(String(n).trim()); if (!m) fail(`"${n}" isn't a note (use C4, F#3, Bb2 or a MIDI number)`);
    return (Number(m[3]) + 1) * 12 + NOTE[m[1].toLowerCase()] + (m[2] === "#" ? 1 : m[2] === "b" ? -1 : 0);
  };
  const S = (props, required = []) => ({ type: "object", properties: props, required, additionalProperties: false });
  const chainProp = { type: "string", enum: ["synth", "aux"], description: "which chain: synth (the engine, default: the one being edited) or aux (the audio input)" };
  const knobsProp = { type: "object", description: 'knob values in real units by param or label, e.g. {"decay": 6, "wet": 0.4} (0..1 knobs also take percentages). list_pedal_types gives each pedal\'s knobs and ranges.', additionalProperties: { type: "number" } };

  const tools = [
    { name: "get_state", description: "Everything about what's playing now: the engine (firmware or DX7 patch), master volume, both chains (amp, cab, every pedal with its id and knob values), the aux input, the loaded preset. Call this first to see what the user hears.",
      parameters: S({}),
      run: () => {
        const s = sound.snapshot(), cur = perf.list().find((p) => p.id === perf.current());
        const engine = api.mode() === "fm1" ? { mode: "fm1", firmware: $("#fwname").textContent, author: $("#fwby").textContent.replace(/^by /, ""), about: $("#fwabout").textContent }
          : { mode: "dx7", ...(api.frame.contentWindow?.fwsynthDx7?.snapshot() ? (({ operators, ...v }) => v)(voiceOut(api.frame.contentWindow.fwsynthDx7.snapshot())) : {}) };
        return { engine, master_percent: s.master, editing_chain: s.edit, synth_plays: s.aux.synthOn,
          aux_input: { on: s.aux.on, device: s.aux.device || $("#auxdev").selectedOptions[0]?.text || null, gain_db: s.aux.gain },
          chains: { synth: chainOut(s.chains.synth), aux: chainOut(s.chains.aux) }, preset: cur?.name || null };
      } },
    { name: "help", description: "Explains a part of SynthForge in detail: what it is, what its settings do. Topics: overview, pedals, amp, dx7, firmware, presets, controls.",
      parameters: S({ topic: { type: "string", enum: ["overview", "pedals", "amp", "dx7", "firmware", "presets", "controls"] } }, ["topic"]),
      run: ({ topic }) => ({ topic, text: topic === "overview" ? OVERVIEW : (HELP[topic] || (() => OVERVIEW))() }) },
    { name: "list_pedal_types", description: "Every pedal type that can go on the board, with its knobs (param name, label, range, unit, default).",
      parameters: S({}),
      run: () => PEDAL_ORDER.map((t) => ({ type: t, name: PEDALS[t].name, model: ART[t]?.model, tagline: ART[t]?.tag,
        knobs: PEDALS[t].knobs.map(([k, l, lo, hi, d, u]) => ({ param: k, label: l, min: lo, max: hi, default: d, unit: u || undefined })) })) },
    { name: "add_pedal", description: "Puts a pedal on the board, switched on. Before the amp is the usual place for dynamics, drive, fuzz, wah and filters; after the cab for modulation, delay and reverb. Returns the new pedal (with its id).",
      parameters: S({ type: { type: "string", enum: PEDAL_ORDER }, position: { type: "string", enum: ["before_amp", "after_cab"] }, index: { type: "integer", description: "0 = first in that row; default: last" },
        knobs: knobsProp, on: { type: "boolean" }, chain: chainProp }, ["type"]),
      run: ({ type, position, index, knobs, on, chain }) => {
        if (!PEDALS[type]) fail(`No pedal type "${type}". Types: ${PEDAL_ORDER.join(", ")}`);
        const lane = position === "before_amp" || (!position && /^(comp|gate|drive|fuzz|crush|wah|filter|eq|pitch)$/.test(type)) ? "pre" : "post";
        return edit(chain, (c) => {
          const p = { id: newId(), type, on: on ?? true, params: defaults(type) };
          setKnobs(p, knobs);
          const row = c.board[lane]; row.splice(index == null ? row.length : Math.max(0, Math.min(row.length, index)), 0, p);
          setOpen("board", true);
          return pedalOut(p, lane);
        });
      } },
    { name: "update_pedal", description: "Changes a pedal on the board: turn knobs (real units), switch it on/off, or move it. Identify it by id (from get_state) or, if there's only one of that kind, its type or name.",
      parameters: S({ id: { type: "string" }, knobs: knobsProp, on: { type: "boolean" }, position: { type: "string", enum: ["before_amp", "after_cab"] }, index: { type: "integer" } }, ["id"]),
      run: async ({ id, knobs, on, position, index }) => {
        const s = sound.snapshot(), f = findPedal(s, id);
        setKnobs(f.p, knobs);
        if (on != null) f.p.on = !!on;
        if (position || index != null) {
          const lane = position ? (position === "before_amp" ? "pre" : "post") : f.lane;
          s.chains[f.c].board[f.lane].splice(f.i, 1);
          const row = s.chains[f.c].board[lane]; row.splice(index == null ? row.length : Math.max(0, Math.min(row.length, index)), 0, f.p);
          f.lane = lane;
        }
        await sound.restore(s);
        return pedalOut(f.p, f.lane);
      } },
    { name: "remove_pedal", description: "Takes a pedal off the board (by id, or type/name when there's only one).",
      parameters: S({ id: { type: "string" } }, ["id"]),
      run: async ({ id }) => { const s = sound.snapshot(), f = findPedal(s, id); s.chains[f.c].board[f.lane].splice(f.i, 1); await sound.restore(s); return { removed: PEDALS[f.p.type].name }; } },
    { name: "clear_pedals", description: "Takes every pedal off one chain's board.",
      parameters: S({ chain: chainProp }),
      run: ({ chain }) => edit(chain, (c) => { const n = c.board.pre.length + c.board.post.length; c.board = { pre: [], post: [] }; return { removed: n }; }) },
    { name: "list_tones", description: "The amp models (NAM) and cab/room IRs in the user's library, for set_amp and set_cab.",
      parameters: S({}), run: () => lib() },
    { name: "set_amp", description: "The amp model: on/off, which model (name or id from list_tones), and drive in dB (-24..24).",
      parameters: S({ on: { type: "boolean" }, model: { type: "string" }, drive_db: { type: "number" }, chain: chainProp }),
      run: ({ on, model, drive_db, chain }) => edit(chain, (c) => {
        if (model) { const t = lib().nam.find((x) => x.id === model || lc(x.name).includes(lc(model))); if (!t) fail(`No amp model "${model}" in the library: ${lib().nam.map((x) => x.name).join(", ") || "(empty: the user adds them with Browse or File… in Amp & cab)"}`); c.nam = t.id; }
        if (on) { if (!c.nam && !lib().nam[0]) fail("There's no amp model in the library yet: the user loads one with Browse (TONE3000) or File… in the Amp & cab section."); c.nam ||= lib().nam[0].id; }
        if (on != null) c.namOn = !!on;
        if (drive_db != null) c.drive = Math.round(Math.min(24, Math.max(-24, +drive_db)));
        return chainOut(c).amp;
      }) },
    { name: "set_cab", description: "The cab / room IR: on/off, which IR (name or id from list_tones), and mix percent (0..100).",
      parameters: S({ on: { type: "boolean" }, ir: { type: "string" }, mix_percent: { type: "number" }, chain: chainProp }),
      run: ({ on, ir, mix_percent, chain }) => edit(chain, (c) => {
        if (ir) { const t = lib().ir.find((x) => x.id === ir || lc(x.name).includes(lc(ir))); if (!t) fail(`No IR "${ir}" in the library: ${lib().ir.map((x) => x.name).join(", ") || "(empty)"}`); c.ir = t.id; }
        if (on) { if (!c.ir && !lib().ir[0]) fail("There's no IR in the library yet: the user loads one with Browse (TONE3000) or File… in the Amp & cab section."); c.ir ||= lib().ir[0].id; }
        if (on != null) c.irOn = !!on;
        if (mix_percent != null) c.mix = Math.round(Math.min(100, Math.max(0, +mix_percent)));
        return chainOut(c).cab;
      }) },
    { name: "set_master", description: "Master volume, 0..150 percent (100 = unity).",
      parameters: S({ percent: { type: "number" } }, ["percent"]),
      run: async ({ percent }) => { const s = sound.snapshot(); s.master = Math.round(Math.min(150, Math.max(0, +percent))); await sound.restore(s); return { master_percent: s.master }; } },
    { name: "set_aux_input", description: "The audio input (e.g. a guitar on an audio interface) through its own chain: on/off, gain in dB (-24..24), and whether the synth plays too.",
      parameters: S({ on: { type: "boolean" }, gain_db: { type: "number" }, synth_plays: { type: "boolean" } }),
      run: async ({ on, gain_db, synth_plays }) => {
        const s = sound.snapshot();
        if (gain_db != null) s.aux.gain = Math.round(Math.min(24, Math.max(-24, +gain_db)));
        if (synth_plays != null) s.aux.synthOn = !!synth_plays;
        if (on != null) s.aux.on = !!on;
        await sound.restore(s);
        const a = sound.snapshot().aux; return { on: a.on, gain_db: a.gain, synth_plays: a.synthOn };
      } },
    { name: "set_mode", description: "Switch the engine: fm1 (Community firmwares) or dx7 (the DX7). Waits until it has started.",
      parameters: S({ mode: { type: "string", enum: ["fm1", "dx7"] } }, ["mode"]),
      run: async ({ mode }) => {
        if (api.mode() !== mode) { await api.setMode(mode); await until(() => mode === "dx7" ? !!api.frame.contentWindow?.fwsynthDx7?.snapshot() : $("#lcdnote").textContent === "", 25000); }
        return { mode: api.mode() };
      } },
    { name: "list_firmwares", description: "The Community firmwares that can be loaded (Community mode), with which one is running.",
      parameters: S({}),
      run: () => ({ running: $("#fwname").textContent, firmwares: [...$("#fw").options].map((o) => ({ id: o.value, name: o.text, group: o.parentElement.label || undefined })) }) },
    { name: "set_firmware", description: "Loads a Community firmware by name or id (switches to Community mode if needed). Waits until it's running.",
      parameters: S({ firmware: { type: "string" } }, ["firmware"]),
      run: async ({ firmware }) => {
        if (api.mode() !== "fm1") { await api.setMode("fm1"); await until(() => $("#fw").options.length > 1, 25000); }
        const opts = [...$("#fw").options], o = opts.find((x) => x.value === firmware) || opts.find((x) => lc(x.text) === lc(firmware)) || opts.find((x) => lc(x.text).includes(lc(firmware)));
        if (!o) fail(`No firmware "${firmware}". list_firmwares shows them.`);
        if ($("#fw").value !== o.value) { $("#fw").value = o.value; $("#fw").dispatchEvent(new Event("change")); await sleep(300); await until(() => $("#lcdnote").textContent === "", 25000); }
        return { running: $("#fwname").textContent, author: $("#fwby").textContent, about: $("#fwabout").textContent };
      } },
    { name: "list_dx7_patches", description: "The DX7's banks and the 32 patches in each (DX7 mode).",
      parameters: S({ bank: { type: "string", description: "a bank name or number; default: all" } }),
      run: ({ bank }) => { const all = dx7().list(); return bank == null ? all : all.filter((b) => String(b.bank) === String(bank) || lc(b.name) === lc(bank)); } },
    { name: "load_dx7_patch", description: "Loads a DX7 patch: by name (searched in every bank) or by bank + number (1-32).",
      parameters: S({ name: { type: "string" }, bank: { type: "string" }, number: { type: "integer" } }),
      run: ({ name, bank, number }) => {
        const w = dx7(), all = w.list();
        let b = bank != null ? all.find((x) => String(x.bank) === String(bank) || lc(x.name) === lc(bank)) : null;
        if (bank != null && !b) fail(`No bank "${bank}": ${all.map((x) => x.name).join(", ")}`);
        let p = number != null ? number - 1 : -1;
        if (name) for (const x of b ? [b] : all) { const i = x.presets.findIndex((n) => lc(n).includes(lc(name))); if (i >= 0) { b = x; p = i; break; } }
        if (!b || p < 0) fail(name ? `No patch named like "${name}".` : "Give a name, or a bank and number.");
        return voiceOut(w.pick(b.bank, p));
      } },
    { name: "get_dx7_voice", description: "Every parameter of the DX7 patch playing now: algorithm, feedback, LFO, reverb, volume, and each of the 6 operators (level, frequency ratio, detune, envelope rates and levels, velocity, pan).",
      parameters: S({}), run: () => voiceOut(dx7().snapshot()) },
    { name: "set_dx7_voice", description: "Edits the DX7 patch playing now. Give only what changes. Voice: algorithm 1-32, feedback 0-7, lfoSpeed/lfoDelay/lfoPitchModDepth/lfoAmpModDepth 0-99, lfoWaveform 0-5, reverb 0-100, volume 0-100. Operators: a list of {op: 1-6, enabled, volume 0-99, freqCoarse 0-31, freqFine 0-99, detune -7..7, rates [4×0-99], levels [4×0-99], velocitySens 0-7, pan -50..50}.",
      parameters: S({ algorithm: { type: "integer" }, feedback: { type: "integer" }, lfoSpeed: { type: "integer" }, lfoDelay: { type: "integer" }, lfoPitchModDepth: { type: "integer" },
        lfoAmpModDepth: { type: "integer" }, lfoWaveform: { type: "integer" }, reverb: { type: "number" }, volume: { type: "number" },
        operators: { type: "array", items: { type: "object", properties: { op: { type: "integer" }, enabled: { type: "boolean" }, volume: { type: "integer" }, freqCoarse: { type: "integer" }, freqFine: { type: "integer" },
          detune: { type: "integer" }, rates: { type: "array", items: { type: "integer" } }, levels: { type: "array", items: { type: "integer" } }, velocitySens: { type: "integer" }, pan: { type: "integer" } }, required: ["op"] } } }),
      run: (a) => {
        const w = dx7(), snap = w.snapshot(), p = snap.params;
        const clamp = (v, lo, hi) => Math.round(Math.min(hi, Math.max(lo, +v)));
        const V = { algorithm: [1, 32], feedback: [0, 7], lfoSpeed: [0, 99], lfoDelay: [0, 99], lfoPitchModDepth: [0, 99], lfoAmpModDepth: [0, 99], lfoWaveform: [0, 5] };
        for (const [k, [lo, hi]] of Object.entries(V)) if (a[k] != null) p[k] = clamp(a[k], lo, hi);
        snap.ui = { ...(snap.ui || {}) };
        for (const k of ["reverb", "volume"]) if (a[k] != null) snap.ui[k] = clamp(a[k], 0, 100);
        const O = { volume: [0, 99], freqCoarse: [0, 31], freqFine: [0, 99], detune: [-7, 7], velocitySens: [0, 7], pan: [-50, 50] };
        for (const o of a.operators || []) {
          const t = p.operators[clamp(o.op, 1, 6) - 1];
          for (const [k, [lo, hi]] of Object.entries(O)) if (o[k] != null) t[k] = clamp(o[k], lo, hi);
          if (o.enabled != null) t.enabled = !!o.enabled;
          for (const k of ["rates", "levels"]) if (Array.isArray(o[k])) o[k].slice(0, 4).forEach((v, i) => { if (v != null) t[k][i] = clamp(v, 0, 99); });
        }
        w.restore(snap);
        return voiceOut(w.snapshot());
      } },
    { name: "list_controls", description: "Every control in the Controls section for the current mode (firmware buttons and encoders, DX7 parameters, pedals, presets, master...): id, label, knob or button, and its MIDI binding.",
      parameters: S({}), run: () => api.menu() },
    { name: "use_control", description: "Presses a button or turns a knob as a MIDI controller would (ids from list_controls). Buttons: a press. Knobs: value 0-127. Firmware encoders (enc:N) turn by steps: use step:N:1 / step:N:-1 to nudge, repeated `times`.",
      parameters: S({ id: { type: "string" }, value: { type: "number" }, times: { type: "integer" } }, ["id"]),
      run: async ({ id, value, times }) => {
        const item = api.menu().find((m) => m.id === id); if (!item) fail(`No control "${id}" in this mode. list_controls shows them.`);
        for (let i = 0; i < Math.min(64, times || 1); i++) {
          if (item.type === "knob") api.run({ target: id, value: Math.min(127, Math.max(0, Math.round(value ?? 64))) });
          else { api.run({ target: id, down: true, momentary: true }); await sleep(120); }
        }
        return { done: item.label };
      } },
    { name: "play_notes", description: "Plays notes on the synth so you (and the user) can hear a sound: a chord, or a sequence. Notes as names (C4, F#3, Bb2) or MIDI numbers.",
      parameters: S({ notes: { type: "array", items: { type: "string" }, description: "note names (C4, F#3, Bb2) or MIDI numbers as text (\"60\")" }, together: { type: "boolean", description: "true: a chord (default); false: one after another" },
        duration_ms: { type: "integer", description: "how long each note (or the chord) holds, default 700" }, velocity: { type: "integer", description: "1-127, default 96" } }, ["notes"]),
      run: async ({ notes, together = true, duration_ms = 700, velocity = 96 }) => {
        const ns = notes.slice(0, 16).map(midi), dur = Math.min(8000, Math.max(50, duration_ms)), vel = Math.min(127, Math.max(1, velocity));
        const on = (n) => api.handle([0x90, n, vel], "Assistant"), off = (n) => api.handle([0x80, n, 0], "Assistant");
        if (together) { ns.forEach(on); await sleep(dur); ns.forEach(off); }
        else for (const n of ns) { on(n); await sleep(dur); off(n); await sleep(40); }
        return { played: ns };
      } },
    { name: "list_presets", description: "The saved performance presets, and which is loaded.",
      parameters: S({}), run: () => ({ current: perf.list().find((p) => p.id === perf.current())?.name || null, presets: perf.list().map((p) => p.name) }) },
    { name: "load_preset", description: "Loads a performance preset by name (everything: engine, sound, pedals, controls).",
      parameters: S({ name: { type: "string" } }, ["name"]),
      run: async ({ name }) => {
        const p = perf.list().find((x) => lc(x.name) === lc(name)) || perf.list().find((x) => lc(x.name).includes(lc(name)));
        if (!p) fail(`No preset "${name}": ${perf.list().map((x) => x.name).join(", ") || "none saved yet"}`);
        await perf.load(p.id, "from the assistant"); return { loaded: p.name };
      } },
    { name: "save_preset", description: "Saves everything you hear now as a performance preset (a new one, or over the one with that name).",
      parameters: S({ name: { type: "string" } }, ["name"]),
      run: ({ name }) => { if (!lc(name)) fail("Give the preset a name."); return { saved: perf.saveAs(name).name }; } },
    { name: "notes_off", description: "Releases every note and the sustain pedal (stops stuck notes).",
      parameters: S({}), run: () => { api.allNotesOff(); return { done: true }; } },
    { name: "refresh_engine", description: "Restarts the engine: for a stuck firmware (the same firmware comes back) or a DX7 that stopped (its edits are kept).",
      parameters: S({}), run: async () => { await api.refresh(); return { done: true, mode: api.mode() }; } },
    { name: "show_section", description: "Opens or folds a section of the app's window so the user sees it: performance, firmware, engine (the DX7 editor), amp (Amp & cab), board (Pedalboard), controls.",
      parameters: S({ section: { type: "string", enum: ["perf", "fw", "engine", "amp", "board", "controls"] }, open: { type: "boolean" } }, ["section"]),
      run: ({ section, open = true }) => { setOpen(section, open, { reveal: open }); return { section, open }; } },
  ];
  const byName = new Map(tools.map((t) => [t.name, t]));
  return {
    list: tools,
    schemas: () => tools.map(({ name, description, parameters }) => ({ name, description, parameters })),
    async call(name, args = {}) {
      const t = byName.get(name);
      if (!t) return { error: `No tool "${name}".` };
      try { return { ok: true, result: (await t.run(args || {})) ?? { done: true } }; }
      catch (e) { return { error: e.tool ? e.message : `${name} failed: ${e.message || e}` }; }
    },
  };
}
