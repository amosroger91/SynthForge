// Saved sounds for the assistant / MIDI navigation, plus Live mode.
// The Performance panel is removed; existing saved sounds and setlists remain readable.
// A performance preset is everything at once: the engine (Community firmware or a DX7 patch), the
// MIDI channel, both chains (amp, cab, pedals, levels, the aux input) and the controls map. A
// setlist puts presets in song order; Previous / Next (and any control bound to them, such as a
// foot controller's switches) walk through the setlist, or through the presets when no setlist is
// picked. Live mode is the same thing full screen, with big buttons.
const $ = (s) => document.querySelector(s);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const uid = () => Math.random().toString(36).slice(2, 9);

export function initPerf({ LS, say, capture, restore, toggles }) {
  let presets = LS.get("perf.presets", []);
  let setlists = LS.get("perf.setlists", []);
  let current = LS.get("perf.current", "");
  let setId = LS.get("perf.setlist", "");
  let pos = LS.get("perf.pos", 0);
  const save = () => { LS.set("perf.presets", presets); LS.set("perf.setlists", setlists); LS.set("perf.current", current); LS.set("perf.setlist", setId); LS.set("perf.pos", pos); };
  const byId = (id) => presets.find((p) => p.id === id);
  const setlist = () => setlists.find((s) => s.id === setId) || null;
  const songs = () => (setlist()?.songs || []).filter((s) => byId(s.preset));

  // ---------------------------------------------------------------- switching
  let busy = Promise.resolve();
  function load(id, how) {
    const p = byId(id); if (!p) return;
    current = id; save(); render();
    say(`Preset: ${p.name}${how ? " · " + how : ""}`);
    busy = busy.then(() => restore(p.data)).catch((e) => say("That preset didn't load: " + (e.message || e)));
    return busy;
  }
  function step(d) {
    const list = songs();
    if (list.length) {
      pos = Math.max(0, Math.min(list.length - 1, pos + d));
      save();
      return load(list[pos].preset, `${setlist().name} ${pos + 1}/${list.length}: ${list[pos].name}`);
    }
    if (!presets.length) { say("No saved sounds yet. The Assistant can save the current sound."); return; }
    const i = presets.findIndex((p) => p.id === current);
    return load(presets[(i + d + presets.length) % presets.length].id);
  }
  function goSong(i) { const list = songs(); if (!list[i]) return; pos = i; save(); load(list[i].preset, `${setlist().name} ${i + 1}/${list.length}: ${list[i].name}`); }

  const render = () => renderLive();

  // ---------------------------------------------------------------- live mode
  let live = false;
  function setLive(on) {
    live = on;
    document.body.classList.toggle("live", on);
    $("#live").hidden = !on;
    try {
      if (on && !document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {});
      if (!on && document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    } catch { /* not allowed here */ }
    renderLive();
  }
  function renderLive() {
    if (!live) return;
    const list = songs();
    $("#livesong").textContent = list.length ? list[pos]?.name || "–" : byId(current)?.name || "No preset";
    $("#livepreset").textContent = list.length ? `${setlist().name} · ${pos + 1} of ${list.length} · ${byId(list[pos]?.preset)?.name || ""}` : presets.length ? `${presets.length} presets` : "Master volume and effects controls";
    const tiles = list.length
      ? list.map((s, i) => ({ n: i + 1, name: s.name, sub: byId(s.preset)?.name, on: i === pos, go: () => goSong(i) }))
      : presets.map((p, i) => ({ n: i + 1, name: p.name, on: p.id === current, go: () => load(p.id) }));
    const box = $("#livelist");
    box.replaceChildren(...tiles.map((t) => {
      const b = el("button", "tile" + (t.on ? " on" : ""));
      b.append(el("span", "n", String(t.n)), el("b", null, t.name));
      if (t.sub) b.append(el("small", null, t.sub));
      b.addEventListener("click", t.go);
      return b;
    }));
    box.querySelector(".tile.on")?.scrollIntoView({ block: "nearest", inline: "nearest" });
    paintLiveToggles();
  }
  function paintLiveToggles() {
    if (!live) return;
    const t = toggles();
    $("#livemaster").value = t.master; $("#livemasterval").value = t.master + "%";
    const box = $("#livetoggles");
    box.replaceChildren(...t.items.map((x) => {
      const b = el("button", "ltog" + (x.on ? " on" : ""), x.label);
      b.addEventListener("click", () => { x.click(); setTimeout(paintLiveToggles, 50); });
      return b;
    }));
  }
  $("#livebtn").addEventListener("click", () => setLive(true));
  $("#liveexit").addEventListener("click", () => setLive(false));
  $("#liveprev").addEventListener("click", () => step(-1));
  $("#livenext").addEventListener("click", () => step(1));
  $("#livemaster").addEventListener("input", (e) => { toggles().setMaster(+e.target.value); $("#livemasterval").value = e.target.value + "%"; });
  addEventListener("keydown", (e) => {
    if (!live || e.target.closest?.("input, select, dialog")) return;
    if (e.key === "Escape") setLive(false);
    else if (e.key === "ArrowRight" || e.key === "PageDown" || e.key === " ") { e.preventDefault(); step(1); }
    else if (e.key === "ArrowLeft" || e.key === "PageUp") { e.preventDefault(); step(-1); }
  });
  document.addEventListener("fullscreenchange", () => { if (!document.fullscreenElement && live) setLive(false); });

  render();
  // save what plays now as a preset (the assistant): a new one, or over the one with that name
  function saveAs(name) {
    let p = presets.find((x) => x.name.toLowerCase() === String(name).toLowerCase());
    if (p) p.data = capture(); else { p = { id: uid(), name: String(name), data: capture() }; presets.push(p); }
    current = p.id; save(); render(); say(`Preset “${p.name}” saved.`);
    return p;
  }
  return { step, load, saveAs, toggleLive: () => setLive(!live), refresh: paintLiveToggles, list: () => presets, current: () => current };
}
