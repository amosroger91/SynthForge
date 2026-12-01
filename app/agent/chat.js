// The assistant panel: a chat that can see and drive the whole app (tools.js), with any model:
// Ollama on this computer (a Qwen picked for the GPU, downloaded here, or any model already
// pulled), Claude, ChatGPT, Gemini, or an OpenAI-compatible server. The model calls go through
// the main process (agent/agent-main.cjs), which holds the API keys.
import { makeTools, OVERVIEW } from "./tools.js";

const $ = (s) => document.querySelector(s);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
// a little markdown: **bold**, `code`, lists, paragraphs
const md = (s) => esc(s).replace(/`([^`]+)`/g, "<code>$1</code>").replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>")
  .replace(/^\s*[-*] (.+)$/gm, "<li>$1</li>").replace(/(<li>.*<\/li>\n?)+/g, (m) => `<ul>${m}</ul>`).replace(/\n{2,}/g, "<br><br>").replace(/\n/g, "<br>");
const gb = (b) => (b / 2 ** 30).toFixed(1) + " GB";

export function initAgent(api) {
  const nat = window.fwsynthNative?.agent;
  const tools = makeTools({ ...api, onTones: (list, query, loaded) => toneCards(list, query, loaded) });
  // MCP clients (Claude Desktop, Claude Code...) reach the same tools through the main process
  window.fwsynthAgent = {
    tools: () => tools.schemas(),
    showTones: (list, query, loaded) => toneCards(list, query, loaded), // (the check scripts)
    call: async (name, args, from) => {
      const r = await tools.call(name, args);
      if (from === "mcp") { logTool({ name, args }, r, "mcp"); api.say(`MCP: ${label({ name, args })}${r.error ? " – " + r.error : ""}`); }
      return r;
    },
  };
  const panel = $("#agent"), log = $("#aglog"), input = $("#aginput"), sendBtn = $("#agsend");
  if (!nat) { $("#agentbtn").hidden = true; return { tools }; }

  // ---------------------------------------------------------------- open / closed
  const show = (open) => {
    panel.hidden = !open; document.body.classList.toggle("agent-open", open);
    $("#agentbtn").setAttribute("aria-pressed", String(open));
    try { localStorage.setItem("fwsynth.agentOpen", JSON.stringify(open)); } catch { /* private */ }
    if (open) { refreshConfig(); input.focus(); }
    dispatchEvent(new Event("resize"));
  };
  $("#agentbtn").addEventListener("click", () => show(panel.hidden));
  $("#agclose").addEventListener("click", () => show(false));
  try { if (JSON.parse(localStorage.getItem("fwsynth.agentOpen") || "false")) show(true); } catch { /* private */ }

  // ---------------------------------------------------------------- the conversation
  let history = [], busy = null;
  const system = () => `${OVERVIEW}

