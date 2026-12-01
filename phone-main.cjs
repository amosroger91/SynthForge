// Phone as a controller: a phone on the same Wi-Fi opens a page (from the QR code in the app) and
// plays SynthForge over a WebSocket, as a MIDI device. Off until you turn it on in the app. The
// server listens on the local network (not just this computer), so everything sits behind a
// secret link: /p/<token>/ is the page, /p/<token>/ws its socket; anything else is "not found".
// "New link" makes a new token, which disconnects every phone that had the old one.
// The WebSocket is written here (RFC 6455, a page's few-byte frames) rather than pulled in: each
// note is one binary frame of 1-3 MIDI messages, sent with Nagle off so nothing waits to batch.
const http = require("node:http");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const qrcode = require("qrcode-generator");

const PAGE = path.join(__dirname, "app", "phone");
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".svg": "image/svg+xml", ".webmanifest": "application/manifest+json" };
const GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
const MAX_PHONES = 8;

let file = null, cfg = { on: false, token: "" }, server = null, port = 0, error = "", send = () => {};
const phones = new Map(); // id -> { name, socket, alive }
let nextId = 1, pinger = 0;

function save() { try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(cfg)); } catch { /* read-only profile */ } }
const newToken = () => crypto.randomBytes(18).toString("base64url");

// this computer's addresses on the local network: Wi-Fi and Ethernet first, virtual adapters
// (Hyper-V, WSL, VirtualBox, VPNs) last, since a phone can't reach those
function addresses() {
  const out = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const a of list || []) {
      if (a.family !== "IPv4" || a.internal || a.address.startsWith("169.254.")) continue;
      const virtual = /vEthernet|virtual|vmware|vbox|hyper-v|wsl|loopback|bluetooth|tailscale|zerotier|vpn|docker/i.test(name);
      const wifi = /wi-?fi|wlan|wireless/i.test(name);
      out.push({ name, ip: a.address, rank: virtual ? 2 : wifi ? 0 : 1 });
    }
  }
  return out.sort((a, b) => a.rank - b.rank);
}

// a QR code as an SVG: dark squares on white with a quiet zone, so any phone camera reads it
function qrSvg(text) {
  const q = qrcode(0, "M");
  q.addData(text); q.make();
  const n = q.getModuleCount(), m = 3;
  let d = "";
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += `M${c + m} ${r + m}h1v1h-1z`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n + 2 * m} ${n + 2 * m}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}

function state() {
  const urls = server && port ? addresses().map((a) => {
    const url = `http://${a.ip}:${port}/p/${cfg.token}/`;
    return { name: a.name, ip: a.ip, url, svg: qrSvg(url), virtual: a.rank === 2 };
  }) : [];
  return { on: cfg.on, running: !!server, port, error, urls, phones: [...phones].map(([id, p]) => ({ id, name: p.name })) };
}

// ---------------------------------------------------------------- WebSocket
function frame(op, payload) {
  const len = payload.length;
  const head = len < 126 ? Buffer.from([0x80 | op, len]) : Buffer.from([0x80 | op, 126, len >> 8, len & 255]);
  return Buffer.concat([head, payload]);
}
function sendText(p, obj) { if (!p.socket.destroyed) p.socket.write(frame(1, Buffer.from(JSON.stringify(obj)))); }

// one binary frame: channel messages only (notes, aftertouch, CC, program, pressure, bend); no
// sysex or system messages from a web page
function midiOf(buf) {
  const msgs = [];
  for (let i = 0; i < buf.length;) {
    const st = buf[i];
    if (st < 0x80 || st >= 0xf0) break;
    const len = (st & 0xf0) === 0xc0 || (st & 0xf0) === 0xd0 ? 2 : 3;
    const m = [...buf.subarray(i, i + len)];
    if (m.length < len || m.slice(1).some((b) => b > 0x7f)) break;
    msgs.push(m); i += len;
  }
  return msgs;
}

