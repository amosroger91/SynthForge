// The rig on the pedalboard floor, drawn as a signal path: a cable comes in from off the left edge
// labelled with what's playing (the firmware, the DX7 patch, or the aux input), runs through each
// pedal before the amp, into an amp head and its cab (each with the tone's own picture from
// TONE3000 framed in its grille), through the pedals after the cab, and out. The amp and cab
// show only while they're on.
const $ = (s) => document.querySelector(s);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const SVG = "http://www.w3.org/2000/svg";

// one TONE3000 credit line: creator · licence, linking to the tone (TONE3000 asks for both)
function credit(t) {
  const c = el("div", "credit");
  if (t.user) {
    const a = el("a", null, t.user); a.href = t.url || "https://www.tone3000.com"; a.target = "_blank"; a.rel = "noopener"; a.title = "this tone on TONE3000";
    c.append("by ", a);
    if (t.license) c.append(" · " + t.license.toUpperCase());
    const m = el("img", "t3k"); m.src = "t3k/t3k.svg"; m.alt = "TONE3000"; c.append(m);
  } else if (t.file) c.append("from " + t.file);
  return c;
}
// the tone's picture in a frame (or an engraved plate when it has none: a file of your own)
function framed(t, kind) {
  const f = el("div", "frame");
  if (t.image) { const i = el("img"); i.src = t.image; i.alt = t.name; i.draggable = false; i.onload = () => requestAnimationFrame(drawCables); f.append(i); }
  else f.append(el("span", "noimg", kind === "amp" ? "NAM" : "IR"));
  return f;
}

function ampHead(t) {
  const h = el("div", "amphead");
  h.title = `Amp model: ${t.name}`;
  const panel = el("div", "panel");
  panel.append(el("i", "jackin"));
  for (const n of ["GAIN", "BASS", "MID", "TREB", "VOL"]) { const k = el("span", "chick"); k.append(el("i"), el("b", null, n)); panel.append(k); }
  panel.append(el("i", "lamp"));
  const grille = el("div", "grille");
  grille.append(framed(t, "amp"));
  h.append(el("div", "handle"), panel, grille, el("div", "plate", t.name), credit(t));
  return h;
}
function cab(t) {
  const c = el("div", "cab");
  c.title = `Cab / room IR: ${t.name}`;
  const grille = el("div", "grille");
  grille.append(framed(t, "cab"));
  c.append(grille, el("div", "plate", t.name), credit(t), el("i", "jackout"));
  for (const k of ["tl", "tr", "bl", "br"]) c.append(el("i", "corner " + k));
  return c;
}

export function paintRig(ch) {
  // what plays into the board
  const src = $("#boardsrc");
  src.replaceChildren();
  const plug = el("div", "srctag " + (ch.source?.kind || "synth"));
  plug.append(el("span", "ico", ch.source?.kind === "aux" ? "🎸" : "🎹"), el("b", null, ch.source?.label || "Synth"), el("small", null, ch.source?.kind === "aux" ? "audio input" : ch.source?.sub || "synth"));
  src.append(plug);
  const rig = $("#rig");
  rig.replaceChildren();
  if (ch.amp) rig.append(ampHead(ch.amp));
  if (ch.cab) rig.append(cab(ch.cab));
  rig.classList.toggle("empty", !ch.amp && !ch.cab);
  rig.title = !ch.amp && !ch.cab ? "Amp and cab are off: turn them on in the sound bar" : "";
  requestAnimationFrame(drawCables);
}

