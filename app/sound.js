// The sound after the synth: amp (NAM model) -> cab/room (IR) -> master volume (0-150 %).
// Your amp models and IRs live in a library in this app (IndexedDB): from a file, or from
// TONE3000 (picked in their own browser, downloaded when you pick it, shown with its creator,
// licence and art as TONE3000 asks). The chain itself runs in the engine page (fx/fx.js); this
// side keeps the settings and hands them over whenever they change or the engine page reloads.
import { initBoard } from "./board.js";
const $ = (s) => document.querySelector(s);

export function initSound({ LS, hint, frame, onLearn }) {
  const say = (t) => { hint.textContent = t; };
  const fxs = {
    master: LS.get("fx.master", 100), drive: LS.get("fx.drive", 0), mix: LS.get("fx.mix", 100),
    namOn: LS.get("fx.namOn", false), irOn: LS.get("fx.irOn", false),
    nam: LS.get("fx.nam", null), ir: LS.get("fx.ir", null), // library ids
    board: LS.get("fx.board", { pre: [], post: [] }),     // the pedals (board.js)
  };
  const lib = { nam: [], ir: [] };
  const db = new Promise((ok, no) => {
    const r = indexedDB.open("fwsynth", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("tones", { keyPath: "id" });
    r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
  });
  const store = async (mode) => (await db).transaction("tones", mode).objectStore("tones");
  const req = (r) => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  const saveFx = () => { for (const k of Object.keys(fxs)) LS.set("fx." + k, fxs[k]); };
  const current = (kind) => lib[kind].find((t) => t.id === fxs[kind]) || null;

  async function loadLib() {
    const all = await req((await store("readonly")).getAll());
    all.sort((a, b) => (b.added || 0) - (a.added || 0));
    lib.nam = all.filter((t) => t.kind === "nam"); lib.ir = all.filter((t) => t.kind === "ir");
    render();
  }
  async function addTone(t) {
    t.added = Date.now();
    await req((await store("readwrite")).put(t));
    fxs[t.kind] = t.id; fxs[t.kind + "On"] = true;
    saveFx(); await loadLib(); apply();
  }
  async function removeTone(kind) {
    const id = fxs[kind]; if (!id) return;
    await req((await store("readwrite")).delete(id));
    fxs[kind] = lib[kind].find((t) => t.id !== id)?.id || null;
    if (!fxs[kind]) fxs[kind + "On"] = false;
    saveFx(); await loadLib(); apply();
  }

  function render() {
    for (const kind of ["nam", "ir"]) {
      const el = $("#slot-" + kind), t = current(kind), pick = el.querySelector(".pick");
      pick.length = 0;
      if (!lib[kind].length) pick.add(new Option(kind === "nam" ? "no amp models yet" : "no IRs yet", ""));
      for (const x of lib[kind]) pick.add(new Option(x.name, x.id));
      pick.value = t ? t.id : "";
      const on = !!(fxs[kind + "On"] && t);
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
    $("#master").value = fxs.master; $("#masterval").value = fxs.master + "%";
    $("#drive").value = fxs.drive; $("#drive").nextElementSibling.value = (fxs.drive > 0 ? "+" : "") + fxs.drive + " dB";
    $("#mix").value = fxs.mix; $("#mix").nextElementSibling.value = fxs.mix + "%";
    board?.render();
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
    const nam = current("nam"), ir = current("ir");
    const state = { master: fxs.master / 100, drive: fxs.drive, mix: fxs.mix / 100,
      namOn: !!(fxs.namOn && nam), irOn: !!(fxs.irOn && ir), namText: nam?.data || null, irData: ir?.data || null, board: fxs.board };
    const key = JSON.stringify([state.master, state.drive, state.mix, state.namOn, state.irOn, nam?.id, ir?.id, fxs.board]);
    if (!force && sent?.w === w && sent.key === key) return;
    sent = { w, key };
    w.fwsynthFx.apply(state).then(() => {
      const st = w.fwsynthFx.status();
      if (st.pedalError) say("A pedal didn't load: " + st.pedalError);
      else if (st.namError) say("Amp model didn't load: " + st.namError);
      else if (st.irError) say("IR didn't load: " + st.irError);
    });
  }
  setInterval(apply, 500); // also picks up each engine reload (mode or firmware switch)

  const set = (k, v) => { fxs[k] = v; saveFx(); render(); apply(); };
  $("#master").addEventListener("input", (e) => set("master", +e.target.value));
  $("#drive").addEventListener("input", (e) => set("drive", +e.target.value));
  $("#mix").addEventListener("input", (e) => set("mix", +e.target.value));
  for (const kind of ["nam", "ir"]) {
    const el = $("#slot-" + kind);
    el.querySelector(".power").addEventListener("click", () => {
      if (!current(kind)) { say(kind === "nam" ? "Load an amp model first: Browse TONE3000, or File… for a .nam" : "Load an IR first: Browse TONE3000, or File… for a .wav"); return; }
      set(kind + "On", !fxs[kind + "On"]);
    });
    el.querySelector(".pick").addEventListener("change", (e) => { fxs[kind + "On"] = !!e.target.value; set(kind, e.target.value || null); });
    el.querySelector(".del").addEventListener("click", () => removeTone(kind));
    el.querySelector(".file").addEventListener("click", () => {
      const f = $("#fxfile"); f.accept = kind === "nam" ? ".nam" : ".wav,.aif,.aiff,.flac"; f.dataset.kind = kind; f.click();
    });
    el.querySelector(".t3k").addEventListener("click", () => browseT3k(kind));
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

  let board = null;
  board = initBoard({
    LS, say, onLearn,
    get: () => JSON.parse(JSON.stringify(fxs.board)),
    set: (b) => { fxs.board = b; LS.set("fx.board", b); apply(); },
    chain: () => ({ amp: fxs.namOn && current("nam")?.name, cab: fxs.irOn && current("ir")?.name }),
  });

  loadLib();
  return { board, keyDialog, addFile, status: () => frame.contentWindow?.fwsynthFx?.status() };
}