function accept(req, socket) {
  const key = req.headers["sec-websocket-key"];
  if (!key || phones.size >= MAX_PHONES) { socket.end("HTTP/1.1 503 Service Unavailable\r\n\r\n"); return; }
  const acceptKey = crypto.createHash("sha1").update(key + GUID).digest("base64");
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${acceptKey}\r\n\r\n`);
  socket.setNoDelay(true);
  socket.setKeepAlive(true, 5000);
  const id = nextId++;
  const p = { name: "Phone", socket, alive: true, joined: false };
  phones.set(id, p);
  let buf = Buffer.alloc(0);
  const leave = () => {
    if (!phones.has(id)) return;
    phones.delete(id);
    send("phone-event", { type: "leave", id, name: p.name });
  };
  socket.on("data", (chunk) => {
    buf = Buffer.concat([buf, chunk]);
    while (buf.length >= 2) {
      const op = buf[0] & 15, masked = buf[1] & 0x80;
      let len = buf[1] & 0x7f, off = 2;
      if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); off = 4; }
      else if (len === 127) { socket.destroy(); return; }            // (no phone sends 64 KB)
      if (!masked || len > 4096) { socket.destroy(); return; }       // a browser always masks
      if (buf.length < off + 4 + len) return;
      const mask = buf.subarray(off, off + 4), data = Buffer.from(buf.subarray(off + 4, off + 4 + len));
      for (let i = 0; i < data.length; i++) data[i] ^= mask[i & 3];
      buf = buf.subarray(off + 4 + len);
      p.alive = true;
      if (op === 2) { if (p.joined) for (const bytes of midiOf(data)) send("phone-midi", { id, bytes }); }
      else if (op === 1) {
        let m = null; try { m = JSON.parse(data.toString("utf8")); } catch { /* not JSON */ }
        if (m?.type === "hello" && !p.joined) {
          p.name = String(m.name || "Phone").replace(/[^\p{L}\p{N} ._'()-]/gu, "").slice(0, 40) || "Phone";
          p.joined = true;
          sendText(p, { type: "welcome", computer: os.hostname(), id });
          send("phone-event", { type: "join", id, name: p.name });
        }
      } else if (op === 8) { socket.end(frame(8, Buffer.alloc(0))); leave(); return; }
      else if (op === 9) socket.write(frame(10, data));
    }
  });
  socket.on("close", leave);
  socket.on("error", leave);
}

// a phone that went to sleep without saying goodbye: no answer to two pings, and its notes are let go
function ping() {
  for (const [, p] of phones) {
    if (!p.alive) { p.socket.destroy(); continue; }
    p.alive = false;
    if (!p.socket.destroyed) p.socket.write(frame(9, Buffer.alloc(0)));
  }
}

// ---------------------------------------------------------------- the server
function route(url) {
  const m = /^\/p\/([A-Za-z0-9_-]+)\/(.*)$/.exec(url.pathname);
  if (!m || !cfg.token || m[1].length !== cfg.token.length || !crypto.timingSafeEqual(Buffer.from(m[1]), Buffer.from(cfg.token))) return null;
  return m[2];
}

function start() {
  if (server) return Promise.resolve();
  error = "";
  const s = http.createServer((req, res) => {
    const rest = route(new URL(req.url, "http://x"));
    if (rest === null || req.method !== "GET") { res.writeHead(404, { "Content-Type": "text/plain" }).end("not found"); return; }
    const f = path.normalize(path.join(PAGE, rest || "index.html"));
    if (!f.startsWith(PAGE + path.sep)) { res.writeHead(404).end(); return; }
    fs.readFile(f, (err, data) => {
      if (err) { res.writeHead(404).end("not found"); return; }
      res.writeHead(200, { "Content-Type": TYPES[path.extname(f)] || "application/octet-stream", "Cache-Control": "no-cache", "Referrer-Policy": "no-referrer", "X-Content-Type-Options": "nosniff" });
      res.end(data);
    });
  });
  s.on("upgrade", (req, socket) => {
    const rest = route(new URL(req.url, "http://x"));
    if (rest !== "ws" || (req.headers.upgrade || "").toLowerCase() !== "websocket") { socket.end("HTTP/1.1 404 Not Found\r\n\r\n"); return; }
    accept(req, socket);
  });
  const want = process.env.FWSYNTH_TEST ? 0 : 47832;
  return new Promise((ok) => {
    s.once("error", (e) => {
      if (e.code === "EADDRINUSE" && want) { s.listen(0, "0.0.0.0", () => { server = s; port = s.address().port; ok(); }); return; }
      error = e.message; ok();
    });
    s.listen(want, "0.0.0.0", () => { server = s; port = s.address().port; ok(); });
  }).then(() => { if (server && !pinger) pinger = setInterval(ping, 4000); });
}

function stop() {
  for (const [, p] of phones) p.socket.destroy();
  if (server) server.close();
  server = null; port = 0;
  clearInterval(pinger); pinger = 0;
}

function init(userData, sender) {
  file = path.join(userData, "phone.json");
  send = sender;
  try { cfg = { ...cfg, ...JSON.parse(fs.readFileSync(file, "utf8")) }; } catch { /* first run */ }
  if (!cfg.token) { cfg.token = newToken(); save(); }
  if (cfg.on) start();
}

async function set(on) {
  cfg.on = !!on; save();
  if (on) await start(); else stop();
  return state();
}

async function renew() {
  cfg.token = newToken(); save();
  for (const [, p] of phones) p.socket.destroy();
  return state();
}

module.exports = { init, set, renew, state };