You are SynthForge's built-in assistant. You can see and change everything in the app through your tools: answer questions about what things are and do, and when the user asks for something (a sound, an effect, a change), do it with the tools rather than describing how. Look at get_state before changing a sound, make the change, then say in a sentence or two what you did (pedal names, key settings). When the user names or describes an amp, a pedal capture or a cab, find it on TONE3000 (search_tone3000, then load_tone3000 the best match) instead of settling for a library tone that doesn't match. When they describe an instrument a Community firmware could be (a drum machine, a granular pad, an acid bass...), search_firmwares and set_firmware the best match; Never answer a question about SynthForge's own features from general knowledge: it has its own ways (recording goes through Setup › Send to and the "SynthForge" recording device, for example), so look them up with what_is or help first. For "what is this / what does it do / where is it / how do I" about anything in the window (a button, knob, menu, light, section or dialog), call what_is (or describe_ui for the whole layout) and answer from it: say where it is (e.g. Header › Metronome ▾) and what it does, in the user's terms. For music theory (chords, scales, keys, progressions, intervals) use music_theory for exact notes rather than counting semitones yourself, explain briefly, and offer to play it. To play notes, use play_notes, play_sequence (melodies, riffs, progressions in time) or hold_notes / release_notes. For "give me a ... sound", combine the engine (DX7 patch edits or a firmware), pedals and amp/cab as fits; play_notes lets you audition it. Knob values are in real units (seconds, Hz, dB, 0..1 mix). Keep replies short and plain. The engine now: ${api.mode() === "fm1" ? "Community firmware (fm1)" : "DX7"}.`;
  const label = (c) => {
    const a = c.args || {};
    const what = a.type || a.id || a.name || a.firmware || a.mode || a.model || a.ir || a.section || a.topic || (a.notes ? a.notes.join(" ") : "") || (a.percent != null ? a.percent + "%" : "");
    return c.name.replace(/_/g, " ") + (what ? ": " + what : "");
  };
  function bubble(role, html) {
    const b = el("div", "msg " + role); b.innerHTML = html; log.append(b); log.scrollTop = log.scrollHeight; return b;
  }
  function logTool(c, r, from) {
    const chip = el("div", "toolchip" + (r?.error ? " err" : r ? " ok" : " run") + (from ? " " + from : ""));
    chip.append(el("i"), el("span", null, (from === "mcp" ? "MCP · " : "") + label(c)));
    if (r?.error) chip.title = r.error;
    log.append(chip); log.scrollTop = log.scrollHeight;
    return (res) => { chip.className = "toolchip " + (res.error ? "err" : "ok"); if (res.error) { chip.title = res.error; chip.append(el("small", null, res.error)); } };
  }
  // tones from TONE3000, shown as TONE3000 asks: picture, gear, format, creator, their branding
  function toneCards(list, query, loaded) {
    const box = el("div", "t3kcards" + (loaded ? " loaded" : ""));
    const head = el("div", "t3khead");
    head.append(Object.assign(el("img"), { src: "t3k/tone3000.svg", alt: "TONE3000" }),
      el("span", null, loaded ? "Loaded from TONE3000" : `${list.length} result${list.length === 1 ? "" : "s"}${query ? ` for “${query}”` : ""}`),
      Object.assign(el("a", null, "Browse TONE3000 ↗"), { href: "https://www.tone3000.com", target: "_blank", rel: "noopener" }));
    box.append(head);
    for (const t of list) {
      const a = Object.assign(el("a", "t3kcard"), { href: t.url, target: "_blank", rel: "noopener", title: t.description || t.title });
      const by = el("span", "by");
      if (t.avatar) by.append(Object.assign(el("img"), { src: t.avatar, alt: "" }));
      by.append(document.createTextNode(t.by || "unknown"));
      const info = el("div");
      info.append(el("b", null, t.title), el("small", null, [t.gear, t.format === "ir" ? "IR" : "NAM", t.downloads != null ? t.downloads.toLocaleString() + " downloads" : ""].filter(Boolean).join(" · ")), by);
      a.append(Object.assign(el("img", "art"), { src: t.image || "t3k/t3k.svg", alt: "", loading: "lazy" }), info);
      box.append(a);
    }
    log.append(box); log.scrollTop = log.scrollHeight;
  }
  const setBusy = (on) => {
    sendBtn.textContent = on ? "Stop" : "Send"; sendBtn.classList.toggle("stop", !!on);
    panel.classList.toggle("busy", !!on);
  };
  async function send(text) {
    history.push({ role: "user", text });
    bubble("user", md(text));
    const id = "c" + Date.now(); busy = id; setBusy(true);
    const thinking = bubble("assistant pending", "<span class=dots><i></i><i></i><i></i></span>");
    try {
      for (let turn = 0; turn < 20 && busy === id; turn++) {
        const r = await nat.chat(id, { system: system(), messages: history, tools: tools.schemas() });
        if (busy !== id) break;
        if (!r.ok) { if (r.error !== "stopped") bubble("assistant error", esc(r.error)); break; }
        history.push({ role: "assistant", text: r.text, calls: r.calls, raw: r.raw });
        if (r.text) log.insertBefore(Object.assign(el("div", "msg assistant"), { innerHTML: md(r.text) }), thinking);
        if (!r.calls.length) break;
        for (const c of r.calls) {
          const done = logTool(c); log.append(thinking);
          const res = await tools.call(c.name, c.args);
          done(res);
          history.push({ role: "tool", id: c.id, name: c.name, result: res.ok ? res.result : { error: res.error }, error: !res.ok });
        }
        log.append(thinking); log.scrollTop = log.scrollHeight;
      }
    } finally { thinking.remove(); if (busy === id) busy = null; setBusy(false); }
  }
  $("#agform").addEventListener("submit", (e) => {
    e.preventDefault();
    if (busy) { nat.stop(busy); busy = null; setBusy(false); return; }
    const t = input.value.trim(); if (!t) return;
    input.value = ""; send(t);
  });
  input.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); $("#agform").requestSubmit(); } e.stopPropagation(); });
  input.addEventListener("keyup", (e) => e.stopPropagation());
  $("#agnew").addEventListener("click", () => { if (busy) { nat.stop(busy); busy = null; } history = []; log.replaceChildren(); greet(); });
  for (const b of document.querySelectorAll("#agent .suggest")) b.addEventListener("click", () => { if (!busy) send(b.textContent); });
  function greet() {
    const g = bubble("assistant intro", "Ask me what anything here is, or tell me what to do. I can add and tweak pedals, set the amp and cab, load firmwares or DX7 patches, edit the DX7's operators, play notes, and save presets.");
    const s = el("div", "suggestions");
    for (const t of ["Add a big hall reverb after the cab", "Give me a warm electric piano", "What does the Feedback knob do?", "What's on my pedalboard?"]) {
      const b = el("button", "suggest", t); b.type = "button"; b.addEventListener("click", () => { if (!busy) send(t); }); s.append(b);
    }
    g.append(s);
  }
  greet();

  // ---------------------------------------------------------------- the model: settings
  const S = $("#agsettings");
  let cfg = null;
  $("#agmodel").addEventListener("click", () => { S.hidden = !S.hidden; if (!S.hidden) renderSettings(); });
  async function refreshConfig() {
    cfg = await nat.config();
    const p = cfg.provider, m = cfg.models[p] || (p === "anthropic" ? "claude-opus-5-5" : "");
    $("#agmodel").textContent = (m || "pick a model") + " ▾";
    $("#agmodel").title = cfg.providers[p] + (m ? " · " + m : "") + ": change the model";
    $("#agmodel").classList.toggle("unset", !m);
    if (!m && S.hidden) { S.hidden = false; renderSettings(); }
  }
  const row = (labelText, ...kids) => { const r = el("label", "agrow"); r.append(el("span", null, labelText), ...kids); return r; };
  async function renderSettings() {
    cfg = await nat.config();
    const p = cfg.provider;
    S.replaceChildren();
    const prov = el("select"); for (const [k, n] of Object.entries(cfg.providers)) prov.append(new Option(n, k)); prov.value = p;
    prov.addEventListener("change", async () => { await nat.set({ provider: prov.value }); await refreshConfig(); renderSettings(); });
    S.append(row("Model from", prov));
    if (p === "ollama") await ollamaSettings();
    else {
      if (p === "compat") {
        const base = el("input"); base.value = cfg.bases.compat; base.placeholder = "http://127.0.0.1:1234/v1"; base.spellcheck = false;
        base.addEventListener("change", async () => { const r = await nat.set({ base: { provider: p, url: base.value } }); if (!r.ok) note(r.error); else models(); });
        S.append(row("Server", base));
      }
      const key = el("input"); key.type = "password"; key.placeholder = cfg.keys[p] ? `saved (${cfg.keys[p]}): paste to replace` : p === "compat" ? "API key (if it needs one)" : "API key";
      key.autocomplete = "off"; key.spellcheck = false;
      const save = el("button", null, "Save"); save.type = "button";
      save.addEventListener("click", async () => { await nat.set({ key: { provider: p, value: key.value } }); key.value = ""; await refreshConfig(); renderSettings(); });
      const k = el("div", "agline"); k.append(key, save);
      S.append(row("Key", k));
      const links = { anthropic: "https://console.anthropic.com/settings/keys", openai: "https://platform.openai.com/api-keys", gemini: "https://aistudio.google.com/apikey" };
      if (links[p]) { const a = el("a", "aglink", "get a key ↗"); a.href = links[p]; a.target = "_blank"; a.rel = "noopener"; S.append(a); }
      S.append(el("small", "agdim", "Keys stay on this computer, encrypted, and are only sent to that provider."));
      S.append(row("Model", modelPicker()));
      models();
    }
    S.append(mcpBox());
  }
  const note = (t) => { let n = S.querySelector(".agnote"); if (!n) { n = el("div", "agnote"); S.append(n); } n.textContent = t; };
  function modelPicker() {
    const wrap = el("div", "agline");
    const sel = el("select", "agmodels"); const custom = el("input", "agcustom"); custom.placeholder = "or type a model id"; custom.spellcheck = false;
    const cur = cfg.models[cfg.provider] || (cfg.provider === "anthropic" ? "claude-opus-5-5" : "");
    sel.append(new Option(cur || "loading…", cur)); custom.value = "";
    const pick = async (id) => { if (!id) return; await nat.set({ model: { provider: cfg.provider, id } }); refreshConfig(); };
    sel.addEventListener("change", () => pick(sel.value));
    custom.addEventListener("change", () => pick(custom.value.trim()));
    wrap.append(sel, custom);
    return wrap;
  }
  async function models() {
    const sel = S.querySelector(".agmodels"); if (!sel) return;
    const r = await nat.models(cfg.provider);
    const cur = cfg.models[cfg.provider] || (cfg.provider === "anthropic" ? "claude-opus-5-5" : "");
    sel.replaceChildren();
    if (!r.models.length) sel.append(new Option(r.error ? "couldn't list models: type one →" : cfg.keys[cfg.provider] || cfg.provider === "compat" ? "no models found" : "save a key to list models", cur));
    for (const m of r.models) sel.append(new Option(m, m));
    if (cur && !r.models.includes(cur)) sel.prepend(new Option(cur, cur));
    sel.value = cur || sel.options[0]?.value || "";
    if (!cur && r.models[0]) { await nat.set({ model: { provider: cfg.provider, id: r.models[0] } }); refreshConfig(); }
    if (r.error) note(r.error);
  }

  // ---------------------------------------------------------------- Ollama: what's here, the GPU, the Qwen download
  let gpuInfo = null, pulling = null;
  async function ollamaSettings() {
    const status = el("div", "agstatus", "Looking for Ollama…"); S.append(status);
    const st = await nat.ollama();
    if (!st.installed) {
      status.innerHTML = `Ollama isn't installed. It runs models on this computer, free and private: install it from <a href="https://ollama.com/download" target="_blank" rel="noopener">ollama.com ↗</a>, then come back here.`;
      return;
    }
    if (!st.running) {
      status.textContent = "Ollama is installed but not running. ";
      const b = el("button", null, "Start Ollama"); b.type = "button";
      b.addEventListener("click", async () => { b.disabled = true; b.textContent = "Starting…"; const r = await nat.ollamaStart(); if (r.error) note(r.error); renderSettings(); });
      status.append(b); return;
    }
    status.textContent = `Ollama ${st.version} is running · ${st.models.length} model${st.models.length === 1 ? "" : "s"} here`;
    // the models already pulled
    const sel = el("select"); const cur = cfg.models.ollama || "";
    if (!st.models.length) sel.append(new Option("none yet: download the recommended one below", ""));
    for (const m of st.models) sel.append(new Option(`${m.id}${m.params ? " · " + m.params : ""} · ${gb(m.size)}`, m.id));
    sel.value = st.models.some((m) => m.id === cur) ? cur : "";
    if (!sel.value && st.models[0]) { sel.value = st.models[0].id; await nat.set({ model: { provider: "ollama", id: sel.value } }); refreshConfig(); }
    sel.addEventListener("change", async () => { await nat.set({ model: { provider: "ollama", id: sel.value } }); refreshConfig(); });
    S.append(row("Model", sel));
    // the GPU and the Qwen that fits it
    const box = el("div", "agqwen", "Checking your GPU…"); S.append(box);
    gpuInfo ||= await nat.gpu();
    const { gpu, pick, all } = gpuInfo, have = st.models.some((m) => m.id === pick.id);
    box.replaceChildren();
    box.append(el("div", "agdim", `${gpu.name}${gpu.vram ? ` · ${gpu.vram.toFixed(0)} GB video memory` : ""} · ${gpu.ram} GB RAM`));
    const head = el("div", "agpick"); head.innerHTML = `Best Qwen for it: <b>${esc(pick.id)}</b> <small>${pick.size} GB download · ${esc(pick.why)}</small>`;
    box.append(head);
    const other = el("select", "agother"); for (const q of all) other.append(new Option(`${q.id} · ${q.size} GB`, q.id)); other.value = pick.id;
    const dl = el("button", "agdl", have ? "Use it" : "Download"); dl.type = "button";
    const bar = el("div", "agbar"); bar.hidden = true; bar.append(el("i"), el("span"));
    const pickNow = () => st.models.some((m) => m.id === other.value);
    other.addEventListener("change", () => { dl.textContent = pickNow() ? "Use it" : "Download"; });
    dl.addEventListener("click", async () => {
      const id = other.value;
      if (pulling) { nat.pullCancel(pulling); return; }
      if (pickNow()) { await nat.set({ model: { provider: "ollama", id } }); refreshConfig(); renderSettings(); return; }
      pulling = id; dl.textContent = "Cancel"; bar.hidden = false;
      const off = nat.onPull((m) => {
        if (m.model !== id) return;
        const pct = m.total ? (m.completed || 0) / m.total : 0;
        bar.querySelector("i").style.width = (pct * 100).toFixed(1) + "%";
        bar.querySelector("span").textContent = m.total ? `${m.status} · ${gb(m.completed || 0)} of ${gb(m.total)}` : m.status || "";
      });
      const r = await nat.pull(id);
      off(); pulling = null;
      if (r.ok) { await nat.set({ model: { provider: "ollama", id } }); await refreshConfig(); renderSettings(); }
      else { bar.querySelector("span").textContent = r.error === "cancelled" ? "Download cancelled." : "Download failed: " + r.error; dl.textContent = "Download"; }
    });
    const line = el("div", "agline"); line.append(other, dl);
    box.append(line, bar);
  }

  // ---------------------------------------------------------------- MCP: drive SynthForge from Claude Desktop / Claude Code
  function mcpBox() {
    const d = el("details", "agmcp");
    d.append(el("summary", null, "Use from Claude Desktop, Claude Code or any MCP client"));
    d.append(el("p", "agdim", "SynthForge is an MCP server too: the same tools, while the app is open. Add it to your MCP client's config:"));
    const b1 = el("button", null, "Copy MCP config (JSON)"), b2 = el("button", null, "Copy Claude Code command");
    for (const b of [b1, b2]) b.type = "button";
    b1.addEventListener("click", async () => { const m = await nat.mcp(); await window.fwsynthNative.copy(m.json); b1.textContent = "Copied ✓"; });
    b2.addEventListener("click", async () => { const m = await nat.mcp(); await window.fwsynthNative.copy(m.claudeCode); b2.textContent = "Copied ✓"; });
    const l = el("div", "agline"); l.append(b1, b2); d.append(l);
    return d;
  }

  return { tools, show };
}
