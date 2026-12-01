// Two controllers for when there's no MIDI one: the computer's own keyboard, and a phone on the
// same Wi-Fi (its page and WebSocket are served by phone-main.cjs). Both arrive like any MIDI
// controller (through the shell's handle()), so they play, show on the keyboard and can be bound.
const $ = (s) => document.querySelector(s);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

// ---------------------------------------------------------------- computer keyboard
// Two rows like a piano: A W S E D F T G Y H U J K O L P ; ' = C to F a bit over an octave up
// (by key position, so it works on AZERTY and QWERTZ too). Z / X octave down / up, C / V softer /
// harder. Never while typing in a text field, or with Ctrl, Alt or ⌘ held.
export const QWERTY = ["KeyA", "KeyW", "KeyS", "KeyE", "KeyD", "KeyF", "KeyT", "KeyG", "KeyY", "KeyH", "KeyU", "KeyJ", "KeyK", "KeyO", "KeyL", "KeyP", "Semicolon", "Quote"];
const LABELS = ["A", "W", "S", "E", "D", "F", "T", "G", "Y", "H", "U", "J", "K", "O", "L", "P", ";", "'"];
const VELS = [30, 50, 70, 90, 110, 127];
const SOURCE = "qwerty", DEV = "Computer keyboard";

function typing(t) {
  if (!t || !t.tagName) return false;
  if (t.isContentEditable) return true;
  const tag = t.tagName.toLowerCase();
  if (tag === "textarea") return true;               // (a dropdown keeps focus after a pick: keys still play, not type-ahead)
  return tag === "input" && !["range", "checkbox", "radio", "button", "color", "file", "submit", "reset"].includes((t.type || "").toLowerCase());
}

