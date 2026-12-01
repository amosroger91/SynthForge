// Everything the assistant can see and do in SynthForge, as tools: one list, used by the in-app
// chat (any model) and by MCP clients (synthforge-mcp.cjs, through the app's loopback server).
// Each tool: { name, description, parameters (JSON Schema), run(args) -> result (JSON) }.
import { PEDALS, PEDAL_ORDER, defaults } from "../pedals.js";
import { ART } from "../pedal-art.js";
import { setOpen, isOpen } from "../sections.js";
import * as theory from "./theory.js";
import { GUIDE, findInGuide, whereOf } from "./guide.js";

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
Amp = a Neural Amp Modeler (NAM) capture of a real amp; Cab = an impulse response (IR) of a speaker cabinet or room. Both come from the user's library (TONE3000 downloads or files), and the assistant can search TONE3000's catalog of community captures (search_tone3000) and load one (load_tone3000). Drive = how hard the input hits the amp (dB); Mix = cab IR wet/dry.
Pedals (Tone.js effects): compressor, gate, overdrive, fuzz, bit crusher, auto-wah, auto-filter, chorus, phaser, tremolo, vibrato, delay, ping-pong delay, room reverb, hall reverb, EQ, pitch shift, stereo widener, limiter. Each has knobs in real units.
Saved sounds (presets) keep everything (engine, firmware or patch, both chains, pedals, controller map): the assistant saves and recalls them (save_preset, load_preset). Live mode is a full-screen view for stage use that steps through them.
Controls: every MIDI-bindable thing (firmware buttons and encoders, DX7 parameters, pedals, presets, master...). Any MIDI controller works; right-click a control to learn a binding.`;

const HELP = {
  pedals: () => PEDAL_ORDER.map((t) => `${t} (${PEDALS[t].name}, "${ART[t]?.model || ""}"): ` + PEDALS[t].knobs.map(([k, l, lo, hi, d, u]) => `${k}/${l} ${lo}..${hi}${u ? " " + u : ""} (default ${d})`).join(", ")).join("\n"),
  amp: () => "The amp is a NAM model (a neural capture of a real amp/pedal). Turn it on with set_amp, pick a model from list_tones. drive_db (-24..24) sets how hard the signal hits it: more drive = more distortion on high-gain captures. The cab is an IR (speaker cabinet or room). When the user describes an amp, pedal capture or cab (\"a Fender Twin\", \"a cranked Marshall\", \"a 4x12 Mesa cab\"), don't settle for whatever is in the library: search TONE3000 with search_tone3000 (kind amp / full_rig / pedal / cab; query = make, model and character, e.g. \"Marshall JCM800\") and load the best match with load_tone3000, which downloads it into the library and switches it on. Prefer captures whose title or makes match, with many downloads. Use a library tone only when it already matches what they asked for. Users can also load files with File… or pick a tone themselves with Browse.",
  dx7: () => "DX7: 6 operators (sine oscillators) combined by one of 32 algorithms. Carriers make sound, modulators change carriers' timbre. Per operator: volume/level 0-99 (output level), freqCoarse 0-31 (ratio; 0 = 0.5), freqFine 0-99, detune -7..7, rates[4] and levels[4] (the envelope: R1-R4 speeds 0-99, L1-L4 levels 0-99; L4 is the release level), velocitySens 0-7, pan -50..50, enabled. Voice: algorithm 1-32, feedback 0-7 (operator self-modulation: grit), lfoSpeed, lfoDelay, lfoPitchModDepth, lfoAmpModDepth (0-99), lfoWaveform 0-5, reverb 0-100, volume 0-100. Brighter = raise modulator levels; softer attack = lower R1 on carriers; longer release = lower R4.",
  firmware: () => "Community firmwares run the FM-1 hardware's firmware in an emulator. Each firmware is a different instrument with its own controls shown on its screen. When the user describes an instrument or a sound a firmware could give (\"a granular pad\", \"a drum machine\", \"acid bass\"), search_firmwares finds the best matches and set_firmware loads one; use list_controls for its buttons (btn:...) and encoders (enc:...), use_control to press or turn them. Panel keys / Mono / knob step are in the Firmware section. Refresh (refresh_engine) restarts a stuck firmware.",
  theory: () => theory.PRIMER + "\nCommon progressions: " + theory.PROGRESSIONS.map(([n, p]) => `${n}: ${p}`).join("; ") + ". The music_theory tool works any of these out exactly (chord notes, scales, a key's chords, a progression in any key, intervals, naming notes).",
  layout: () => GUIDE.map(([, path, name, what]) => `${[...path, name].join(" › ")}: ${what}`).join("\n"),
  presets: () => "Presets (saved sounds) capture everything you hear. save_preset stores the current sound under a name; load_preset recalls one; list_presets shows them. Live mode steps through them on stage.",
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
  // TONE3000 calls (main process): the first one may need the user to sign in, once (it's kept)
  async function t3k(f) {
    const n = window.fwsynthNative;
    if (!n?.t3kSearch) fail("TONE3000 needs the SynthForge desktop app.");
    let r = await f(n);
    if (r.error === "signin") {
      api.say("Sign in to TONE3000 in the window that opened, so the assistant can search and download tones…");
      const s = await n.t3kSignIn();
      if (!s.ok) fail(s.error === "cancelled" ? "The TONE3000 sign-in window was closed. The user needs to sign in once (a free account) before tones can be searched and loaded; ask them to try again."
        : "TONE3000 sign-in: " + s.error);
      r = await f(n);
    }
    if (r.error === "nokey") fail("TONE3000 isn't set up in this app yet: the user adds their TONE3000 key (the publishable key from tone3000.com/api) in Setup › 🔑 TONE3000 key.");
    if (!r.ok) fail(r.error === "signin" ? "TONE3000 didn't accept the sign-in: ask the user to try again." : r.error);
    return r;
  }
  // what an element shows now (its value, on/off, hidden), for what_is / describe_ui
  function stateOf(sel) {
    const e = sel && document.querySelector(sel); if (!e) return undefined;
    if (!e.offsetParent && !(e instanceof HTMLDialogElement) && e.id !== "live") return "not shown now" + (e.closest(".fm1only") ? " (Community mode only)" : e.closest(".dx7only") ? " (DX7 mode only)" : "");
    if (e instanceof HTMLDialogElement) return e.open ? "open" : "closed";
    if (e.matches("select")) return e.selectedOptions[0]?.text;
    if (e.matches("input[type=checkbox]")) return e.checked ? "on" : "off";
    if (e.matches("input")) return e.value + (e.nextElementSibling?.matches("output") ? " (" + e.nextElementSibling.value + ")" : "");
    if (e.hasAttribute("aria-pressed")) return e.getAttribute("aria-pressed") === "true" ? "on" : "off";
    if (e.matches(".sec")) return isOpen(e.dataset.sec) ? "open" : "folded";
    const p = e.querySelector("[aria-pressed]"); if (p) return (p.textContent.trim() + " " + (p.getAttribute("aria-pressed") === "true" ? "on" : "off"));
    return undefined;
  }
  function onPage(q) {
    const want = lc(q).split(/[^a-z0-9#+]+/).filter((w) => w.length > 1); if (!want.length) return [];
    const docs = [document, api.frame.contentDocument].filter(Boolean), out = [];
    for (const d of docs) for (const e of d.querySelectorAll("button, select, input, label, [title], h2, h4, .sectitle, .pedal .name, canvas")) {
      const label = (e.getAttribute("aria-label") || e.textContent || "").replace(/\s+/g, " ").trim().slice(0, 60), tip = e.getAttribute("title") || "";
      const hay = lc(label + " " + tip); const n = want.filter((w) => hay.includes(w)).length;
      if (n && n >= Math.ceil(want.length / 2) && (label || tip)) out.push({ n, label: label || tip, tip: tip || undefined,
        where: d === document ? (e.closest(".sec")?.querySelector(".sectitle")?.textContent || (e.closest("dialog") ? "Setup dialog" : e.closest("header.app-header") ? "Header" : e.closest("#kbd") ? "Keyboard" : e.closest("#side") ? "Right side" : "window")) : "DX7 voice editor",
        shown: !!e.offsetParent });
    }
    return out.sort((a, b) => b.n - a.n || b.shown - a.shown).filter((x, i, a) => a.findIndex((y) => y.label === x.label) === i).map(({ n, ...x }) => x);
  }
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
  const held = new Set(); // keys held down by hold_notes
  // how many notes the engine plays at once: a mono firmware sent a chord sounds one note, and
  // neither the user nor an MCP client would know, so that's an error unless forced
  const voicesNow = () => api.voices?.() || { limit: Infinity, label: "unknown", from: null };
  function checkVoices(n, force) {
    const v = voicesNow();
    if (n > v.limit && !force) {
      const why = v.from === "you" ? " (the user marked it mono with the Mono button)" : v.from === "measured" ? " (SynthForge heard it play)" : v.from === "catalog" ? " (its description says so)" : "";
      fail(`${$("#fwname").textContent} plays ${v.limit === 1 ? "one note at a time (MONO)" : "up to " + v.limit + " notes at once"}${why}, so ${n} notes at once would only sound ${v.limit === 1 ? "one" : v.limit}. `
        + "Play them one after another instead (play_notes with together: false, or a melody or arpeggio in play_sequence), load a polyphonic firmware (search_firmwares) or use the DX7. To play them anyway, pass force: true.");
    }
    return n > 1 && v.label === "VOICES ?" ? { voices: "unknown: SynthForge hasn't heard this firmware play several notes yet. If only one note sounds, it's mono (the Mono button marks it)." } : { voices: v.label };
  }
  const forceProp = { type: "boolean", description: "play even if the firmware can't sound that many notes at once" };
  // the Community firmware catalog (names, authors, what each one is), and finding one by words
  let fwCat = null;
  const catalog = async () => (fwCat ||= fetch("fm1/firmwares.json").then((r) => r.json()).then((j) => j.firmwares || []).catch(() => { fwCat = null; fail("The firmware catalog couldn't be read."); }));
  const STOP = new Set(["a", "an", "the", "and", "or", "of", "for", "with", "to", "in", "on", "me", "i", "want", "some", "something", "like", "sound", "sounds", "firmware", "synth", "please", "load", "give", "that", "is", "it", "my"]);
  const terms = (s) => lc(s).split(/[^a-z0-9#]+/).filter((w) => w && !STOP.has(w));
  function rankFirmwares(all, query, strict) {
    const want = terms(query); if (!want.length) return [];
    return all.map((f) => {
      const name = lc(f.name + " " + f.id), by = lc(f.author), about = lc(f.about);
      let score = 0, hits = 0;
      for (const w of want) {
        const s = (name.includes(w) ? 4 : 0) + (by.includes(w) ? 3 : 0) + (new RegExp("\\b" + w.replace(/[#]/g, "\\$&")).test(about) ? 1 : 0);
        score += s; if (s) hits++;
      }
      return { f, score: score + hits * 2, hits };
    }).filter((x) => x.hits && (!strict || x.hits >= Math.ceil(want.length / 2))).sort((a, b) => b.score - a.score);
  }
  const fwOut = (f) => ({ id: f.id, name: f.name, version: f.version || undefined, author: f.author, about: (f.about || "").slice(0, 300), license: f.license, needs_your_own_file: f.byo || undefined });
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
        const engine = api.mode() === "fm1" ? { mode: "fm1", firmware: $("#fwname").textContent, author: $("#fwby").textContent.replace(/^by /, ""), about: $("#fwabout").textContent, voices: voicesNow().label }
          : { mode: "dx7", voices: "POLY · 16", ...(api.frame.contentWindow?.fwsynthDx7?.snapshot() ? (({ operators, ...v }) => v)(voiceOut(api.frame.contentWindow.fwsynthDx7.snapshot())) : {}) };
        return { engine, master_percent: s.master, editing_chain: s.edit, synth_plays: s.aux.synthOn,
          aux_input: { on: s.aux.on, device: s.aux.device || $("#auxdev").selectedOptions[0]?.text || null, gain_db: s.aux.gain },
          chains: { synth: chainOut(s.chains.synth), aux: chainOut(s.chains.aux) }, preset: cur?.name || null };
      } },
    { name: "help", description: "Explains a part of SynthForge in detail: what it is, what its settings do. Topics: overview, layout (every part of the window and its menus), pedals, amp, dx7, firmware, presets, controls, theory (a music theory primer and common progressions). For one control or area, what_is is quicker.",
      parameters: S({ topic: { type: "string", enum: ["overview", "layout", "pedals", "amp", "dx7", "firmware", "presets", "controls", "theory"] } }, ["topic"]),
      run: ({ topic }) => ({ topic, text: topic === "overview" ? OVERVIEW : (HELP[topic] || (() => OVERVIEW))() }) },
    { name: "what_is", description: "Answers \"what is this / what does it do / where is it\" about any part of SynthForge's window: a button, knob, menu, section, dialog or word on screen (\"the little screen\", \"Send to\", \"the SUS light\", \"Knob step\"). Returns where it is in the layout, what it does and its current state.",
      parameters: S({ thing: { type: "string", description: "the thing the user asks about, in their words" } }, ["thing"]),
      run: ({ thing }) => {
        const hits = findInGuide(thing).map((h) => ({ name: h.name, where: h.where, what: h.what, now: stateOf(h.sel) }));
        // and anything on the page with that label or tooltip (also new or dynamic controls: pedals, the Controls menu)
        const seen = new Set(hits.map((h) => lc(h.name)));
        const live = onPage(thing).filter((x) => !seen.has(lc(x.label))).slice(0, 4);
        if (!hits.length && !live.length) return { found: false, note: "Nothing by that name: describe_ui shows the whole layout." };
        return { found: true, matches: hits, on_screen: live.length ? live : undefined };
      } },
    { name: "describe_ui", description: "The layout of SynthForge's window as the user sees it now: the header, each section (open or folded, its summary), the right side, the keyboard, the dialogs and menus, with what each part is for. area narrows it (header, firmware, dx7, amp, board, controls, keyboard, setup, live, assistant).",
      parameters: S({ area: { type: "string" } }),
      run: ({ area }) => {
        const a = lc(area);
        const pick = GUIDE.filter(([id, path, name, , aliases]) => !a || [id, name, ...path, ...aliases].some((x) => lc(x).includes(a)));
        const sections = [...document.querySelectorAll("#deck .sec")].filter((x) => x.offsetParent).map((x) => ({ id: x.dataset.sec, title: x.querySelector(".sectitle")?.textContent,
          open: isOpen(x.dataset.sec), summary: x.querySelector(".secsum")?.textContent || undefined }));
        return { mode: api.mode() === "fm1" ? "Community (firmware)" : "DX7", assistant_open: !$("#agent").hidden,
          sections_shown_now: sections, setup_open: !!$("#settingsdlg")?.open, live_mode: !$("#live")?.hidden,
          controls_groups: a && !"controls".includes(a) ? undefined : [...new Set((api.menu?.() || []).map((m) => m.group))],
          parts: (pick.length ? pick : GUIDE).map(([, path, name, what, , sel]) => ({ where: whereOf(path), name, what, now: stateOf(sel) })) };
      } },
    { name: "music_theory", description: "Exact music theory answers: chord (notes of a chord symbol like Am7, F#m7b5, Bbmaj7/D), scale (a key's notes, any mode), key_chords (the triads and sevenths of a key with roman numerals), progression (roman numerals like \"I-V-vi-IV\" or \"ii7 V7 Imaj7\" in a key, as chords and notes), progressions (common progressions by style), interval (between two notes), name (the chord some notes make), transpose. Use it instead of working notes out yourself; play_sequence can play the result.",
      parameters: S({ op: { type: "string", enum: ["chord", "scale", "key_chords", "progression", "progressions", "interval", "name", "transpose"] },
        chord: { type: "string", description: "for chord: a symbol, e.g. Am7" }, key: { type: "string", description: "the key for scale, key_chords, progression: a tonic and optionally its mode (\"C\", \"E minor\", \"Em\", \"F# dorian\")" },
        mode: { type: "string", description: "major, minor, dorian, phrygian, lydian, mixolydian, locrian, harmonic minor, melodic minor, major/minor pentatonic, blues, whole tone..." },
        numerals: { type: "string", description: "for progression, e.g. \"I-V-vi-IV\"" }, notes: { type: "array", items: { type: "string" }, description: "for interval (2 notes), name, transpose" },
        semitones: { type: "integer", description: "for transpose" }, octave: { type: "integer", description: "the octave chords are voiced from (default 4 for chord, 3 for progression)" } }, ["op"]),
      run: ({ op, chord, key, mode, numerals, notes = [], semitones = 0, octave }) => {
        try {
          if (op === "chord") return theory.chord(chord || key, octave ?? 4);
          const k = theory.parseKey(key, mode), named = `${k.tonic} ${k.mode}`;
          if (op === "scale") return theory.scale(k.tonic, k.mode);
          if (op === "key_chords") return { key: named, chords: theory.keyChords(k.tonic, k.mode), note: !mode && !/[a-z]{2}|m$/i.test(String(key).trim().slice(1)) ? "major: no mode was given (pass mode \"minor\" or key \"E minor\" for a minor key)" : undefined };
          if (op === "progression") return { key: named, chords: theory.progression(numerals || (/minor|aeolian|dorian|phrygian/.test(k.mode) ? "i-iv-v-i" : "I-V-vi-IV"), k.tonic, octave ?? 3) };
          if (op === "progressions") return theory.PROGRESSIONS.map(([style, p]) => ({ style, numerals: p }));
          if (op === "interval") return theory.interval(notes[0], notes[1]);
          if (op === "name") return theory.name(notes);
          if (op === "transpose") return { notes: theory.transpose(notes, semitones) };
        } catch (e) { fail(e.message); }
        fail("op is one of chord, scale, key_chords, progression, progressions, interval, name, transpose");
      } },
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
        if (model) { const t = lib().nam.find((x) => x.id === model || lc(x.name).includes(lc(model))); if (!t) fail(`No amp model "${model}" in the library: ${lib().nam.map((x) => x.name).join(", ") || "(empty)"}. To get one, search TONE3000 (search_tone3000) and load it (load_tone3000).`); c.nam = t.id; }
        if (on) { if (!c.nam && !lib().nam[0]) fail("There's no amp model in the library yet: search TONE3000 (search_tone3000) and load one (load_tone3000)."); c.nam ||= lib().nam[0].id; }
        if (on != null) c.namOn = !!on;
        if (drive_db != null) c.drive = Math.round(Math.min(24, Math.max(-24, +drive_db)));
        return chainOut(c).amp;
      }) },
    { name: "set_cab", description: "The cab / room IR: on/off, which IR (name or id from list_tones), and mix percent (0..100).",
      parameters: S({ on: { type: "boolean" }, ir: { type: "string" }, mix_percent: { type: "number" }, chain: chainProp }),
      run: ({ on, ir, mix_percent, chain }) => edit(chain, (c) => {
        if (ir) { const t = lib().ir.find((x) => x.id === ir || lc(x.name).includes(lc(ir))); if (!t) fail(`No IR "${ir}" in the library: ${lib().ir.map((x) => x.name).join(", ") || "(empty)"}. To get one, search TONE3000 (search_tone3000, kind cab) and load it (load_tone3000).`); c.ir = t.id; }
        if (on) { if (!c.ir && !lib().ir[0]) fail("There's no IR in the library yet: search TONE3000 (search_tone3000, kind cab) and load one (load_tone3000)."); c.ir ||= lib().ir[0].id; }
        if (on != null) c.irOn = !!on;
        if (mix_percent != null) c.mix = Math.round(Math.min(100, Math.max(0, +mix_percent)));
        return chainOut(c).cab;
      }) },
    { name: "search_tone3000", description: "Searches TONE3000's catalog of community amp, pedal and full-rig captures (NAM) and cab/room IRs. Use it when the user describes gear or a sound they want from an amp or cab; then load_tone3000 the best match. The first use may ask the user to sign in to TONE3000 once.",
      parameters: S({ query: { type: "string", description: "make, model and character, e.g. \"Fender Deluxe Reverb clean\", \"Mesa 4x12 V30\"" },
        kind: { type: "string", enum: ["amp", "full_rig", "pedal", "cab", "any"], description: "amp = amp head capture; full_rig = amp with its cab; pedal = a drive/fuzz pedal capture; cab = a cabinet or room IR" },
        sort: { type: "string", enum: ["best-match", "downloads-all-time", "trending", "newest"] }, limit: { type: "number", description: "1..25, default 8" } }, ["query"]),
      run: async ({ query, kind = "amp", sort, limit }) => {
        const k = lc(kind).replace(/[\s-]/g, "_");
        const o = { query, sort, limit: limit || 8, format: k === "cab" ? "ir" : "nam",
          gears: { amp: ["amp"], full_rig: ["amp-cab"], pedal: ["pedal"], cab: [], any: [] }[k] ?? ["amp"] };
        const r = await t3k((n) => n.t3kSearch(o));
        if (!r.tones.length) return { total: 0, tones: [], note: "Nothing found: try fewer or different words (just the make and model), or another kind." };
        api.onTones?.(r.tones, query);
        return { total: r.total, tones: r.tones.map((t) => ({ tone_id: t.id, title: t.title, gear: t.gear, format: t.format, by: t.by, makes: t.makes, tags: t.tags.slice(0, 6),
          downloads: t.downloads, favorites: t.favorites, models: t.models, description: t.description || undefined })) };
      } },
    { name: "load_tone3000", description: "Downloads a tone from TONE3000 (tone_id from search_tone3000) into the library and switches it on: a NAM capture becomes the amp, an IR the cab. A tone can hold several models (gain settings, mic positions...): pick one with model, else the first full-size one is used; the result lists the others.",
      parameters: S({ tone_id: { type: "number" }, model: { type: "string", description: "part of a model's name, from other_models" }, chain: chainProp }, ["tone_id"]),
      run: async ({ tone_id, model, chain }) => {
        const r = await t3k((n) => n.t3kModels(tone_id));
        const { tone, models } = r, kind = tone.format === "ir" ? "ir" : "nam";
        if (!models.length) fail(`"${tone.title}" has no ${kind === "nam" ? "NAM models" : "IRs"} SynthForge can play: pick another tone.`);
        // a model by its words ("sm57 cap edge", "JCM800 2203 Modified"), else the first full-size one
        const words = (s) => lc(s).split(/[^a-z0-9#]+/).filter(Boolean);
        const few = (list) => list.slice(0, 25).map((x) => x.name).join(", ") + (list.length > 25 ? ` … and ${list.length - 25} more` : "");
        let m = null;
        if (model) {
          const want = words(model);
          const scored = models.map((x) => { const have = new Set(words(x.name)); return { x, n: want.filter((w) => have.has(w) || [...have].some((h) => h.includes(w))).length }; });
          const best = Math.max(...scored.map((s) => s.n));
          if (best < Math.ceil(want.length / 2)) fail(`"${tone.title}" has no model like "${model}". Its models: ${few(models)}`);
          m = scored.find((s) => s.n === best).x;
        }
        m ||= models.find((x) => x.size === "standard") || models[0];
        const id = "t3k:" + m.id;
        if (!lib()[kind].some((t) => t.id === id)) {
          api.say(`Downloading ${m.name} from TONE3000…`);
          const d = await window.fwsynthNative.t3kDownload(m.url);
          if (!d.ok) fail("TONE3000: " + d.error);
          const data = kind === "nam" ? new TextDecoder().decode(d.data) : d.data.buffer.slice(d.data.byteOffset, d.data.byteOffset + d.data.byteLength);
          const name = models.length > 1 && m.name !== tone.title ? `${tone.title} · ${m.name}` : tone.title;
          const meta = { title: tone.title, user: tone.by, avatar: tone.avatar, image: tone.image, license: tone.license, gear: tone.gear, url: tone.url, toneId: tone.id };
          await sound.importTone({ id, kind, name, data, meta });
        }
        const out = await edit(chain, (c) => { c[kind] = id; c[kind + "On"] = true; return chainOut(c); });
        api.onTones?.([tone], null, true);
        api.say(`${kind === "nam" ? "Amp model" : "IR"} from TONE3000: ${toneName(kind, id)} by ${tone.by}`);
        return { loaded: toneName(kind, id), as: kind === "nam" ? "amp" : "cab", by: tone.by, license: tone.license, url: tone.url,
          [kind === "nam" ? "amp" : "cab"]: kind === "nam" ? out.amp : out.cab, other_models: few(models.filter((x) => x !== m)) };
      } },
    { name: "set_master", description: "Master volume, 0..150 percent (100 = unity).",
      parameters: S({ percent: { type: "number" } }, ["percent"]),
      run: async ({ percent }) => { const s = sound.snapshot(); s.master = Math.round(Math.min(150, Math.max(0, +percent))); await sound.restore(s); return { master_percent: s.master }; } },
    { name: "phone_controller", description: "A phone on the same Wi-Fi as a controller: action \"status\" (is it on, the link, connected phones), \"on\" (lets phones connect and returns the link), \"off\", or \"show\" (turns it on and opens the dialog with the QR code for the user to scan). Use show when the user wants to play from their phone.",
      parameters: S({ action: { type: "string", enum: ["status", "on", "off", "show"] } }, ["action"]),
      run: async ({ action }) => {
        if (!api.inputs?.phone) throw new Error("the phone link needs the SynthForge app");
        let s = await api.inputs.phone(action === "on" || action === "show" ? { on: true } : action === "off" ? { on: false } : null);
        if (action === "show") { await api.inputs.openPhone(); s = await api.inputs.phone(); }
        const urls = s.urls.filter((u) => !u.virtual).length ? s.urls.filter((u) => !u.virtual) : s.urls;
        return { on: s.on, listening: s.running, error: s.error || undefined, links: urls.map((u) => ({ url: u.url, network: u.name })), phones: s.phones.map((p) => p.name),
          note: s.running ? "The phone must be on the same Wi-Fi; scan the QR code in the Phone dialog (header). If Windows asked about the network, allow private networks." : "Off: no phone can connect." };
      } },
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
    { name: "search_firmwares", description: "Finds Community firmwares (hundreds of instruments for the FM-1: FM synths, samplers, drum machines, granular, wavetable, sequencers...) by what the user describes, a name or an author, ranked by how well they match, with what each one is. Then set_firmware loads one.",
      parameters: S({ query: { type: "string", description: "what they want, e.g. \"granular pad\", \"drum machine\", \"303 acid bass\", \"hugelton\"" }, limit: { type: "number", description: "1..20, default 8" } }, ["query"]),
      run: async ({ query, limit = 8 }) => {
        const all = await catalog(), ranked = rankFirmwares(all, query).slice(0, Math.min(20, Math.max(1, limit | 0 || 8)));
        if (!ranked.length) return { total: 0, firmwares: [], note: "Nothing matched: try other words (an instrument type, a sound, an author), or list_firmwares for every name." };
        return { total: ranked.length, running: $("#fwname").textContent, firmwares: ranked.map(({ f }) => fwOut(f)) };
      } },
    { name: "list_firmwares", description: "Every Community firmware's id and name (there are hundreds), with which one is running. search_firmwares finds them by description.",
      parameters: S({}),
      run: () => ({ running: $("#fwname").textContent, firmwares: [...$("#fw").options].map((o) => ({ id: o.value, name: o.text })) }) },
    { name: "set_firmware", description: "Loads a Community firmware by id or name (a loose name works: the best match is loaded), switching to Community mode if needed. Waits until it's running and says what it is.",
      parameters: S({ firmware: { type: "string" } }, ["firmware"]),
      run: async ({ firmware }) => {
        if (api.mode() !== "fm1") { await api.setMode("fm1"); await until(() => $("#fw").options.length > 1, 25000); }
        const opts = [...$("#fw").options];
        let o = opts.find((x) => x.value === firmware) || opts.find((x) => lc(x.text) === lc(firmware)) || opts.find((x) => lc(x.text).includes(lc(firmware)));
        if (!o) { // by its words, across names, authors and descriptions
          const best = rankFirmwares(await catalog(), firmware, true)[0];
          o = best && opts.find((x) => x.value === best.f.id);
        }
        if (!o) fail(`No firmware like "${firmware}". search_firmwares finds them by description.`);
        const f = (await catalog()).find((x) => x.id === o.value);
        if (f?.byo) fail(`${f.name} needs the user's own copy of the file (SynthForge can't download it): ${f.about.slice(0, 200)}`);
        if ($("#fw").value !== o.value) { $("#fw").value = o.value; $("#fw").dispatchEvent(new Event("change")); await sleep(300); await until(() => $("#lcdnote").textContent === "", 25000); }
        await sleep(150);
        return { running: $("#fwname").textContent, author: $("#fwby").textContent, voices: voicesNow().label, about: $("#fwabout").textContent };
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
        duration_ms: { type: "integer", description: "how long each note (or the chord) holds, default 700" }, velocity: { type: "integer", description: "1-127, default 96" }, force: forceProp }, ["notes"]),
      run: async ({ notes, together = true, duration_ms = 700, velocity = 96, force }) => {
        const ns = notes.slice(0, 16).map(midi), dur = Math.min(8000, Math.max(50, duration_ms)), vel = Math.min(127, Math.max(1, velocity));
        const vinfo = checkVoices(together ? ns.length : 1, force);
        const on = (n) => api.handle([0x90, n, vel], "Assistant"), off = (n) => api.handle([0x80, n, 0], "Assistant");
        if (together) { ns.forEach(on); await sleep(dur); ns.forEach(off); }
        else for (const n of ns) { on(n); await sleep(dur); off(n); await sleep(40); }
        return { played: ns, ...vinfo };
      } },
    { name: "play_sequence", description: "Plays a melody, riff or chord progression in time on the synth's keyboard: each step is a note, a chord or a rest lasting some beats. A chord step lists all its notes (Am = A3 C4 E4, F = F3 A3 C4, C = C4 E4 G4, G = G3 B3 D4). Up to 64 steps and 60 seconds.",
      parameters: S({ steps: { type: "array", description: "in order, e.g. [{\"notes\":[\"C4\",\"E4\",\"G4\"],\"beats\":2},{\"notes\":[\"rest\"],\"beats\":1},{\"notes\":[\"D4\"],\"beats\":0.5}]",
          items: { type: "object", properties: { notes: { type: "array", items: { type: "string" }, description: "note names or MIDI numbers as text; [\"rest\"] for silence" }, chord: { type: "string", description: "instead of notes: a chord symbol (Am7, Fmaj7, G/B), voiced from octave 3" },
            beats: { type: "number", description: "length in beats, default 1" }, velocity: { type: "integer", description: "1-127" } } } },
        bpm: { type: "number", description: "tempo, default 120" }, velocity: { type: "integer", description: "1-127, default 96" },
        gate: { type: "number", description: "how much of each step the notes sound, 0.1..1 (1 = legato), default 0.9" }, force: forceProp }, ["steps"]),
      run: async ({ steps, bpm = 120, velocity = 96, gate = 0.9, force }) => {
        if (typeof steps === "string") { try { steps = JSON.parse(steps); } catch { fail("steps must be a list like [{\"notes\":[\"C4\"],\"beats\":1}]"); } }
        if (!Array.isArray(steps) || !steps.length) fail("steps is a list of {notes, beats}");
        const beat = 60000 / Math.min(300, Math.max(20, +bpm || 120)), g = Math.min(1, Math.max(0.1, +gate || 0.9));
        const plan = steps.slice(0, 64).map((s) => {
          if (s?.chord) { let c; try { c = theory.chord(s.chord, 3); } catch (e) { fail(e.message); } return { notes: c.midi, ms: Math.max(30, (+s.beats || 1) * beat), vel: Math.min(127, Math.max(1, s.velocity ?? velocity)) }; }
          const list = (Array.isArray(s?.notes) ? s.notes : typeof s === "string" ? s.split(/[\s+,]+/) : [s?.notes]).filter((n) => n != null && n !== "");
          const rest = !list.length || list.every((n) => /^(rest|r|-)$/i.test(String(n)));
          return { notes: rest ? [] : list.slice(0, 10).map(midi), ms: Math.max(30, (+s?.beats || 1) * beat), vel: Math.min(127, Math.max(1, s?.velocity ?? velocity)) };
        });
        if (plan.reduce((t, s) => t + s.ms, 0) > 60000) fail("That's longer than 60 seconds: use fewer steps or a faster bpm.");
        const vinfo = checkVoices(Math.max(...plan.map((s) => s.notes.length)), force);
        for (const s of plan) {
          s.notes.forEach((n) => api.handle([0x90, n, s.vel], "Assistant"));
          await sleep(s.ms * (s.notes.length ? g : 1));
          s.notes.forEach((n) => api.handle([0x80, n, 0], "Assistant"));
          if (s.notes.length && g < 1) await sleep(s.ms * (1 - g));
        }
        return { ...vinfo, played_steps: plan.length, seconds: +(plan.reduce((t, s) => t + s.ms, 0) / 1000).toFixed(2) };
      } },
    { name: "hold_notes", description: "Presses keys and keeps them down (a drone, a pad, a held chord) until release_notes; sustain: true also presses the sustain pedal.",
      parameters: S({ notes: { type: "array", items: { type: "string" } }, velocity: { type: "integer", description: "1-127, default 96" }, sustain: { type: "boolean" }, force: forceProp }),
      run: ({ notes = [], velocity = 96, sustain, force }) => {
        const ns = notes.slice(0, 16).map(midi), vel = Math.min(127, Math.max(1, velocity));
        const vinfo = checkVoices(new Set([...held, ...ns]).size, force);
        ns.forEach((n) => { api.handle([0x90, n, vel], "Assistant"); held.add(n); });
        if (sustain != null) api.handle([0xB0, 64, sustain ? 127 : 0], "Assistant");
        return { holding: [...held], sustain: sustain ?? undefined, ...vinfo };
      } },
    { name: "release_notes", description: "Lets go of keys held with hold_notes: the ones named, or all of them (and the sustain pedal) when none are named.",
      parameters: S({ notes: { type: "array", items: { type: "string" } } }),
      run: ({ notes }) => {
        const ns = notes?.length ? notes.map(midi) : [...held];
        ns.forEach((n) => { api.handle([0x80, n, 0], "Assistant"); held.delete(n); });
        if (!notes?.length) api.handle([0xB0, 64, 0], "Assistant");
        return { released: ns, still_holding: [...held] };
      } },
    { name: "list_presets", description: "The saved sounds (presets), and which is loaded.",
      parameters: S({}), run: () => ({ current: perf.list().find((p) => p.id === perf.current())?.name || null, presets: perf.list().map((p) => p.name) }) },
    { name: "load_preset", description: "Loads a saved sound (preset) by name (everything: engine, sound, pedals, controls).",
      parameters: S({ name: { type: "string" } }, ["name"]),
      run: async ({ name }) => {
        const p = perf.list().find((x) => lc(x.name) === lc(name)) || perf.list().find((x) => lc(x.name).includes(lc(name)));
        if (!p) fail(`No preset "${name}": ${perf.list().map((x) => x.name).join(", ") || "none saved yet"}`);
        await perf.load(p.id, "from the assistant"); return { loaded: p.name };
      } },
    { name: "save_preset", description: "Saves everything you hear now as a preset (a new one, or over the one with that name).",
      parameters: S({ name: { type: "string" } }, ["name"]),
      run: ({ name }) => { if (!lc(name)) fail("Give the preset a name."); return { saved: perf.saveAs(name).name }; } },
    { name: "notes_off", description: "Releases every note and the sustain pedal (stops stuck notes).",
      parameters: S({}), run: () => { api.allNotesOff(); held.clear(); return { done: true }; } },
    { name: "refresh_engine", description: "Restarts the engine: for a stuck firmware (the same firmware comes back) or a DX7 that stopped (its edits are kept).",
      parameters: S({}), run: async () => { await api.refresh(); return { done: true, mode: api.mode() }; } },
    { name: "show_section", description: "Opens or folds a section of the app's window so the user sees it: fw (Firmware), engine (the DX7 editor), amp (Amp & cab), board (Pedalboard), controls.",
      parameters: S({ section: { type: "string", enum: ["fw", "engine", "amp", "board", "controls"] }, open: { type: "boolean" } }, ["section"]),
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
