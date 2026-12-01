// Each pedal's face: a model name, a silkscreened tagline and its graphic (inline SVG, 120x64,
// drawn in the pedal's ink colours: --ink is the print, --glow the accent). Original artwork.
const W = (body) => `<svg viewBox="0 0 120 64" aria-hidden="true">${body}</svg>`;
const wave = (y, amp, period, phase = 0, x0 = 4, x1 = 116) => {
  let d = `M${x0} ${y + amp * Math.sin(phase)}`;
  for (let x = x0 + 2; x <= x1; x += 2) d += ` L${x} ${(y + amp * Math.sin(((x - x0) / period) * 2 * Math.PI + phase)).toFixed(1)}`;
  return d;
};

export const ART = {
  comp: { model: "SQUEEZE", tag: "optical compressor", svg: W(`
    <path d="M6 32 H34 L44 10 L50 54 L56 18 L60 46 L64 26 L68 38 L72 30 L76 34 H114" fill="none" stroke="var(--glow)" stroke-width="3" stroke-linejoin="round"/>
    <path d="M30 8 L44 22 M30 56 L44 42 M90 8 L76 22 M90 56 L76 42" stroke="var(--ink)" stroke-width="3" stroke-linecap="round"/>
    <path d="M44 22 l-8 0 M44 22 l0 -8 M44 42 l-8 0 M44 42 l0 8 M76 22 l8 0 M76 22 l0 -8 M76 42 l8 0 M76 42 l0 8" stroke="var(--ink)" stroke-width="3" stroke-linecap="round"/>`) },
  gate: { model: "SILENCER", tag: "noise gate", svg: W(`
    <rect x="14" y="6" width="92" height="52" rx="4" fill="none" stroke="var(--ink)" stroke-width="2.5"/>
    ${[22, 34, 46, 58, 70, 82, 94].map((x) => `<line x1="${x}" y1="6" x2="${x}" y2="58" stroke="var(--ink)" stroke-width="3"/>`).join("")}
    <path d="${wave(32, 9, 14, 0, 2, 20)}" fill="none" stroke="var(--glow)" stroke-width="2.5"/>
    <path d="M100 32 H118" stroke="var(--glow)" stroke-width="2.5"/>`) },
  drive: { model: "SCORCHER", tag: "tube-style overdrive", svg: W(`
    <path d="M60 60 C34 60 26 44 34 30 C36 40 42 42 44 38 C40 26 48 14 58 4 C58 18 70 22 70 34 C74 30 74 24 72 20 C86 32 90 60 60 60 Z" fill="var(--glow)"/>
    <path d="M60 60 C48 60 44 50 50 42 C52 48 56 48 56 44 C56 38 60 32 64 28 C64 38 72 42 70 50 C68 56 66 60 60 60 Z" fill="var(--ink)" opacity=".85"/>`) },
  crush: { model: "8-BIT HERO", tag: "bit crusher", svg: W(`
    ${Array.from({ length: 14 }, (_, i) => { const h = Math.round(Math.abs(Math.sin(i * 0.55)) * 5) * 8 + 8; return `<rect x="${6 + i * 8}" y="${58 - h}" width="7" height="${h}" fill="${i % 3 ? "var(--ink)" : "var(--glow)"}"/>`; }).join("")}
    <path d="${wave(26, 18, 56, 3.4)}" fill="none" stroke="#fff" stroke-width="1.5" opacity=".6"/>`) },
  fuzz: { model: "FUZZ BOMB", tag: "silicon fuzz", svg: W(`
    <path d="M60 4 L66 22 L84 10 L76 28 L98 26 L80 38 L100 50 L76 46 L80 62 L64 48 L56 62 L52 46 L30 56 L42 40 L20 34 L42 28 L28 12 L50 22 Z" fill="var(--glow)" stroke="var(--ink)" stroke-width="2.5" stroke-linejoin="round"/>
    <circle cx="60" cy="34" r="9" fill="var(--ink)"/>`) },
  wah: { model: "QUACK", tag: "envelope wah", svg: W(`
    <path d="M10 50 Q30 50 40 30 T70 18 Q90 16 110 38" fill="none" stroke="var(--glow)" stroke-width="4" stroke-linecap="round"/>
    <path d="M10 56 Q34 56 48 38 T84 28 Q98 28 110 50" fill="none" stroke="var(--ink)" stroke-width="2.5" stroke-linecap="round" opacity=".8"/>
    <circle cx="70" cy="18" r="4" fill="var(--ink)"/>`) },
  filter: { model: "SWEEPER", tag: "auto-filter", svg: W(`
    <path d="M6 20 H62 Q74 20 78 8 Q84 0 88 30 L100 58" fill="none" stroke="var(--glow)" stroke-width="3.5" stroke-linejoin="round"/>
    <path d="M30 50 h50 m-8 -6 l8 6 l-8 6" fill="none" stroke="var(--ink)" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>`) },
  chorus: { model: "DEEP BLUE", tag: "stereo chorus", svg: W(`
    <path d="${wave(22, 8, 40, 0)}" fill="none" stroke="var(--glow)" stroke-width="3"/>
    <path d="${wave(32, 8, 40, 1.2)}" fill="none" stroke="var(--ink)" stroke-width="3" opacity=".85"/>
    <path d="${wave(42, 8, 40, 2.4)}" fill="none" stroke="var(--glow)" stroke-width="3" opacity=".7"/>`) },
  phaser: { model: "VORTEX", tag: "4-stage phaser", svg: W(`
    ${[26, 20, 14, 8].map((r, i) => `<circle cx="60" cy="32" r="${r}" fill="none" stroke="${i % 2 ? "var(--ink)" : "var(--glow)"}" stroke-width="3" stroke-dasharray="${r * 2} ${r}" transform="rotate(${i * 40} 60 32)"/>`).join("")}
    <circle cx="60" cy="32" r="3" fill="var(--ink)"/>`) },
  tremolo: { model: "SHIVER", tag: "optical tremolo", svg: W(`
    ${Array.from({ length: 26 }, (_, i) => { const h = 6 + Math.abs(Math.sin(i / 4)) * 46; return `<rect x="${6 + i * 4.2}" y="${32 - h / 2}" width="2.6" height="${h}" rx="1.3" fill="${i % 2 ? "var(--ink)" : "var(--glow)"}"/>`; }).join("")}`) },
  vibrato: { model: "WOBBLER", tag: "pitch vibrato", svg: W(`
    <path d="${wave(32, 20, 22, 0)}" fill="none" stroke="var(--glow)" stroke-width="4" stroke-linecap="round"/>
    <path d="${wave(32, 10, 22, 0.5)}" fill="none" stroke="var(--ink)" stroke-width="2" opacity=".8"/>`) },
  delay: { model: "ECHO CHAMBER", tag: "digital delay", svg: W(`
    ${[0, 1, 2, 3, 4].map((i) => `<circle cx="${18 + i * 22}" cy="32" r="${14 - i * 2.4}" fill="none" stroke="var(--glow)" stroke-width="3" opacity="${1 - i * 0.18}"/>`).join("")}
    <circle cx="18" cy="32" r="5" fill="var(--ink)"/>`) },
  pingpong: { model: "RICOCHET", tag: "ping-pong delay", svg: W(`
    <path d="M8 10 L36 54 L62 10 L88 54 L112 10" fill="none" stroke="var(--glow)" stroke-width="3" stroke-dasharray="6 4" stroke-linejoin="round"/>
    ${[[36, 54], [62, 10], [88, 54]].map(([x, y], i) => `<circle cx="${x}" cy="${y}" r="${6 - i}" fill="var(--ink)"/>`).join("")}
    <rect x="2" y="4" width="4" height="56" fill="var(--ink)"/><rect x="114" y="4" width="4" height="56" fill="var(--ink)"/>`) },
  room: { model: "STUDIO B", tag: "room reverb", svg: W(`
    <path d="M10 58 V20 L60 4 L110 20 V58 Z" fill="none" stroke="var(--ink)" stroke-width="3" stroke-linejoin="round"/>
    ${[10, 18, 26].map((r, i) => `<path d="M${60 - r} 46 A${r} ${r} 0 0 1 ${60 + r} 46" fill="none" stroke="var(--glow)" stroke-width="3" opacity="${1 - i * 0.25}"/>`).join("")}
    <circle cx="60" cy="46" r="3" fill="var(--glow)"/>`) },
  hall: { model: "CATHEDRAL", tag: "hall reverb", svg: W(`
    <path d="M18 60 V30 Q18 8 40 8 Q60 8 60 30 Q60 8 80 8 Q102 8 102 30 V60" fill="none" stroke="var(--ink)" stroke-width="3"/>
    <path d="M30 60 V32 Q30 18 40 18 Q50 18 50 32 V60 M70 60 V32 Q70 18 80 18 Q90 18 90 32 V60" fill="none" stroke="var(--glow)" stroke-width="3"/>
    <circle cx="60" cy="42" r="5" fill="var(--glow)"/>`) },
  eq: { model: "SCULPTOR", tag: "3-band EQ", svg: W(`
    ${[[20, 18], [42, 36], [64, 12], [86, 30], [104, 22]].map(([x, y]) => `<line x1="${x}" y1="6" x2="${x}" y2="58" stroke="var(--ink)" stroke-width="2.5" opacity=".7"/><rect x="${x - 7}" y="${y}" width="14" height="9" rx="2" fill="var(--glow)" stroke="var(--ink)" stroke-width="1.5"/>`).join("")}`) },
  pitch: { model: "SHIFTER", tag: "pitch shifter", svg: W(`
    <path d="M20 50 L44 14 L68 50" fill="none" stroke="var(--glow)" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M60 14 L84 50 L108 14" fill="none" stroke="var(--ink)" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>
    <text x="60" y="62" font-size="9" font-weight="900" text-anchor="middle" fill="var(--ink)">± 12</text>`) },
  widener: { model: "PANORAMA", tag: "stereo widener", svg: W(`
    <path d="M60 32 L8 8 M60 32 L8 56 M60 32 L112 8 M60 32 L112 56" stroke="var(--glow)" stroke-width="3" stroke-linecap="round"/>
    <path d="M14 4 L4 6 L8 15 M14 60 L4 58 L8 49 M106 4 L116 6 L112 15 M106 60 L116 58 L112 49" fill="none" stroke="var(--ink)" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
    <circle cx="60" cy="32" r="7" fill="var(--ink)"/>`) },
  limiter: { model: "BRICKWALL", tag: "peak limiter", svg: W(`
    ${[0, 1, 2].flatMap((r) => [0, 1, 2, 3].map((c) => `<rect x="${70 + c * 12 - (r % 2) * 6}" y="${8 + r * 17}" width="11" height="15" fill="var(--ink)" stroke="var(--glow)" stroke-width="1"/>`)).join("")}
    <path d="${wave(32, 20, 26, 0, 4, 64)}" fill="none" stroke="var(--glow)" stroke-width="3"/>`) },
};
