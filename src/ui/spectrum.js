import { COUNT, FIRST, LAST, bandOf } from '../core/bands.js';
import { ringAt } from '../core/advice.js';

const BONE = '#8a8284', RED = '#e81c24', ICE = '#46e1eb', DIM = '#9a9092';
const MARKS = [[50, '50'], [100, '100'], [200, '200'], [500, '500'], [1000, '1K'], [2000, '2K'], [5000, '5K']];

/**
 * @param {HTMLCanvasElement} canvas @param {Float64Array | null} level dB per fine band
 * @param {{ hz: number }[]} findings @param {number} chosen @param {import('../link/protocol.js').RigEq} eq
 */
export function draw(canvas, level, findings, chosen, eq) {
  const ratio = devicePixelRatio || 1, w = canvas.clientWidth, h = canvas.clientHeight;
  if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) { canvas.width = Math.round(w * ratio); canvas.height = Math.round(h * ratio); }
  const c = canvas.getContext('2d');
  if (!c || w === 0) return;
  c.setTransform(ratio, 0, 0, ratio, 0, 0);
  c.clearRect(0, 0, w, h);
  const n = LAST - FIRST + 1, step = w / n, floor = h - 20, x = (/** @type {number} */ hz) => (bandOf(hz) - FIRST + 0.5) * step;
  c.font = '600 13px ui-monospace, Menlo, monospace';
  c.fillStyle = DIM;
  c.textAlign = 'center';
  for (const [hz, text] of MARKS) c.fillText(String(text), x(Number(hz)), h - 4);
  if (level && !Number.isNaN(level[0])) {
    // tilted by 3 dB an octave, as music is: else the lows fill the picture
    const tilted = level.map((y, b) => y + (b - COUNT / 2) / 4), top = Math.max(...tilted.slice(FIRST, LAST + 1)), range = 42;
    for (let b = FIRST; b <= LAST; b++) {
      const near = findings.findIndex((f) => Math.abs(bandOf(f.hz) - b) <= 1);
      c.fillStyle = near < 0 ? BONE : RED;
      const y = Math.max(2, ((tilted[b] - top + range) / range) * floor);
      c.fillRect((b - FIRST) * step, floor - y, Math.max(1, step - 1), y);
    }
  }
  if (eq.ringCut > 0 && !eq.bypass) {
    c.strokeStyle = ICE;
    c.lineWidth = 3;
    c.beginPath();
    for (let i = 0; i <= w; i += 2) { const b = FIRST + i / step - 0.5, cut = ringAt(eq, 40 * 2 ** ((b - bandOf(40)) / 12)); c.lineTo(i, 3 + (cut * floor) / 24); }
    c.stroke();
  }
  const f = findings[chosen];
  if (f) { c.fillStyle = RED; const at = x(f.hz); c.beginPath(); c.moveTo(at - 9, 0); c.lineTo(at + 9, 0); c.lineTo(at, 12); c.fill(); }
}
