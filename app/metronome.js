// A separate AudioContext sends clicks only to Hear on. It can never connect to
// the engine's fwsynthFinal / Send to graph, and survives engine restarts.
const clamp = (v, lo, hi, fallback) => Number.isFinite(Number(v)) ? Math.min(hi, Math.max(lo, Math.round(Number(v)))) : fallback;

export class Metronome {
  constructor({ getSink, onChange = () => {}, onBeat = () => {}, settings = {} }) {
    this.getSink = getSink; this.onChange = onChange; this.onBeat = onBeat;
    this.settings = { bpm: clamp(settings.bpm ?? 120, 30, 300, 120), beats: clamp(settings.beats ?? 4, 1, 12, 4), volume: clamp(settings.volume ?? 30, 0, 100, 30) };
    this.ctx = null; this.output = null; this.running = false; this.starting = false; this.epoch = 0;
    this.voices = new Set(); this.flashes = new Set(); this.beat = 0;
  }
  async setOutput() {
    if (!this.ctx) return;
    const sink = this.getSink();
    if (!sink.available) { this.stop(); throw new Error("Choose speakers or headphones under Hear on in Setup."); }
    if (this.ctx.sinkId !== sink.id) {
      try {
        if (!this.ctx.setSinkId) throw new Error("This audio device cannot be selected for the metronome.");
        await this.ctx.setSinkId(sink.id);
      } catch (error) { this.stop(); throw error; }
    }
  }
  async start() {
    if (this.running || this.starting) return;
    if (!this.getSink().available) throw new Error("Choose speakers or headphones under Hear on in Setup.");
    const epoch = ++this.epoch;
    this.starting = true; this.onChange();
    try {
      if (!this.ctx) {
        this.ctx = new AudioContext({ latencyHint: "interactive" });
        this.output = this.ctx.createGain(); this.output.connect(this.ctx.destination);
      }
      await this.setOutput(); await this.ctx.resume();
      if (epoch !== this.epoch) return;
      this.running = true; this.output.gain.setValueAtTime(this.settings.volume / 100 * 0.3, this.ctx.currentTime);
      this.next = this.ctx.currentTime + 0.04; this.beat = 0;
      this.schedule(); this.timer = setInterval(() => this.schedule(), 25);
    } catch (e) { this.stop(); throw e; }
    finally { this.starting = false; this.onChange(); }
  }
  cancelClicks() {
    for (const id of this.flashes) clearTimeout(id);
    this.flashes.clear();
    for (const { osc, gain } of this.voices) {
      gain.gain.cancelScheduledValues(this.ctx.currentTime); gain.gain.setValueAtTime(0, this.ctx.currentTime);
      try { osc.stop(); } catch { /* already ended */ }
    }
    this.voices.clear();
  }
  stop() {
    ++this.epoch; this.running = false; this.starting = false;
    clearInterval(this.timer); this.cancelClicks(); this.onChange();
  }
  async toggle() { if (this.running || this.starting) this.stop(); else await this.start(); }
  set(patch) {
    const before = this.settings;
    this.settings = {
      bpm: clamp(patch.bpm ?? before.bpm, 30, 300, before.bpm),
      beats: clamp(patch.beats ?? before.beats, 1, 12, before.beats),
      volume: clamp(patch.volume ?? before.volume, 0, 100, before.volume),
    };
    if (this.output) this.output.gain.setTargetAtTime(this.settings.volume / 100 * 0.3, this.ctx.currentTime, 0.01);
    if (this.running && (before.bpm !== this.settings.bpm || before.beats !== this.settings.beats)) {
      this.cancelClicks(); this.next = this.ctx.currentTime + 0.04; this.beat = 0; this.schedule();
    }
    this.onChange();
  }
  schedule() {
    if (!this.running) return;
    const now = this.ctx.currentTime, step = 60 / this.settings.bpm;
    // Skip missed beats after a stalled UI instead of emitting a burst of clicks.
    if (this.next < now) {
      const skipped = Math.ceil((now - this.next) / step);
      this.next += skipped * step; this.beat = (this.beat + skipped) % this.settings.beats;
    }
    while (this.next < now + 0.1) {
      const time = this.next, beat = this.beat;
      const osc = this.ctx.createOscillator(), gain = this.ctx.createGain();
      osc.type = "triangle"; osc.frequency.value = beat === 0 ? 1500 : 1000;
      gain.gain.setValueAtTime(0, time); gain.gain.linearRampToValueAtTime(1, time + 0.002);
      gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.055);
      osc.connect(gain); gain.connect(this.output);
      const voice = { osc, gain }; this.voices.add(voice);
      osc.onended = () => { osc.disconnect(); gain.disconnect(); this.voices.delete(voice); };
      osc.start(time); osc.stop(time + 0.06);
      const id = setTimeout(() => { this.flashes.delete(id); if (this.running) this.onBeat(beat); }, Math.max(0, (time - now) * 1000));
      this.flashes.add(id); this.next += step; this.beat = (beat + 1) % this.settings.beats;
    }
  }
  state() { return { ...this.settings, running: this.running, starting: this.starting, sinkId: this.ctx?.sinkId ?? null }; }
}

export function initMetronome({ LS, getSink, say, onChange }) {
  const $ = s => document.querySelector(s);
  const clock = new Metronome({ getSink, settings: LS.get("metronome", {}),
    onBeat: beat => {
      const el = $("#metrobeat"); el.textContent = `${beat + 1}/${clock.settings.beats}`;
      el.classList.toggle("accent", beat === 0); el.animate([{ opacity: 1 }, { opacity: 0.4 }], { duration: 180, fill: "forwards" });
    },
    onChange: () => {
      const s = clock.state(); LS.set("metronome", clock.settings);
      $("#metrotoggle").setAttribute("aria-pressed", String(s.running));
      $("#metrotoggle").textContent = s.starting ? "Starting…" : "Metronome";
      $("#metrobpm").value = s.bpm; $("#metrobeats").value = s.beats;
      $("#metrovolume").value = s.volume; $("#metrovolumeval").value = `${s.volume}%`;
      if (!s.running) $("#metrobeat").textContent = "–";
      onChange?.();
    },
  });
  $("#metrotoggle").addEventListener("click", () => clock.toggle().catch(e => say("Metronome: " + e.message)));
  $("#metrobpm").addEventListener("change", e => clock.set({ bpm: e.target.value }));
  $("#metrobeats").addEventListener("change", e => clock.set({ beats: e.target.value }));
  $("#metrovolume").addEventListener("input", e => clock.set({ volume: e.target.value }));
  const menu = $("#metromenu"), button = $("#metrosettings");
  const close = () => { menu.hidden = true; button.setAttribute("aria-expanded", "false"); };
  button.addEventListener("click", () => { menu.hidden = !menu.hidden; button.setAttribute("aria-expanded", String(!menu.hidden)); });
  document.addEventListener("pointerdown", e => { if (!e.target.closest("#metrocontrols")) close(); });
  document.addEventListener("keydown", e => { if (e.key === "Escape" && !menu.hidden) { close(); button.focus(); } });
  addEventListener("beforeunload", () => { clock.stop(); clock.ctx?.close(); });
  clock.onChange();
  return clock;
}
