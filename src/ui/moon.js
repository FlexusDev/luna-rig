/**
 * LUNA's sign: three nested crescents, each a circle with a circle bitten out: centre and radius of both, in parts of the sign's
 * width (GFX_MOON in the FM-1's gfx.c). Outer, middle, inner.
 */
export const CRESCENTS = [
  [0.4962, 0.4788, 0.5, 0.5235, 0.4066, 0.4709],
  [0.5403, 0.3906, 0.3868, 0.4932, 0.3383, 0.368],
  [0.4389, 0.2964, 0.2998, 0.489, 0.2766, 0.286],
];
/** The middle of the outer circle: what everything turns and breathes about. */
export const MIDDLE = [0.4962, 0.4788];

/** One crescent, the sign's middle at 0 and its width 1. @param {number[]} m */
function crescent([a, b, r, p, q, t]) {
  const path = new Path2D(), d = Math.hypot(p - a, q - b), way = Math.atan2(q - b, p - a);
  const outer = Math.acos((r * r + d * d - t * t) / (2 * d * r)), inner = Math.acos((t * t + d * d - r * r) / (2 * d * t));
  path.arc(a - MIDDLE[0], b - MIDDLE[1], r, way + outer, way - outer); // the long way round, away from the bite
  path.arc(p - MIDDLE[0], q - MIDDLE[1], t, way + Math.PI + inner, way + Math.PI - inner, true);
  path.closePath();
  return path;
}

/** The lit part of a moon of radius 1: 1 full, 0.5 half, 0 dark; it goes from the right. @param {number} lit */
function phase(lit) {
  const path = new Path2D(), x = 1 - 2 * lit;
  path.arc(0, 0, 1.2, Math.PI / 2, -Math.PI / 2);
  path.ellipse(0, 0, Math.abs(x) * 1.2, 1.2, 0, -Math.PI / 2, Math.PI / 2, x > 0);
  path.closePath();
  return path;
}

const BONE = [236, 230, 218], RED = [200, 12, 22], NIGHT = [74, 8, 13];
/** @param {number} red 0..1 @param {number} light 0..1 */
const colour = (red, light) => `rgb(${BONE.map((v, i) => Math.round((v + (RED[i] - v) * red) * light)).join()})`;

/** @param {number} seed */
const scatter = (seed) => { const x = Math.sin(seed * 127.1) * 43758.5453; return x - Math.floor(x); };
const STARS = Array.from({ length: 84 }, (_, i) => ({
  r: 0.62 + 1.5 * (i / 84) ** 0.8, from: scatter(i + 1) * 2 * Math.PI, length: 0.55 + 0.45 * scatter(i + 200), red: i % 9 === 4, wide: scatter(i + 90) > 0.7,
}));

/** @type {HTMLCanvasElement | undefined} */ let halo;
/** A soft light, drawn once and then only copied: blurring at every picture is what a phone cannot do. */
function haloPicture() {
  if (halo) return halo;
  halo = document.createElement('canvas');
  halo.width = halo.height = 256;
  const c = /** @type {CanvasRenderingContext2D} */ (halo.getContext('2d')), g = c.createRadialGradient(128, 128, 30, 128, 128, 128);
  g.addColorStop(0, 'rgba(255,255,255,.55)'); g.addColorStop(0.45, 'rgba(255,255,255,.16)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  c.fillStyle = g;
  c.fillRect(0, 0, 256, 256);
  return halo;
}
const paths = () => (made ??= CRESCENTS.map(crescent));
/** @type {Path2D[] | undefined} */ let made;

/**
 * @param {CanvasRenderingContext2D} c @param {number} w @param {number} h of the canvas in its own units
 * @param {import('./heart.js').Beat} s what the moon feels
 * @param {{ size: number, x: number, y: number, sky: boolean }} o sky: stars, ring and flare too
 */
export function drawMoon(c, w, h, s, { size, x, y, sky }) {
  c.clearRect(0, 0, w, h);
  const awake = 1 - s.dark, half = size / 2;
  c.save();
  c.translate(x, y);
  if (sky) {
    c.lineCap = 'round';
    // points of light that draw out into circles as the build goes on; drawn in three goes, one per look
    for (const look of [0, 1, 2]) {
      c.beginPath();
      for (const st of STARS) {
        if ((st.red ? 2 : st.wide ? 1 : 0) !== look) continue;
        const from = st.from + s.turn, r = st.r * size, long = 0.004 + s.trails ** 1.4 * st.length * 2 * Math.PI;
        c.moveTo(r * Math.cos(from), r * Math.sin(from));
        c.arc(0, 0, r, from, from + long);
      }
      c.lineWidth = size * (look === 1 ? 0.007 : 0.0045);
      c.globalAlpha = (0.55 + 0.35 * s.trails) * (0.25 + 0.75 * awake);
      c.strokeStyle = look === 2 ? '#c80c16' : look === 1 ? '#ece6da' : '#9a9092';
      c.stroke();
    }
    c.globalAlpha = 1;
    if (s.dark > 0.01) {
      c.beginPath();
      c.arc(0, 0, half, 0, 2 * Math.PI);
      c.lineWidth = size * 0.008;
      c.strokeStyle = `rgba(236,230,218,${0.85 * s.dark})`;
      c.stroke();
    }
    const glow = awake * (0.1 + 0.3 * s.pulse[0]) + 0.6 * s.flare;
    if (glow > 0.01) {
      const wide = size * (1.7 + 0.5 * s.flare);
      c.globalAlpha = Math.min(1, glow);
      c.drawImage(haloPicture(), -wide / 2, -wide / 2, wide, wide);
      c.globalAlpha = 1;
    }
  }
  const lit = phase(s.left), full = s.flare;
  CRESCENTS.forEach((_, k) => {
    const path = paths()[k], beat = s.pulse[k], big = size * (1 + s.reach * (0.05 + 0.02 * k) * beat);
    c.save();
    c.scale(big, big);
    // the night side is a deep red, a little warmer with each kick
    c.fillStyle = `rgba(${NIGHT.join()},${awake * (0.7 + 0.3 * beat)})`;
    c.fill(path);
    if (awake > 0.01) {
      c.save();
      c.scale(0.5, 0.5);
      if (full < 0.05) c.clip(lit);
      c.scale(2, 2);
      // the outer one stands brightest, the inner ones answer the beat most
      c.fillStyle = colour(s.red, awake * Math.min(1, [0.86, 0.6, 0.42][k] + [0.14, 0.34, 0.5][k] * beat + full));
      c.fill(path);
      c.restore();
    }
    c.restore();
  });
  if (sky && s.flare > 0.01) {
    c.beginPath();
    c.arc(0, 0, half + (1 - s.flare) * size * 1.3, 0, 2 * Math.PI);
    c.lineWidth = size * 0.05 * s.flare;
    c.strokeStyle = `rgba(236,230,218,${s.flare})`;
    c.stroke();
  }
  c.restore();
  if (sky && s.flare > 0.01) { c.fillStyle = `rgba(236,230,218,${0.45 * s.flare ** 2})`; c.fillRect(0, 0, w, h); }
}
