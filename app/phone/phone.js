// SynthForge's phone controller: keys, pads, pitch bend, mod and sustain, sent to the app on the
// computer as MIDI over a WebSocket (one small binary frame per gesture, so notes land at once).
// The page's own address is the secret link; the socket lives next to it at ./ws.
"use strict";
const $ = (s) => document.querySelector(s);
const NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const store = {
  get(k, d) { try { const v = localStorage.getItem("sfphone." + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem("sfphone." + k, JSON.stringify(v)); } catch { /* private mode */ } },
};

// ---------------------------------------------------------------- the connection
let ws = null, ready = false, retry = 500, retryT = 0, computer = "";
function deviceName() {
  const ua = navigator.userAgent;
  if (/iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return "iPad";
  if (/iPhone/.test(ua)) return "iPhone";
  const m = /Android[^;)]*;\s*([^;)]+?)(?:\s+Build|\))/.exec(ua);
  if (m && m[1] && m[1] !== "K") return m[1].trim();
  return /Android/.test(ua) ? "Android phone" : "Phone";
}
function status(state, text) {
  $("#dot").className = "dot " + (state === "ok" ? "ok" : state === "wait" ? "wait" : "");
  $("#status").textContent = text;
  const cover = $("#cover");
  cover.hidden = state === "ok";
  if (state !== "ok") {
    $("#covertitle").textContent = state === "wait" ? "Connecting to SynthForge…" : "Can't reach SynthForge";
    $("#covertext").textContent = state === "wait"
      ? "Your phone has to be on the same Wi-Fi as the computer."
      : "Check that SynthForge is open, Phone is turned on there, and this phone is on the same Wi-Fi. If you made a new link in the app, scan the new code. Trying again…";
  }
}
function connect() {
  clearTimeout(retryT);
  if (ws && ws.readyState <= 1) return;
  status("wait", "Connecting…");
  const url = (location.protocol === "https:" ? "wss://" : "ws://") + location.host + location.pathname.replace(/[^/]*$/, "") + "ws";
  const s = new WebSocket(url);
  s.binaryType = "arraybuffer";
  ws = s;
  s.onopen = () => { s.send(JSON.stringify({ type: "hello", name: deviceName() })); };
  s.onmessage = (e) => {
    if (typeof e.data !== "string") return;
    let m = null; try { m = JSON.parse(e.data); } catch { return; }
    if (m.type === "welcome") { ready = true; retry = 500; computer = m.computer || ""; status("ok", "Playing SynthForge" + (computer ? " on " + computer : "")); sync(); }
  };
  s.onclose = () => {
    if (ws !== s) return;
    ready = false; ws = null;
    releaseAll(false);
    status(document.hidden ? "wait" : retry > 2000 ? "bad" : "wait", "Reconnecting…");
    if (!document.hidden) retryT = setTimeout(connect, retry);
    retry = Math.min(retry * 2, 4000);
  };
  s.onerror = () => {};
}
function send(...msgs) {
  if (!ready || !ws || ws.readyState !== 1) return;
  ws.send(new Uint8Array(msgs.flat()));
}
// put away (screen off, app switched): let go of everything, close; back: reconnect
document.addEventListener("visibilitychange", () => {
  if (document.hidden) { releaseAll(true); if (ws) { const s = ws; ws = null; ready = false; s.close(); } }
  else { retry = 500; connect(); }
});
addEventListener("pagehide", () => releaseAll(true));

// ---------------------------------------------------------------- notes
const KEYS_CH = 0, PADS_CH = 9;                       // channel 1 for keys, 10 for pads (like an MPK Mini)
const sounding = new Map();                           // pointerId -> { note, ch, el }
function noteOn(p, note, ch, vel, el) {
  noteOff(p);
  sounding.set(p, { note, ch, el });
  el?.classList.add("down");
  send([0x90 | ch, note, vel]);
  if (navigator.vibrate) try { navigator.vibrate(6); } catch { /* not allowed */ }
}
function noteOff(p, tell = true) {
  const s = sounding.get(p);
  if (!s) return;
  sounding.delete(p);
  if (![...sounding.values()].some((o) => o.el === s.el)) s.el?.classList.remove("down");
  if (tell) send([0x80 | s.ch, s.note, 0]);
}
function releaseAll(tell) {
  for (const p of [...sounding.keys()]) noteOff(p, tell);
  if (bendOn) { bendOn = null; setBend(0, tell); }
}
// how hard: lower on a key or pad plays louder, the way a real key is played nearer its front
function velocity(e, el) {
  const r = el.getBoundingClientRect();
  const y = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
  return Math.round(45 + y * 82);
}

