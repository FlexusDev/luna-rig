/**
 * The correction file of a measurement microphone: lines of "frequency dB" (a third column, the phase, is ignored), comments and a
 * header with the sensitivity as the makers write them. The dB say how much too loud the microphone hears.
 * @param {string} text @returns {(hz: number) => number}
 */
export function readCalibration(text) {
  /** @type {[number, number][]} */ const points = [];
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*([\d.,]+(?:e[+-]?\d+)?)[\s;,]+([+-]?[\d.,]+(?:e[+-]?\d+)?)/i.exec(line);
    if (!m) continue;
    const [hz, d] = [m[1], m[2]].map((s) => Number(s.replace(',', '.')));
    if (hz >= 1 && hz <= 100000 && Math.abs(d) <= 60) points.push([Math.log(hz), d]);
  }
  points.sort((a, b) => a[0] - b[0]);
  if (points.length < 3) throw new Error('Keine Kalibrierdatei: Zeilen mit Frequenz und dB fehlen.');
  return (hz) => {
    const x = Math.log(hz), i = points.findIndex((p) => p[0] >= x);
    if (i === 0) return points[0][1];
    if (i < 0) return points[points.length - 1][1];
    const [x0, y0] = points[i - 1], [x1, y1] = points[i];
    return x1 === x0 ? y1 : y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
  };
}
