// Cuts scripts/promo.cjs's take into the promo: from the title to the end card, without the
// waits it marked ("cut:..." up to the next mark: an engine loading, the assistant thinking),
// with short fades at each cut, a fade in and out, and the sound at streaming loudness.
//   node scripts/promo-edit.cjs [dir]      (dir holds take.mkv and marks.json; default docs/promo)
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const dir = path.resolve(process.argv[2] || path.join(__dirname, "..", "docs", "promo"));
const marks = JSON.parse(fs.readFileSync(path.join(dir, "marks.json"), "utf8"));
const at = (name) => { const m = marks.find((x) => x.name === name); if (!m) throw new Error("no mark " + name); return m.t; };

const start = Math.max(0, at("title") - 0.2), end = at("stop");
const cuts = marks.map((m, i) => m.name.startsWith("cut:") ? [m.t, marks[i + 1].t] : null).filter(Boolean);
const keep = [];
let from = start;
for (const [a, b] of cuts) { if (a > from) keep.push([from, a]); from = b; }
keep.push([from, end]);
const total = keep.reduce((s, [a, b]) => s + b - a, 0);
console.log("keeping", keep.map(([a, b]) => `${a.toFixed(2)}-${b.toFixed(2)}`).join(", "), `= ${total.toFixed(1)} s`);

const F = 0.02; // (a click-free cut)
const parts = keep.map(([a, b], i) =>
  `[0:v]trim=${a}:${b},setpts=PTS-STARTPTS[v${i}];` +
  `[0:a]atrim=${a}:${b},asetpts=PTS-STARTPTS,afade=t=in:d=${F},afade=t=out:st=${(b - a - F).toFixed(3)}:d=${F}[a${i}];`).join("");
const concat = keep.map((_, i) => `[v${i}][a${i}]`).join("") + `concat=n=${keep.length}:v=1:a=1[vc][ac];`;
const finish = `[vc]fade=t=in:d=0.6,fade=t=out:st=${(total - 1.4).toFixed(2)}:d=1.4,format=yuv420p[v];` +
  `[ac]afade=t=out:st=${(total - 1.6).toFixed(2)}:d=1.6,loudnorm=I=-14:TP=-1.2:LRA=11,aresample=48000[a]`;

const out = path.join(dir, "synthforge-promo.mp4");
execFileSync("ffmpeg", ["-hide_banner", "-v", "error", "-y", "-i", path.join(dir, "take.mkv"), "-filter_complex", parts + concat + finish,
  "-map", "[v]", "-map", "[a]", "-c:v", "libx264", "-preset", "slow", "-crf", "20", "-profile:v", "high", "-r", "30",
  "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", out], { stdio: "inherit" });
console.log("wrote", out, (fs.statSync(out).size / 1e6).toFixed(1) + " MB");
