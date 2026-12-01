// The sound after the synth, and after the aux input (a guitar or any instrument on an audio
// input): each has its own chain of pedals -> amp (NAM model) -> cab/room (IR) -> pedals, summed
// into the master volume (0-150 %). The sound bar and the pedalboard edit one chain at a time.
// Your amp models and IRs live in a library in this app (IndexedDB): from a file, or from
// TONE3000 (picked in their own browser, downloaded when you pick it, shown with its creator,
// licence and art as TONE3000 asks). The chain itself runs in the engine page (fx/fx.js); this
// side keeps the settings and hands them over whenever they change or the engine page reloads.
import { initBoard } from "./board.js";
import { cleanupEnabled, isMicrophone } from "./voice-gate.js";
const $ = (s) => document.querySelector(s);

export function initSound({ LS, hint, frame, onLearn, source }) {
  const say = (t) => { hint.textContent = t; };
  const chainOf = (o = {}) => ({ drive: o.drive ?? 0, mix: o.mix ?? 100, namOn: !!o.namOn, irOn: !!o.irOn,
    nam: o.nam ?? null, ir: o.ir ?? null, board: o.board || { pre: [], post: [] } }); // library ids; the pedals (board.js)
  const old = LS.get("sound", null);
  // (before the aux input there was one chain, kept as fx.*)
  const fxs = old ? { ...old, chains: { synth: chainOf(old.chains?.synth), aux: chainOf(old.chains?.aux) } } : {
    master: LS.get("fx.master", 100), edit: "synth",
    chains: { synth: chainOf({ drive: LS.get("fx.drive", 0), mix: LS.get("fx.mix", 100), namOn: LS.get("fx.namOn", false), irOn: LS.get("fx.irOn", false),
      nam: LS.get("fx.nam", null), ir: LS.get("fx.ir", null), board: LS.get("fx.board", null) }), aux: chainOf() },
  };
  fxs.aux = { on: false, device: null, gain: 0, synthOn: true, cleanup: "auto", ...(fxs.aux || {}) };
  fxs.edit = fxs.edit === "aux" ? "aux" : "synth";
  let over = null;                                         // a chain other than the one on screen, for a moment (pedal control)
  const ch = () => fxs.chains[over || fxs.edit];
  const lib = { nam: [], ir: [] };
  const db = new Promise((ok, no) => {
    const r = indexedDB.open("fwsynth", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("tones", { keyPath: "id" });
    r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
  });
  const store = async (mode) => (await db).transaction("tones", mode).objectStore("tones");
  const req = (r) => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  const saveFx = () => LS.set("sound", fxs);
  const current = (kind, c = ch()) => lib[kind].find((t) => t.id === c[kind]) || null;

  async function loadLib() {
    const all = await req((await store("readonly")).getAll());
    all.sort((a, b) => (b.added || 0) - (a.added || 0));
    lib.nam = all.filter((t) => t.kind === "nam"); lib.ir = all.filter((t) => t.kind === "ir");
    render();
  }
  async function addTone(t) {
    t.added = Date.now();
    await req((await store("readwrite")).put(t));
    ch()[t.kind] = t.id; ch()[t.kind + "On"] = true;
    saveFx(); await loadLib(); apply();
  }
  async function removeTone(kind) {
    const id = ch()[kind]; if (!id) return;
    await req((await store("readwrite")).delete(id));
    for (const c of Object.values(fxs.chains)) if (c[kind] === id) {
      c[kind] = lib[kind].find((t) => t.id !== id)?.id || null;
      if (!c[kind]) c[kind + "On"] = false;
    }
    saveFx(); await loadLib(); apply();
  }

  function render() {
    for (const kind of ["nam", "ir"]) {
      const el = $("#slot-" + kind), t = current(kind), pick = el.querySelector(".pick");
      pick.length = 0;
      if (!lib[kind].length) pick.add(new Option(kind === "nam" ? "no amp models yet" : "no IRs yet", ""));
      for (const x of lib[kind]) pick.add(new Option(x.name, x.id));
      pick.value = t ? t.id : "";
      const on = !!(ch()[kind + "On"] && t);
      el.querySelector(".power").setAttribute("aria-pressed", String(on));
      el.classList.toggle("on", on);
      el.querySelector(".del").hidden = !t;
      const art = el.querySelector(".art"), by = el.querySelector(".by"), m = t?.meta;
      art.hidden = !m?.image; if (m?.image) art.src = m.image;
      by.replaceChildren();
      if (m) { // a TONE3000 tone: creator, gear, licence and the T3K mark, linking to the tone
        if (m.avatar) by.append(Object.assign(document.createElement("img"), { src: m.avatar, alt: "" }));
        by.append(document.createTextNode([m.user, m.gear, m.license?.toUpperCase()].filter(Boolean).join(" · ")));
        const a = Object.assign(document.createElement("a"), { href: m.url, target: "_blank", rel: "noopener", title: "this tone on TONE3000" });
        a.append(Object.assign(document.createElement("img"), { src: "t3k/t3k.svg", alt: "T3K", className: "mark" }));
        by.append(a);
      } else if (t?.file) by.append(document.createTextNode("from " + t.file));
    }
    const c = ch();
    $("#master").value = fxs.master; $("#masterval").value = fxs.master + "%";
    $("#drive").value = c.drive; $("#drive").nextElementSibling.value = (c.drive > 0 ? "+" : "") + c.drive + " dB";
    $("#mix").value = c.mix; $("#mix").nextElementSibling.value = c.mix + "%";
    for (const b of document.querySelectorAll("#chainsel button")) b.classList.toggle("on", b.dataset.chain === fxs.edit);
    document.body.classList.toggle("editaux", fxs.edit === "aux");
    $("#boardchain").textContent = fxs.edit === "aux" ? "AUX IN chain" : "SYNTH chain";
    $("#auxon").setAttribute("aria-pressed", String(fxs.aux.on));
    $("#synthon").setAttribute("aria-pressed", String(fxs.aux.synthOn));
    $("#auxgain").value = fxs.aux.gain; $("#auxgain").nextElementSibling.value = (fxs.aux.gain > 0 ? "+" : "") + fxs.aux.gain + " dB";
    $("#auxcleanup").value = fxs.aux.cleanup;
    $("#cleanupstatus").textContent = wantsCleanup() ? "Voice cleanup ready" : "Unprocessed input";
    document.body.classList.toggle("auxlive", fxs.aux.on);
    board?.render();
    onChange?.();
  }

  // the engine page gets fx.js once per load, then every settings change
  let sent = null;
  function apply(force) {
    const w = frame.contentWindow;
    if (!w?.fwsynthOut) return;
    if (!w.fwsynthFx) {
      if (!w.document.querySelector("script[data-fwsynth-fx]")) {
        const sc = w.document.createElement("script");
        sc.type = "module"; sc.src = "/fx/fx.js"; sc.dataset.fwsynthFx = "1";
        sc.onload = () => apply(true);
        w.document.head.append(sc);
      }
      return;
    }
    const chainState = (c) => {
      const nam = current("nam", c), ir = current("ir", c);
      return { drive: c.drive, mix: c.mix / 100, namOn: !!(c.namOn && nam), irOn: !!(c.irOn && ir), namText: nam?.data || null, irData: ir?.data || null, board: c.board, ids: [nam?.id, ir?.id] };
    };
    const state = { master: fxs.master / 100, synthOn: fxs.aux.synthOn, synth: chainState(fxs.chains.synth), auxChain: chainState(fxs.chains.aux),
      aux: { on: fxs.aux.on && !!auxStream, gain: fxs.aux.gain, stream: auxStream, cleanup: wantsCleanup() } };
    const key = JSON.stringify([state.master, state.synthOn, state.aux.on, state.aux.gain, state.aux.cleanup, auxStream?.id,
      ...[state.synth, state.auxChain].map((c) => [c.drive, c.mix, c.namOn, c.irOn, c.ids, c.board])]);
    if (!force && sent?.w === w && sent.key === key) return;
    sent = { w, key };
    w.fwsynthFx.apply(state).then(() => {
      const st = w.fwsynthFx.status();
      $("#cleanupstatus").textContent = st.aux?.cleanup?.error ? "Voice cleanup unavailable" : st.aux?.cleanup?.enabled ? "Voice cleanup on" : wantsCleanup() ? "Voice cleanup ready" : "Unprocessed input";
      if (st.pedalError || st.aux?.pedalError) say("A pedal didn't load: " + (st.pedalError || st.aux.pedalError));
      else if (st.aux?.error) say("Aux input: " + st.aux.error);
      else if (st.aux?.cleanup?.error) say(st.aux.cleanup.error);
      else if (st.namError) say("Amp model didn't load: " + st.namError);
      else if (st.irError) say("IR didn't load: " + st.irError);
    });
  }
  setInterval(apply, 500); // also picks up each engine reload (mode or firmware switch)

  const set = (k, v) => { if (k === "master") fxs.master = v; else ch()[k] = v; saveFx(); render(); apply(); };
  $("#master").addEventListener("input", (e) => set("master", +e.target.value));
  $("#drive").addEventListener("input", (e) => set("drive", +e.target.value));
  $("#mix").addEventListener("input", (e) => set("mix", +e.target.value));
  for (const b of document.querySelectorAll("#chainsel button")) b.addEventListener("click", () => { fxs.edit = b.dataset.chain; saveFx(); render(); });

  // ---------------------------------------------------------------- the aux input
  // Instruments remain unprocessed. Microphones can use browser noise reduction
  // plus the voice EQ / expander / compressor in the aux audio graph.
  let auxStream = null, auxRequest = 0;
  const auxSel = $("#auxdev");
  const wantsCleanup = () => cleanupEnabled(fxs.aux.cleanup, auxSel.selectedOptions[0]?.dataset.microphone === "true");
  const inputs = async () => (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "audioinput" && d.deviceId !== "communications");
  async function listInputs() {
    let ins = await inputs();
    if (ins.length && !ins.some((d) => d.label)) { // no names until the app has opened an input once
      try { (await navigator.mediaDevices.getUserMedia({ audio: true })).getTracks().forEach((t) => t.stop()); } catch {}
      ins = await inputs();
    }
    ins = ins.filter((d) => !/VB-Audio Virtual Cable/i.test(d.label)); // (SynthForge's own output: it would feed back)
    auxSel.replaceChildren(...ins.map((d) => {
      const option = new Option(d.deviceId === "default" ? "Windows default input" : d.label || "input", d.deviceId);
      const label = [d.label, d.deviceId === "default" ? ins.find(x => x.deviceId !== "default" && x.groupId === d.groupId)?.label : ""].filter(Boolean).join(" ");
      option.dataset.microphone = String(isMicrophone(label));
      return option;
    }));
    const o = [...auxSel.options].find((o) => o.text === fxs.aux.device) || auxSel.options[0];
    if (o) auxSel.value = o.value;
    render();
    if (fxs.aux.on) await openAux();
    apply(true);
  }
  async function openAux() {
    const want = auxSel.value, cleanup = wantsCleanup();
    if (auxStream && auxStream._dev === want && auxStream._cleanup === cleanup && auxStream.active) return auxStream;
    const request = ++auxRequest;
    auxStream?.getTracks().forEach((t) => t.stop()); auxStream = null;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: want ? { exact: want } : undefined,
        echoCancellation: cleanup, noiseSuppression: cleanup, autoGainControl: false, latency: 0 } });
      if (request !== auxRequest || !fxs.aux.on) { stream.getTracks().forEach(t => t.stop()); return null; }
      auxStream = stream; auxStream._dev = want; auxStream._cleanup = cleanup;
    } catch (e) { if (request === auxRequest) { say("Couldn't open the input: " + (e.message || e.name)); fxs.aux.on = false; saveFx(); render(); } }
    return auxStream;
  }
  async function setAuxOn(on) {
    fxs.aux.on = on; saveFx(); render();
    if (on) await openAux(); else { ++auxRequest; auxStream?.getTracks().forEach((t) => t.stop()); auxStream = null; }
    apply(true);
    if (on && auxStream) say(`Aux input on: ${auxSel.selectedOptions[0]?.text}. ${fxs.aux.synthOn ? "The synth plays too." : "The synth is off: only the input plays."}`);
  }
  $("#auxon").addEventListener("click", () => setAuxOn(!fxs.aux.on));
  $("#synthon").addEventListener("click", () => { fxs.aux.synthOn = !fxs.aux.synthOn; saveFx(); render(); apply(); });
  auxSel.addEventListener("change", async () => { fxs.aux.device = auxSel.selectedOptions[0]?.text || null; saveFx(); render(); if (fxs.aux.on) { await openAux(); apply(true); } });
  $("#auxcleanup").addEventListener("change", async e => {
    fxs.aux.cleanup = e.target.value; saveFx(); render();
    if (fxs.aux.on) await openAux();
    apply(true);
  });
  $("#auxgain").addEventListener("input", (e) => { fxs.aux.gain = +e.target.value; saveFx(); render(); apply(); });
  navigator.mediaDevices?.addEventListener("devicechange", listInputs);
  listInputs();
  setInterval(() => { // the input meter
    const v = fxs.aux.on ? frame.contentWindow?.fwsynthFx?.auxLevel?.() || 0 : 0;
    $("#auxmeter").style.setProperty("--v", Math.min(1, v).toFixed(3));
    $("#auxmeter").classList.toggle("clip", v > 0.98);
  }, 60);
  for (const kind of ["nam", "ir"]) {
    const el = $("#slot-" + kind);
    el.querySelector(".power").addEventListener("click", () => toggleSlot(kind));
    el.querySelector(".pick").addEventListener("change", (e) => { ch()[kind + "On"] = !!e.target.value; set(kind, e.target.value || null); });
    el.querySelector(".del").addEventListener("click", () => removeTone(kind));
    el.querySelector(".file").addEventListener("click", () => {
      const f = $("#fxfile"); f.accept = kind === "nam" ? ".nam" : ".wav,.aif,.aiff,.flac"; f.dataset.kind = kind; f.click();
    });
    el.querySelector(".t3k").addEventListener("click", () => browseT3k(kind));
  }

  function toggleSlot(kind, on) {
    if (!current(kind)) { say(kind === "nam" ? "Load an amp model first: Browse TONE3000, or File… for a .nam" : "Load an IR first: Browse TONE3000, or File… for a .wav"); return; }
    set(kind + "On", on ?? !ch()[kind + "On"]);
  }

  async function addFile(file, kind) {
    kind ||= /\.nam$/i.test(file.name) ? "nam" : "ir";
    const name = file.name.replace(/\.[^.]+$/, "");
    if (kind === "nam") {
      const text = await file.text();
      try { JSON.parse(text); } catch { say(file.name + " isn't a NAM model."); return; }
      await addTone({ id: `file:nam:${name}:${text.length}`, kind, name, data: text, file: file.name });
    } else await addTone({ id: `file:ir:${name}:${file.size}`, kind, name, data: await file.arrayBuffer(), file: file.name });
    say((kind === "nam" ? "Amp model" : "IR") + " loaded: " + name);
  }
  $("#fxfile").addEventListener("change", async (e) => { const f = e.target.files[0]; e.target.value = ""; if (f) await addFile(f, e.target.dataset.kind); });
  // a .nam or .wav dropped anywhere on the window (a .fwsc still goes to the firmware)
  window.addEventListener("drop", (e) => {
    const f = [...(e.dataTransfer?.files || [])].find((f) => /\.(nam|wav|aiff?|flac)$/i.test(f.name));
    if (f) { e.preventDefault(); e.stopImmediatePropagation(); addFile(f); }
  }, true);

  // TONE3000: their Select window, then which model (when the tone has several), then the download
  async function browseT3k(kind) {
    const nat = window.fwsynthNative;
    if (!nat) return;
    if (!(await nat.t3kConfigured()) && !(await keyDialog())) return;
    say("Pick " + (kind === "nam" ? "an amp model" : "a cab or room IR") + " in the TONE3000 window…");
    const r = await nat.t3kSelect(kind);
    if (!r.ok) { say(r.error === "cancelled" ? "" : "TONE3000: " + r.error); return; }
    const { tone, models } = r;
    if (!models.length) { say("TONE3000: that tone has no " + (kind === "nam" ? "NAM models" : "IRs") + " this app can play."); return; }
    const meta = { title: tone.title, user: tone.user?.username, avatar: tone.user?.avatar_url, image: tone.images?.[0], license: tone.license,
      gear: tone.gear, url: tone.url || "https://www.tone3000.com/tones/" + tone.id, toneId: tone.id };
    const model = models.length === 1 ? models[0] : await pickModel(meta, models);
    if (!model) { say(""); return; }
    say("Downloading " + model.name + " from TONE3000…");
    const d = await nat.t3kDownload(model.url);
    if (!d.ok) { say("TONE3000: " + d.error); return; }
    const data = kind === "nam" ? new TextDecoder().decode(d.data) : d.data.buffer.slice(d.data.byteOffset, d.data.byteOffset + d.data.byteLength);
    const name = models.length > 1 && model.name !== tone.title ? `${tone.title} · ${model.name}` : tone.title;
    await addTone({ id: "t3k:" + model.id, kind, name, data, meta });
    say(`${kind === "nam" ? "Amp model" : "IR"} loaded from TONE3000: ${name} by ${meta.user}`);
  }
  function pickModel(meta, models) {
    const dlg = $("#t3kpick");
    dlg.querySelector(".art").src = meta.image || "t3k/t3k.svg";
    dlg.querySelector(".title").textContent = meta.title;
    dlg.querySelector(".by").textContent = "by " + meta.user + (meta.gear ? " · " + meta.gear : "");
    dlg.querySelector(".lic").textContent = meta.license ? "License: " + meta.license.toUpperCase() : "";
    dlg.querySelector(".models").replaceChildren(...models.map((m, i) =>
      Object.assign(document.createElement("button"), { value: String(i), textContent: m.name + (m.size ? " · " + m.size : "") })));
    return new Promise((ok) => {
      dlg.onclose = () => ok(dlg.returnValue === "" ? null : models[+dlg.returnValue]);
      dlg.returnValue = ""; dlg.showModal();
    });
  }

  // the TONE3000 key: typed in here, kept by the app (main process), never shown back whole
  async function keyState() {
    const k = await window.fwsynthNative?.t3kKey();
    const b = $("#t3kkeybtn");
    b.classList.toggle("set", !!k);
    b.textContent = k ? "🔑 TONE3000 key ✓" : "🔑 TONE3000 key";
    return k;
  }
  async function keyDialog() {
    const dlg = $("#t3kkey"), input = dlg.querySelector(".key"), msg = dlg.querySelector(".msg");
    const k = await keyState();
    input.value = ""; msg.className = "msg";
    msg.textContent = k ? "A key is saved (" + k.start + "…). Paste a new one to replace it." : "";
    dlg.querySelector(".clear").hidden = !k;
    if (k) dlg.querySelector(".redirect").textContent = k.redirectUri;
    return new Promise((ok) => {
      dlg.onclose = () => ok(dlg.returnValue === "saved");
      dlg.returnValue = ""; dlg.showModal(); input.focus();
    });
  }
  if (window.fwsynthNative) {
    const dlg = $("#t3kkey"), input = dlg.querySelector(".key"), msg = dlg.querySelector(".msg");
    const save = async (key) => {
      const r = await window.fwsynthNative.t3kSetKey(key);
      if (!r.ok) { msg.className = "msg bad"; msg.textContent = r.error; return; }
      await keyState();
      say(key ? "TONE3000 key saved: Browse opens their library." : "TONE3000 key removed.");
      dlg.close(key ? "saved" : "");
    };
    dlg.querySelector(".save").addEventListener("click", () => {
      if (input.value.trim()) save(input.value); else { msg.className = "msg bad"; msg.textContent = "Paste the publishable key first."; }
    });
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); dlg.querySelector(".save").click(); } });
    dlg.querySelector(".clear").addEventListener("click", () => save(""));
    dlg.querySelector(".copy").addEventListener("click", async (e) => {
      await window.fwsynthNative.copy(dlg.querySelector(".redirect").textContent);
      e.target.textContent = "Copied ✓"; setTimeout(() => { e.target.textContent = "Copy"; }, 1500);
    });
    $("#t3kkeybtn").addEventListener("click", () => keyDialog());
    keyState();
  } else $("#t3kkeybtn").hidden = true;

  let board = null, onChange = null;
  board = initBoard({
    LS, say, onLearn,
    get: () => JSON.parse(JSON.stringify(ch().board)),
    set: (b) => { ch().board = b; saveFx(); apply(); },
    chain: () => {
      const look = (t) => t && { name: t.name, image: t.meta?.image || null, user: t.meta?.user || null, url: t.meta?.url || null, license: t.meta?.license || null, file: t.file || null };
      const src = fxs.edit === "aux" ? { kind: "aux", label: auxSel.selectedOptions[0]?.text || "Audio input" } : { kind: "synth", ...(source?.() || { label: "Synth" }) };
      return { amp: look(ch().namOn && current("nam")), cab: look(ch().irOn && current("ir")), source: src };
    },
  });
  // a pedal on either chain, from a controller: the board works on that chain for the moment
  const withChain = (c, f) => { const was = over; over = c; try { return f(); } finally { over = was; } };
  const chainWith = (id) => Object.keys(fxs.chains).find((c) => [...fxs.chains[c].board.pre, ...fxs.chains[c].board.post].some((p) => p.id === id));
  function control(target, value, down) {
    const c = chainWith(target.split(":")[1]); if (!c) return;
    withChain(c, () => board.control(target, value, down));
    if (c !== fxs.edit) board.render();
    onChange?.();
  }
  function targets() {
    const t = { knob: [], pad: [] };
    for (const c of ["synth", "aux"]) {
      const x = withChain(c, () => board.targets()), pre = c === "aux" ? "Aux · " : "";
      t.knob.push(...x.knob.map((k) => ({ ...k, label: pre + k.label }))); t.pad.push(...x.pad.map((k) => ({ ...k, label: pre + k.label })));
    }
    return t;
  }
  const pedalOn = (id) => { const c = chainWith(id); return !!c && [...fxs.chains[c].board.pre, ...fxs.chains[c].board.post].find((p) => p.id === id)?.on; };
  // from a controller or a performance preset
  const RANGE = { master: [0, 150], drive: [-24, 24], mix: [0, 100] };
  const setLevel = (k, v01) => set(k, Math.round(RANGE[k][0] + v01 * (RANGE[k][1] - RANGE[k][0])));
  const snapshot = () => JSON.parse(JSON.stringify({ master: fxs.master, chains: fxs.chains, aux: fxs.aux, edit: fxs.edit }));
  async function restore(s) {
    if (!s) return;
    fxs.master = s.master ?? fxs.master;
    for (const c of ["synth", "aux"]) if (s.chains?.[c]) fxs.chains[c] = chainOf(JSON.parse(JSON.stringify(s.chains[c])));
    const wasOn = fxs.aux.on;
    fxs.aux = { ...fxs.aux, ...(s.aux || {}) };
    if (s.edit) fxs.edit = s.edit;
    saveFx();
    if (fxs.aux.device) { const o = [...auxSel.options].find((o) => o.text === fxs.aux.device); if (o) auxSel.value = o.value; }
    render();
    if (fxs.aux.on || wasOn) await setAuxOn(fxs.aux.on); else apply(true);
  }
  const state = () => ({ master: fxs.master, amp: !!(ch().namOn && current("nam")), cab: !!(ch().irOn && current("ir")), aux: fxs.aux.on, synthOn: fxs.aux.synthOn, edit: fxs.edit });

  loadLib();
  return { board, keyDialog, addFile, control, targets, pedalOn, setLevel, snapshot, restore, toggleSlot, setAuxOn, state,
    inputSettings: () => auxStream?.getAudioTracks()[0]?.getSettings() || {},
    inputConstraints: () => auxStream?.getAudioTracks()[0]?.getConstraints() || {},
    set onChange(f) { onChange = f; },
    status: () => frame.contentWindow?.fwsynthFx?.status(),
    // a tone the assistant found on TONE3000: into the library (and onto the chain on screen)
    importTone: (t) => addTone(t),
    // the amp models and IRs in the library (for the assistant)
    library: () => Object.fromEntries(["nam", "ir"].map((k) => [k, lib[k].map((t) => ({ id: t.id, name: t.name, by: t.meta?.user || null, from: t.meta ? "TONE3000" : t.file || null }))])) };
}
