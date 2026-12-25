import { drawMoon } from './moon.js';

/**
 * Draws a moon on a canvas for as long as it can be seen, and not a picture longer.
 * @param {HTMLCanvasElement} canvas @param {import('./heart.js').Heart} heart @param {boolean} sky
 * @param {(beat: import('./heart.js').Beat) => void} [each]
 */
export function moonOn(canvas, heart, sky, each) {
  const c = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d'));
  let asked = 0, last = -Infinity, on = false;
  const picture = () => {
    asked = 0;
    if (!on || document.hidden) return;
    asked = requestAnimationFrame(picture);
    const time = performance.now() / 1000;
    if (heart.calm && time - last < 0.25) return; // little moves: four pictures a second show it
    last = time;
    const ratio = Math.min(2, devicePixelRatio || 1), w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) { canvas.width = Math.round(w * ratio); canvas.height = Math.round(h * ratio); }
    c.setTransform(ratio, 0, 0, ratio, 0, 0);
    const beat = heart.at(time);
    drawMoon(c, w, h, beat, sky ? { size: Math.min(w, h) * 0.66, x: w / 2, y: h * 0.42, sky } : { size: Math.min(w, h) * 0.86, x: w / 2, y: h / 2, sky });
    each?.(beat);
  };
  const go = () => { if (on && !asked) asked = requestAnimationFrame(picture); };
  document.addEventListener('visibilitychange', go);
  return {
    /** @param {boolean} yes */
    show(yes) { on = yes; if (yes) go(); else { cancelAnimationFrame(asked); asked = 0; } },
  };
}