export function initInputs({ handle, releaseSource, frame, hint, LS }) {
  let on = LS.get("qwerty.on", true), octave = LS.get("qwerty.octave", 4), vel = LS.get("qwerty.vel", 4);
  const down = new Map();                               // key code -> note
  const btn = $("#qwertybtn");
  const lowest = () => 12 * (octave + 1);
  function paint() {
    btn.classList.toggle("lit", on);
    btn.setAttribute("aria-pressed", String(on));
    btn.textContent = on ? `⌨ C${octave}` : "⌨ off";
    btn.title = on
      ? `Play from the computer keyboard: A W S E D F T G Y H U J K O L P ; ' are the keys from C${octave}, Z / X octave down / up, C / V softer / harder (velocity ${VELS[vel]}). Click to turn off.`
      : "Computer keyboard is off: click to play SynthForge with A–K (Z / X octave).";
    label();
  }
  // the letters on the on-screen keys they play
  function label() {
    for (const k of document.querySelectorAll("#keys [data-qwerty]")) { k.removeAttribute("data-qwerty"); }
    if (!on) return;
    QWERTY.forEach((_, i) => document.querySelector(`#keys [data-note="${lowest() + i}"]`)?.setAttribute("data-qwerty", LABELS[i]));
  }
  new MutationObserver(label).observe($("#keys"), { childList: true });
  function letGo() {
    for (const [code, n] of down) handle([0x80, n, 0], DEV, SOURCE), down.delete(code);
  }
  function say(t) { hint.textContent = t; }
  function keydown(e) {
    if (!on || e.ctrlKey || e.altKey || e.metaKey || typing(e.target)) return;
    if (document.body.classList.contains("arming") && (e.key === "Escape" || e.key === "Backspace" || e.key === "Delete")) return;
    const code = e.code;
    if (code === "KeyZ" || code === "KeyX") {
      e.preventDefault(); if (e.repeat) return;
      letGo();
      octave = Math.max(0, Math.min(7, octave + (code === "KeyZ" ? -1 : 1)));
      LS.set("qwerty.octave", octave); paint();
      say(`Computer keyboard: A plays C${octave}.`);
      return;
    }
    if (code === "KeyC" || code === "KeyV") {
      e.preventDefault(); if (e.repeat) return;
      vel = Math.max(0, Math.min(VELS.length - 1, vel + (code === "KeyC" ? -1 : 1)));
      LS.set("qwerty.vel", vel); paint();
      say(`Computer keyboard: velocity ${VELS[vel]}.`);
      return;
    }
    const i = QWERTY.indexOf(code);
    if (i < 0) return;
    e.preventDefault();
    if (e.repeat || down.has(code)) return;
    const n = lowest() + i;
    if (n > 127) return;
    down.set(code, n);
    handle([0x90, n, VELS[vel]], DEV, SOURCE);
  }
  function keyup(e) {
    const n = down.get(e.code);
    if (n === undefined) return;
    down.delete(e.code);
    handle([0x80, n, 0], DEV, SOURCE);
  }
  function listen(w) {
    w.addEventListener("keydown", keydown);
    w.addEventListener("keyup", keyup);
    w.addEventListener("blur", letGo);
  }
  listen(window);
  // the DX7 editor is a page of its own: keys pressed while one of its sliders has focus play too
  frame.addEventListener("load", () => { try { if (frame.contentWindow.location.pathname.includes("/dx7/")) listen(frame.contentWindow); } catch { /* another origin */ } });
  document.addEventListener("visibilitychange", () => { if (document.hidden) letGo(); });
  btn.addEventListener("click", () => {
    on = !on; LS.set("qwerty.on", on);
    if (!on) letGo();
    paint();
  });
  paint();

  // ---------------------------------------------------------------- phone over Wi-Fi
  const native = window.fwsynthNative?.phone;
  const dlg = $("#phonedlg"), pbtn = $("#phonebtn");
  const names = new Map();                              // id -> name
  let st = null, pick = LS.get("phone.addr", "");
  function count() {
    $("#phonelabel").textContent = names.size ? `Phone · ${names.size}` : "Phone";
    pbtn.classList.toggle("on", names.size > 0);
  }
  if (!native) { pbtn.hidden = true; return { qwerty: () => ({ on, octave, velocity: VELS[vel] }) }; }
  native.onMidi(({ id, bytes }) => handle(bytes, names.get(id) || "Phone", "phone:" + id));
  native.onEvent((m) => {
    if (m.type === "join") { names.set(m.id, m.name); say(`${m.name} connected: play away.`); }
    if (m.type === "leave") { names.delete(m.id); releaseSource("phone:" + m.id); say(`${m.name} disconnected.`); }
    count();
    if (dlg.open) refresh();
  });
  function render() {
    $("#phoneon").checked = !!st?.on;
    const body = $("#phonebody"), msg = $("#phonemsg");
    body.hidden = !st?.running;
    msg.textContent = st?.on && !st.running ? "Couldn't open the connection: " + (st.error || "unknown error") : !st?.on ? "Off: no phone can connect." : "";
    if (!st?.running) return;
    const urls = st.urls.filter((u) => !u.virtual).length ? st.urls.filter((u) => !u.virtual) : st.urls;
    const sel = $("#phoneaddr");
    sel.replaceChildren(...urls.map((u) => { const o = el("option", null, `${u.ip} (${u.name})`); o.value = u.ip; return o; }));
    $("#phoneaddrrow").hidden = urls.length < 2;
    const u = urls.find((x) => x.ip === pick) || urls[0];
    if (!u) {
      $("#phoneqr").replaceChildren(el("p", "dim", "This computer isn't on a network. Connect it to Wi-Fi first."));
      $("#phoneurl").textContent = ""; return;
    }
    sel.value = u.ip;
    $("#phoneqr").innerHTML = u.svg;                    // (made in the main process from our own URL)
    $("#phoneurl").textContent = u.url;
    $("#phonelist").replaceChildren(...(st.phones.length
      ? [el("b", null, "Connected: "), document.createTextNode(st.phones.map((p) => p.name).join(", "))]
      : [el("span", "dim", "No phone connected yet.")]));
  }
  async function refresh() { st = await native.state(); render(); }
  pbtn.addEventListener("click", async () => { await refresh(); dlg.showModal(); });
  $("#phoneclose").addEventListener("click", () => dlg.close());
  $("#phoneon").addEventListener("change", async (e) => { st = await native.set(e.target.checked); render(); });
  $("#phoneaddr").addEventListener("change", (e) => { pick = e.target.value; LS.set("phone.addr", pick); render(); });
  $("#phonecopy").addEventListener("click", () => window.fwsynthNative.copy($("#phoneurl").textContent));
  $("#phonerenew").addEventListener("click", async () => { st = await native.renew(); render(); say("New phone link: phones with the old one are disconnected. Scan the new code."); });
  native.state().then((s) => { st = s; for (const p of s.phones) names.set(p.id, p.name); count(); });

  return {
    qwerty: () => ({ on, octave, velocity: VELS[vel], lowest: lowest() }),
    phone: async (o) => { if (o && "on" in o) st = await native.set(!!o.on); else st = await native.state(); if (dlg.open) render(); return st; },
    openPhone: async () => { await refresh(); if (!dlg.open) dlg.showModal(); },
  };
}
