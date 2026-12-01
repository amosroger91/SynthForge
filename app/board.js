// The pedalboard: stompboxes before the amp and after the cab (pedals.js lists them; the sound
// itself is Tone.js in the engine page, fx/fx-src.js). Knobs turn by dragging up/down (Shift
// for fine), the wheel nudges, a double-click resets. Pedals drag to reorder, across the amp
// too. A right-click on a knob or footswitch hands it to your controller: the next knob you turn or button
// you hit plays it ("pb:<pedal>:<param>" / "pb:<pedal>:on" targets in the controls map).
import { PEDALS, PEDAL_ORDER, defaults, toValue, toPos, format, newId } from "./pedals.js";
import { ART } from "./pedal-art.js";
import { paintRig, drawCables } from "./rig.js";
import { setOpen, isOpen } from "./sections.js";

const $ = (s) => document.querySelector(s);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

export function initBoard({ LS, say, get, set, onLearn, chain }) {
  // get(): the board {pre: [], post: []}; set(board): store it and send it to the sound
  const find = (id, b = get()) => { for (const lane of ["pre", "post"]) { const i = b[lane].findIndex((p) => p.id === id); if (i >= 0) return { lane, i, p: b[lane][i] }; } return null; };
  const commit = (b, rerender = true) => { set(b); if (rerender) render(); };
  const knobDef = (p, k) => PEDALS[p.type].knobs.find((x) => x[0] === k);
  const nameOf = (p) => {
    const b = get(), same = [...b.pre, ...b.post].filter((x) => x.type === p.type);
    return PEDALS[p.type].name + (same.length > 1 ? " " + (same.indexOf(p) + 1) : "");
  };

  // ---------------------------------------------------------------- drawing
  function render() {
    const b = get();
    for (const lane of ["pre", "post"]) {
      const box = $(`#board .lane[data-lane="${lane}"]`);
      box.replaceChildren(...b[lane].map(pedalEl), addTile(lane));
    }
    paintRig(chain());
    const n = b.pre.length + b.post.length, on = [...b.pre, ...b.post].filter((p) => p.on).length;
    $("#pedalsbtn").textContent = n ? `PEDALS ${on}/${n}` : "PEDALS";
    $("#pedalsbtn").classList.toggle("live", on > 0);
    renderPresets();
  }
  function pedalEl(p) {
    const def = PEDALS[p.type];
    const box = el("div", "pedal" + (p.on ? " on" : ""));
    box.dataset.id = p.id; box.dataset.type = p.type; box.draggable = true;
    // its inks: dark print on a light enclosure, light print on a dark one
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(def.color.slice(i, i + 2), 16) / 255);
    const light = 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.55;
    box.style.setProperty("--c", def.color);
    box.style.setProperty("--ink", light ? "#16171b" : "#f7f4ec");
    box.style.setProperty("--glow", light ? `color-mix(in srgb, ${def.color} 30%, #000)` : `color-mix(in srgb, ${def.color} 30%, #fff)`);
    box.classList.toggle("light", light);
    for (const c of ["tl", "tr", "bl", "br"]) box.append(el("i", "screw " + c));
    box.append(el("i", "jack in"), el("i", "jack out"));
    const head = el("header");
    head.append(el("b", null, nameOf(p)));
    const x = el("button", "x", "✕"); x.title = "remove this pedal";
    x.addEventListener("click", () => remove(p.id));
    head.append(x);
    const knobs = el("div", "knobs");
    for (const k of def.knobs) knobs.append(knobEl(p, k));
    const art = ART[p.type];
    const face = el("div", "face");
    if (art) { const g = el("div", "art"); g.innerHTML = art.svg; face.append(g, el("div", "model", art.model), el("div", "tagline", art.tag)); }
    const led = el("span", "led");
    const foot = el("button", "foot"); foot.title = "on / off (right-click: play it from your controller)";
    foot.append(el("span", "cap"));
    foot.addEventListener("click", () => toggle(p.id));
    foot.addEventListener("contextmenu", (e) => { e.preventDefault(); onLearn(`pb:${p.id}:on`, "pad", `${nameOf(p)} on/off`); });
    box.append(head, knobs, face, led, foot);
    box.addEventListener("dragstart", (e) => { if (e.target !== box) return; e.dataTransfer.setData("text/pedal", p.id); e.dataTransfer.effectAllowed = "move"; box.classList.add("dragging"); });
    box.addEventListener("dragend", () => { box.classList.remove("dragging"); document.querySelectorAll(".pedal.dropbefore, .lane.dropend").forEach((n) => n.classList.remove("dropbefore", "dropend")); });
    return box;
  }
  function knobEl(p, k) {
    const [param, label] = k;
    const w = el("div", "pk"); w.dataset.k = param;
    const dial = el("div", "dial"), val = el("span", "val");
    w.append(dial, el("span", "lbl", label), val);
    const paint = (v) => { dial.style.setProperty("--x", toPos(k, v)); val.textContent = format(k, v); };
    paint(p.params[param] ?? k[4]);
    w.title = `${label}: drag up/down (Shift: fine), wheel, double-click resets, right-click: play it from your controller`;
    const setPos = (x) => { const v = toValue(k, x); paint(v); setParam(p.id, param, v); };
    dial.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      e.preventDefault(); dial.setPointerCapture(e.pointerId);
      let x0 = toPos(k, find(p.id)?.p.params[param] ?? k[4]), y0 = e.clientY;
      const move = (ev) => {
        const span = ev.shiftKey ? 800 : 160;
        const x = Math.min(1, Math.max(0, x0 + (y0 - ev.clientY) / span));
        if (ev.shiftKey !== move.shift) { x0 = x; y0 = ev.clientY; move.shift = ev.shiftKey; }
        setPos(x);
      };
      move.shift = e.shiftKey;
      const up = () => { dial.removeEventListener("pointermove", move); dial.removeEventListener("pointerup", up); w.classList.remove("turning"); };
      dial.addEventListener("pointermove", move); dial.addEventListener("pointerup", up);
      w.classList.add("turning");
    });
    dial.addEventListener("wheel", (e) => { e.preventDefault(); setPos(toPos(k, find(p.id)?.p.params[param] ?? k[4]) + (e.deltaY < 0 ? 1 : -1) * (e.shiftKey ? 0.005 : 0.03)); }, { passive: false });
    dial.addEventListener("dblclick", () => setPos(toPos(k, k[4])));
    w.addEventListener("contextmenu", (e) => { e.preventDefault(); onLearn(`pb:${p.id}:${param}`, "knob", `${nameOf(p)} ${label}`); });
    w.paint = paint;
    return w;
  }
  function addTile(lane) {
    const t = el("button", "addpedal", "+");
    t.title = lane === "pre" ? "add a pedal before the amp" : "add a pedal after the cab";
    t.addEventListener("click", (e) => openMenu(lane, e.currentTarget));
    return t;
  }

  // ---------------------------------------------------------------- editing
  function add(lane, type) {
    const b = get();
    b[lane].push({ id: newId(), type, on: true, params: defaults(type) });
    commit(b);
    say(`${PEDALS[type].name} added ${lane === "pre" ? "before the amp" : "after the cab"}.`);
  }
  function remove(id) {
    const b = get(), f = find(id, b); if (!f) return;
    b[f.lane].splice(f.i, 1); commit(b);
  }
  function toggle(id, on) {
    const b = get(), f = find(id, b); if (!f) return;
    f.p.on = on ?? !f.p.on;
    commit(b, false);
    const box = document.querySelector(`.pedal[data-id="${id}"]`);
    if (box) box.classList.toggle("on", f.p.on);
    render();
  }
  function setParam(id, param, v) {
    const b = get(), f = find(id, b); if (!f) return;
    f.p.params[param] = v;
    commit(b, false);
  }
  function move(id, lane, before) {
    const b = get(), f = find(id, b); if (!f) return;
    const [p] = b[f.lane].splice(f.i, 1);
    let i = before ? b[lane].findIndex((x) => x.id === before) : -1;
    if (i < 0) i = b[lane].length;
    b[lane].splice(i, 0, p);
    commit(b);
  }

  // drag and drop: onto a pedal = in front of it; onto the lane's empty space = at its end
  for (const lane of document.querySelectorAll("#board .lane")) {
    lane.addEventListener("dragover", (e) => {
      if (!e.dataTransfer.types.includes("text/pedal")) return;
      e.preventDefault();
      document.querySelectorAll(".pedal.dropbefore, .lane.dropend").forEach((n) => n.classList.remove("dropbefore", "dropend"));
      const over = e.target.closest(".pedal");
      if (over && !over.classList.contains("dragging")) over.classList.add("dropbefore"); else lane.classList.add("dropend");
    });
    lane.addEventListener("dragleave", (e) => { if (!lane.contains(e.relatedTarget)) lane.classList.remove("dropend"); });
    lane.addEventListener("drop", (e) => {
      const id = e.dataTransfer.getData("text/pedal"); if (!id) return;
      e.preventDefault();
      const over = e.target.closest(".pedal");
      move(id, lane.dataset.lane, over && over.dataset.id !== id ? over.dataset.id : null);
    });
  }

  // the "add a pedal" menu
  const menu = $("#pedalmenu");
  function openMenu(lane, anchor) {
    menu.replaceChildren(...PEDAL_ORDER.map((type) => {
      const b = el("button"); b.style.setProperty("--c", PEDALS[type].color);
      b.append(el("span", "sw"), document.createTextNode(PEDALS[type].name));
      b.addEventListener("click", () => { menu.hidden = true; add(lane, type); });
      return b;
    }));
    const r = anchor.getBoundingClientRect();
    menu.style.left = Math.min(r.left, innerWidth - 220) + "px";
    menu.style.top = Math.min(r.bottom + 4, innerHeight - 420) + "px";
    menu.hidden = false;
  }
  document.addEventListener("pointerdown", (e) => { if (!menu.hidden && !menu.contains(e.target) && !e.target.closest(".addpedal")) menu.hidden = true; });

  // ---------------------------------------------------------------- saved boards
  const presets = () => LS.get("boards", {});
  function renderPresets() {
    const sel = $("#boardsel"), names = Object.keys(presets()).sort((a, b) => a.localeCompare(b));
    const cur = sel.value;
    sel.replaceChildren(new Option(names.length ? "saved boards…" : "no saved boards yet", ""), ...names.map((n) => new Option(n, n)));
    sel.value = names.includes(cur) ? cur : "";
    $("#boarddel").disabled = !sel.value;
  }
  $("#boardsel").addEventListener("change", (e) => {
    const n = e.target.value; $("#boarddel").disabled = !n;
    if (!n) return;
    const saved = presets()[n];
    commit(JSON.parse(JSON.stringify(saved)));
    $("#boardname").value = n;
    say(`Board “${n}” loaded.`);
  });
  $("#boardsave").addEventListener("click", () => {
    const n = $("#boardname").value.trim() || $("#boardsel").value;
    if (!n) { say("Name the board first (the box next to Save)."); $("#boardname").focus(); return; }
    LS.set("boards", { ...presets(), [n]: get() });
    renderPresets(); $("#boardsel").value = n; $("#boarddel").disabled = false;
    say(`Board “${n}” saved.`);
  });
  $("#boardname").addEventListener("keydown", (e) => { if (e.key === "Enter") $("#boardsave").click(); });
  $("#boarddel").addEventListener("click", () => {
    const n = $("#boardsel").value; if (!n) return;
    const all = presets(); delete all[n]; LS.set("boards", all);
    renderPresets(); say(`Board “${n}” deleted.`);
  });
  $("#boardclear").addEventListener("click", () => { commit({ pre: [], post: [] }); say("Board cleared."); });

  // ---------------------------------------------------------------- open / closed
  // the board is a section of its own (sections.js); PEDALS in the header opens it and brings it into view
  const show = (open) => setOpen("board", open, { reveal: true });
  const pressed = () => $("#pedalsbtn").setAttribute("aria-pressed", String(isOpen("board")));
  $("#pedalsbtn").addEventListener("click", () => show(!isOpen("board") || !inView()));
  const inView = () => { const r = $("#sec-board").getBoundingClientRect(), d = $("#deck").getBoundingClientRect(); return r.top >= d.top - 4 && r.top < d.bottom - 80; };
  document.addEventListener("section", (e) => { if (e.detail.id === "board") { pressed(); if (e.detail.open) requestAnimationFrame(drawCables); } });
  document.addEventListener("sectiondone", (e) => { if (e.detail.id === "board" && e.detail.open) drawCables(); });
  pressed();

  // ---------------------------------------------------------------- from a controller
  // the targets the controls map can point at, with their labels
  function targets() {
    const b = get(), knob = [], pad = [];
    for (const p of [...b.pre, ...b.post]) {
      pad.push({ id: `pb:${p.id}:on`, label: `${nameOf(p)} on/off` });
      for (const [k, label] of PEDALS[p.type].knobs) knob.push({ id: `pb:${p.id}:${k}`, label: `${nameOf(p)} ${label}` });
    }
    return { knob, pad };
  }
  function control(target, value, down) {
    const [, id, param] = target.split(":");
    const f = find(id); if (!f) return;
    if (param === "on") { if (down) { toggle(id); say(`${nameOf(f.p)} ${f.p.on ? "on" : "off"}`); } return; }
    const k = knobDef(f.p, param); if (!k || value == null) return;
    const v = toValue(k, value / 127);
    setParam(id, param, v);
    document.querySelector(`.pedal[data-id="${id}"] .pk[data-k="${param}"]`)?.paint(v);
  }

  render();
  return { render, targets, control, add, toggle, setParam, show, paintRig: () => paintRig(chain()) };
}