// ---------------------------------------------------------------- the cables
// Between each piece's output and the next one's input, a cable that hangs a little. Drawn in
// an SVG under the pieces, in the floor's own scrolling coordinates.
export function drawCables() {
  const floor = $("#board .floor");
  if (!floor || floor.closest(".sec.closed") || !floor.offsetParent) return;
  let svg = floor.querySelector("svg.cables");
  if (!svg) { svg = document.createElementNS(SVG, "svg"); svg.classList.add("cables"); floor.prepend(svg); }
  const fr = floor.getBoundingClientRect();
  const W = floor.scrollWidth, H = floor.scrollHeight;
  svg.setAttribute("width", W); svg.setAttribute("height", H); svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  const at = (e, side, dy) => { const r = e.getBoundingClientRect(); return [(side === "l" ? r.left : r.right) - fr.left + floor.scrollLeft, r.top - fr.top + floor.scrollTop + dy]; };
  // the chain in order: [element, input point, output point]
  const nodes = [];
  const src = $("#boardsrc .srctag");
  if (src) { const r = src.getBoundingClientRect(); nodes.push({ out: [r.right - fr.left + floor.scrollLeft, r.top - fr.top + floor.scrollTop + r.height / 2], on: true }); }
  const pedals = (lane) => [...floor.querySelectorAll(`.lane[data-lane="${lane}"] .pedal`)];
  for (const p of pedals("pre")) nodes.push({ in: at(p, "l", 50), out: at(p, "r", 50), on: p.classList.contains("on") });
  const head = floor.querySelector(".amphead"), cabEl = floor.querySelector(".cab");
  if (head) nodes.push({ in: at(head.querySelector(".jackin"), "l", 6), out: cabEl ? null : at(head, "r", 40), on: true, head });
  if (cabEl) nodes.push({ in: head ? null : at(cabEl, "l", 40), out: at(cabEl.querySelector(".jackout"), "r", 6), on: true, cab: cabEl });
  for (const p of pedals("post")) nodes.push({ in: at(p, "l", 50), out: at(p, "r", 50), on: p.classList.contains("on") });
  const out = floor.querySelector(".outtag");
  if (out) nodes.push({ in: at(out, "l", out.getBoundingClientRect().height / 2), on: true });

  const parts = [];
  const cable = ([x1, y1], [x2, y2], cls) => {
    const sag = Math.min(70, 18 + Math.abs(x2 - x1) * 0.25 + Math.max(0, Math.abs(y2 - y1) * 0.2));
    const d = `M${x1} ${y1} C${x1 + 18} ${y1 + sag}, ${x2 - 18} ${y2 + sag}, ${x2} ${y2}`;
    parts.push(`<g class="cable ${cls}"><path class="jacket" d="${d}"/><path class="core" d="${d}"/><path class="flow" d="${d}"/>`
      + `<rect class="plug" x="${x1 - 1}" y="${y1 - 4}" width="9" height="8" rx="2"/><rect class="plug" x="${x2 - 8}" y="${y2 - 4}" width="9" height="8" rx="2"/></g>`);
  };
  if (src) { // the input cable runs in from off the left edge to the tag's plug
    const r = src.getBoundingClientRect(), y = r.top - fr.top + floor.scrollTop + r.height / 2, x = r.left - fr.left + floor.scrollLeft;
    const d = `M${floor.scrollLeft - 40} ${y + 26} C${x - 40} ${y + 26}, ${x - 30} ${y}, ${x} ${y}`;
    parts.push(`<g class="cable input"><path class="jacket" d="${d}"/><path class="core" d="${d}"/><path class="flow" d="${d}"/><rect class="plug" x="${x - 8}" y="${y - 4}" width="9" height="8" rx="2"/></g>`);
  }
  for (let i = 0; i + 1 < nodes.length; i++) {
    const a = nodes[i], b = nodes[i + 1];
    if (a.head && b.cab) { // the speaker cable: from the back of the head down into the cab
      const hr = a.head.getBoundingClientRect(), cr = b.cab.getBoundingClientRect();
      const x = hr.right - fr.left + floor.scrollLeft - 14, y1 = hr.top - fr.top + floor.scrollTop + 30, y2 = cr.top - fr.top + floor.scrollTop + 40;
      parts.push(`<g class="cable speaker"><path class="jacket" d="M${x} ${y1} C${x + 34} ${y1 + 10}, ${x + 34} ${y2 - 10}, ${x} ${y2}"/><path class="core" d="M${x} ${y1} C${x + 34} ${y1 + 10}, ${x + 34} ${y2 - 10}, ${x} ${y2}"/></g>`);
      continue;
    }
    if (a.out && b.in) cable(a.out, b.in, i === 0 ? "input" : "");
  }
  svg.innerHTML = `<defs><linearGradient id="plug" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f2f4f6"/><stop offset=".5" stop-color="#8b9198"/><stop offset="1" stop-color="#d6d9dd"/></linearGradient></defs>` + parts.join("");
}
addEventListener("resize", () => requestAnimationFrame(drawCables));