// ---------------------------------------------------------------- keys
let octave = store.get("octave", 3);                  // the leftmost key is C<octave>
function renderKeys() {
  const box = $("#keys");
  box.replaceChildren();
  const whites = Math.max(5, Math.min(22, Math.round(box.clientWidth / 52)));
  const els = [];
  let w = 0, n = 12 * (octave + 1);
  while (w < whites) {
    const black = [1, 3, 6, 8, 10].includes(n % 12);
    const k = document.createElement("div");
    k.dataset.note = n;
    if (black) {
      k.className = "bk";
      k.style.left = `calc(${(w / whites) * 100}% - ${(0.32 / whites) * 100}%)`;
      k.style.width = `${(0.64 / whites) * 100}%`;
    } else {
      k.className = "wk";
      if (n % 12 === 0) { const b = document.createElement("b"); b.textContent = "C" + (n / 12 - 1); k.append(b); }
      w++;
    }
    els.push(k); n++;
  }
  box.append(...els);
  $("#octname").textContent = "C" + octave;
}
function keyAt(x, y) { const el = document.elementFromPoint(x, y); return el?.closest?.("#keys [data-note]") || null; }
const keysEl = $("#keys");
keysEl.addEventListener("pointerdown", (e) => {
  e.preventDefault();
  const k = keyAt(e.clientX, e.clientY);
  if (k) noteOn(e.pointerId, Number(k.dataset.note), KEYS_CH, velocity(e, k), k);
});
// slide across the keys: each finger plays the key it's on (a glissando)
keysEl.addEventListener("pointermove", (e) => {
  const s = sounding.get(e.pointerId);
  if (!s || s.ch !== KEYS_CH) return;
  const k = keyAt(e.clientX, e.clientY);
  if (!k) { noteOff(e.pointerId); return; }
  if (Number(k.dataset.note) !== s.note) noteOn(e.pointerId, Number(k.dataset.note), KEYS_CH, velocity(e, k), k);
});
for (const t of ["pointerup", "pointercancel", "lostpointercapture"]) addEventListener(t, (e) => { if (!e.target.closest?.(".strip")) noteOff(e.pointerId); });

function shift(d) {
  const o = Math.max(0, Math.min(7, octave + d));
  if (o === octave) return;
  for (const [p, s] of [...sounding]) if (s.ch === KEYS_CH) noteOff(p);
  octave = o; store.set("octave", o); renderKeys();
}
$("#octdown").addEventListener("click", () => shift(-1));
$("#octup").addEventListener("click", () => shift(1));

// ---------------------------------------------------------------- pads: 4 x 4, notes 36-51, bottom left first
const padsEl = $("#pads");
for (let row = 3; row >= 0; row--) for (let col = 0; col < 4; col++) {
  const i = row * 4 + col, p = document.createElement("div");
  p.className = "pad"; p.dataset.note = 36 + i; p.textContent = i + 1;
  padsEl.append(p);
}
padsEl.addEventListener("pointerdown", (e) => {
  e.preventDefault();
  const p = e.target.closest(".pad");
  if (p) noteOn(e.pointerId, Number(p.dataset.note), PADS_CH, velocity(e, p), p);
});

// ---------------------------------------------------------------- tabs
let tab = store.get("tab", "keys");
function showTab(t) {
  releaseAll(true);
  tab = t; store.set("tab", t);
  for (const b of document.querySelectorAll("#tabs button")) b.classList.toggle("on", b.dataset.tab === t);
  keysEl.hidden = t !== "keys"; padsEl.hidden = t !== "pads";
  $("#octbox").style.visibility = t === "keys" ? "" : "hidden";
  if (t === "keys") renderKeys();
}
for (const b of document.querySelectorAll("#tabs button")) b.addEventListener("click", () => showTab(b.dataset.tab));

