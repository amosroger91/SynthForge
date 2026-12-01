// The instrument's sections (Performance, Firmware, DX7 voice editor, Amp & cab, Pedalboard,
// Controls): each folds away under its title bar, which then shows a one-line summary of what's
// inside. Open or closed is remembered per section. Folding animates the height (grid rows
// 0fr <-> 1fr) instead of display:none, so what's inside keeps running and keeps its size.
const LS = {
  get(k, d) { try { const v = localStorage.getItem("fwsynth." + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem("fwsynth." + k, JSON.stringify(v)); } catch { /* private window */ } },
};
// first run after the sections arrived: keep what the old Effects / Pedals toggles had open
const DEFAULTS = { perf: true, fw: true, engine: true, amp: LS.get("soundOpen", true), board: LS.get("boardOpen", false), controls: true };

const all = () => [...document.querySelectorAll(".sec[data-sec]")];
const byId = (id) => document.querySelector(`.sec[data-sec="${id}"]`);

function paint(sec, open, animate) {
  sec.classList.toggle("animate", !!animate);
  sec.classList.toggle("closed", !open);
  sec.querySelector(".secbtn").setAttribute("aria-expanded", String(open));
  sec.querySelector(".secbody").inert = !open;
}

export function isOpen(id) { const s = byId(id); return !!s && !s.classList.contains("closed"); }

// open or close one; `reveal` also scrolls it into view
export function setOpen(id, open, { reveal = false } = {}) {
  const sec = byId(id); if (!sec) return;
  const was = isOpen(id);
  paint(sec, open, true);
  LS.set("sec." + id, open);
  if (was !== open) sec.dispatchEvent(new CustomEvent("section", { bubbles: true, detail: { id, open } }));
  if (reveal && open) setTimeout(() => sec.scrollIntoView({ behavior: "smooth", block: "nearest" }), 60);
}

// the line shown in the title bar (mostly useful while the section is closed)
export function summary(id, text) {
  const s = byId(id)?.querySelector(".secsum");
  if (s && s.textContent !== text) { s.textContent = text; s.title = text; }
}

export function initSections() {
  for (const sec of all()) {
    const id = sec.dataset.sec;
    paint(sec, LS.get("sec." + id, DEFAULTS[id] ?? true), false);
    sec.querySelector(".secbtn").addEventListener("click", () => setOpen(id, !isOpen(id)));
    // when the fold finishes, things that measure themselves (the pedalboard's cables) redraw
    sec.querySelector(".secbody").addEventListener("transitionend", (e) => {
      if (e.target === e.currentTarget) sec.dispatchEvent(new CustomEvent("sectiondone", { bubbles: true, detail: { id, open: isOpen(id) } }));
    });
  }
  // Alt+click a title bar: fold every other section (focus on one)
  document.addEventListener("click", (e) => {
    const b = e.target.closest?.(".secbtn"); if (!b || !e.altKey) return;
    const me = b.closest(".sec").dataset.sec;
    for (const s of all()) if (s.dataset.sec !== me && getComputedStyle(s).display !== "none") setOpen(s.dataset.sec, false);
    setOpen(me, true);
  });
}
