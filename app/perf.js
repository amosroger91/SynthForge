// Performance presets, setlists and live mode.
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

  // ---------------------------------------------------------------- a small "name it" box (no window.prompt in the app)
  function ask(title, value = "") {
    let dlg = $("#askdlg");
    if (!dlg) {
      dlg = el("dialog"); dlg.id = "askdlg";
      dlg.innerHTML = `<form method="dialog"><h3></h3><input spellcheck="false"><footer><span class="spacer"></span><button value="">Cancel</button><button value="ok" class="on">OK</button></footer></form>`;
      document.body.append(dlg);
    }
    dlg.querySelector("h3").textContent = title;
    const input = dlg.querySelector("input"); input.value = value;
    return new Promise((ok) => {
      dlg.onclose = () => ok(dlg.returnValue === "ok" && input.value.trim() ? input.value.trim() : null);
      dlg.returnValue = ""; dlg.showModal(); input.select();
    });
  }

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
    if (!presets.length) { say("No performance presets yet: Save one first."); return; }
    const i = presets.findIndex((p) => p.id === current);
    return load(presets[(i + d + presets.length) % presets.length].id);
  }
  function goSong(i) { const list = songs(); if (!list[i]) return; pos = i; save(); load(list[i].preset, `${setlist().name} ${i + 1}/${list.length}: ${list[i].name}`); }

  // ---------------------------------------------------------------- the bar
  function render() {
    const sel = $("#perfsel");
    sel.replaceChildren(new Option(presets.length ? "— pick a preset —" : "no presets yet: Save as…", ""), ...presets.map((p) => new Option(p.name, p.id)));
    sel.value = byId(current) ? current : "";
    $("#perfsave").disabled = !byId(current); $("#perfdel").disabled = !byId(current);
    const ss = $("#setsel");
    ss.replaceChildren(new Option(setlists.length ? "no setlist (all presets)" : "no setlists yet", ""), ...setlists.map((s) => new Option(s.name, s.id)));
    ss.value = setlist() ? setId : "";
    const list = songs();
    $("#perfnow").textContent = list.length ? `${pos + 1}/${list.length} ${list[pos]?.name || ""}` : byId(current)?.name || "–";
    renderLive();
  }
  $("#perfsel").addEventListener("change", (e) => {
    if (!e.target.value) return;
    const i = songs().findIndex((s) => s.preset === e.target.value);
    if (i >= 0) pos = i;
    load(e.target.value); e.target.blur();
  });
  $("#perfsave").addEventListener("click", () => {
    const p = byId(current); if (!p) return;
    p.data = capture(); save(); say(`Preset “${p.name}” saved.`);
  });
  $("#perfnew").addEventListener("click", async () => {
    const name = await ask("Name this performance preset", byId(current) ? byId(current).name + " 2" : "");
    if (!name) return;
    const p = { id: uid(), name, data: capture() };
    presets.push(p); current = p.id; save(); render();
    say(`Preset “${name}” saved: the engine, firmware or patch, both chains, the pedals and your controls.`);
  });
  $("#perfdel").addEventListener("click", () => {
    const p = byId(current); if (!p) return;
    presets = presets.filter((x) => x !== p); current = ""; save(); render(); say(`Preset “${p.name}” deleted.`);
  });
  $("#setsel").addEventListener("change", (e) => { setId = e.target.value; pos = 0; save(); render(); if (songs().length) goSong(0); e.target.blur(); });
  $("#perfprev").addEventListener("click", () => step(-1));
  $("#perfnext").addEventListener("click", () => step(1));

  // ---------------------------------------------------------------- the setlist editor
  const dlg = $("#setdlg");
  function editRender() {
    const pick = $("#setpick");
    pick.replaceChildren(...setlists.map((s) => new Option(s.name, s.id)));
    pick.value = setId || setlists[0]?.id || "";
    const sl = setlists.find((s) => s.id === pick.value);
    $("#setname").value = sl?.name || ""; $("#setname").disabled = $("#setdellist").disabled = $("#setadd").disabled = !sl;
    $("#setsongs").replaceChildren(...(sl?.songs || []).map((song, i) => {
      const li = el("li");
      const name = el("input"); name.value = song.name; name.placeholder = "song"; name.spellcheck = false;
      name.addEventListener("input", () => { song.name = name.value; save(); render(); });
      const ps = el("select");
      ps.replaceChildren(new Option("— preset —", ""), ...presets.map((p) => new Option(p.name, p.id))); ps.value = song.preset || "";
      ps.addEventListener("change", () => { song.preset = ps.value; save(); render(); });
      const mv = (d) => { const j = i + d; if (j < 0 || j >= sl.songs.length) return; [sl.songs[i], sl.songs[j]] = [sl.songs[j], sl.songs[i]]; save(); editRender(); render(); };
      const up = el("button", null, "↑"), dn = el("button", null, "↓"), x = el("button", null, "✕");
      up.type = dn.type = x.type = "button";
      up.onclick = () => mv(-1); dn.onclick = () => mv(1); x.onclick = () => { sl.songs.splice(i, 1); save(); editRender(); render(); };
      li.append(name, ps, up, dn, x);
      return li;
    }));
  }
  $("#setedit").addEventListener("click", () => {
    if (!presets.length) { say("Save a performance preset or two first: a setlist puts presets in song order."); return; }
    if (!setlists.length) { setlists.push({ id: uid(), name: "My setlist", songs: [] }); setId = setlists[0].id; save(); render(); }
    editRender(); dlg.showModal();
  });
  $("#setpick").addEventListener("change", (e) => { setId = e.target.value; pos = 0; save(); editRender(); render(); });
  $("#setname").addEventListener("input", (e) => { const sl = setlists.find((s) => s.id === $("#setpick").value); if (sl) { sl.name = e.target.value; save(); render(); } });
  $("#setnewlist").addEventListener("click", () => { const s = { id: uid(), name: "Setlist " + (setlists.length + 1), songs: [] }; setlists.push(s); setId = s.id; pos = 0; save(); editRender(); render(); });
  $("#setdellist").addEventListener("click", () => { setlists = setlists.filter((s) => s.id !== $("#setpick").value); setId = setlists[0]?.id || ""; pos = 0; save(); editRender(); render(); });
  $("#setadd").addEventListener("click", () => {
    const sl = setlists.find((s) => s.id === $("#setpick").value); if (!sl) return;
    sl.songs.push({ name: "Song " + (sl.songs.length + 1), preset: current || presets[0]?.id || "" }); save(); editRender(); render();
  });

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
    $("#livepreset").textContent = list.length ? `${setlist().name} · ${pos + 1} of ${list.length} · ${byId(list[pos]?.preset)?.name || ""}` : presets.length ? `${presets.length} presets` : "Save performance presets to switch between them here";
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