// ---------------------------------------------------------------- bend, mod, sustain
// (sent at once, then at most every 8 ms while a finger keeps moving: the last position always goes)
let bendOn = null, bendV = 0, modV = store.get("mod", 0), pending = {}, lastSent = 0, flushT = 0;
function flush() {
  flushT = 0; lastSent = performance.now();
  const p = pending; pending = {};
  const out = [];
  if ("bend" in p) { const v = Math.round((p.bend + 1) * 8191.5); out.push([0xe0 | KEYS_CH, v & 127, v >> 7]); }
  if ("mod" in p) out.push([0xb0 | KEYS_CH, 1, p.mod]);
  if (out.length) send(...out);
}
function later(k, v) {
  pending[k] = v;
  if (flushT) return;
  const wait = 8 - (performance.now() - lastSent);
  if (wait <= 0) flush(); else flushT = setTimeout(flush, wait);
}
function setBend(v, tell = true) {
  bendV = v;
  const s = $("#bend"); s.style.setProperty("--v", v.toFixed(3)); s.classList.toggle("lit", Math.abs(v) > 0.02);
  if (tell) later("bend", v);
}
function setMod(v) {
  modV = v; store.set("mod", v);
  const s = $("#mod"); s.style.setProperty("--v", (v / 127).toFixed(3)); s.classList.toggle("lit", v > 2);
  later("mod", v);
}
const capture = (el, id) => { try { el.setPointerCapture(id); } catch { /* not an active pointer */ } };
function frac(e, el) { const r = el.getBoundingClientRect(); return Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)); }
const bendEl = $("#bend"), modEl = $("#mod");
bendEl.addEventListener("pointerdown", (e) => { e.preventDefault(); capture(bendEl, e.pointerId); bendOn = e.pointerId; setBend(1 - 2 * frac(e, bendEl)); });
bendEl.addEventListener("pointermove", (e) => { if (bendOn === e.pointerId) setBend(1 - 2 * frac(e, bendEl)); });
for (const t of ["pointerup", "pointercancel"]) bendEl.addEventListener(t, (e) => { if (bendOn === e.pointerId) { bendOn = null; setBend(0); } }); // springs back
let modOn = null;
modEl.addEventListener("pointerdown", (e) => { e.preventDefault(); capture(modEl, e.pointerId); modOn = e.pointerId; setMod(Math.round((1 - frac(e, modEl)) * 127)); });
modEl.addEventListener("pointermove", (e) => { if (modOn === e.pointerId) setMod(Math.round((1 - frac(e, modEl)) * 127)); });
for (const t of ["pointerup", "pointercancel"]) modEl.addEventListener(t, (e) => { if (modOn === e.pointerId) modOn = null; }); // stays where it's left

let sus = false;
$("#sus").addEventListener("click", () => {
  sus = !sus;
  $("#sus").setAttribute("aria-pressed", String(sus));
  send([0xb0 | KEYS_CH, 64, sus ? 127 : 0]);
});

$("#full").addEventListener("click", () => {
  const d = document.documentElement;
  if (document.fullscreenElement) document.exitFullscreen?.();
  else d.requestFullscreen?.().then(() => screen.orientation?.lock?.("landscape").catch(() => {})).catch(() => {});
});
document.addEventListener("contextmenu", (e) => e.preventDefault());

// ---------------------------------------------------------------- start
addEventListener("resize", () => { if (tab === "keys") { releaseAll(true); renderKeys(); } });
showTab(tab);
setBend(0, false);
{ const s = $("#mod"); s.style.setProperty("--v", (modV / 127).toFixed(3)); s.classList.toggle("lit", modV > 2); }
connect();
// a fresh connection: the computer hears where the mod strip and sustain are now
function sync() { send([0xb0 | KEYS_CH, 1, modV], [0xb0 | KEYS_CH, 64, sus ? 127 : 0]); }
