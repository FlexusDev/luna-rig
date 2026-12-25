/** The FM-1's kind of letters, 5 by 7, drawn as one path so that they scale without blur and need no font file. */
const ROWS = {
  A: '0E11111F111111', B: '1E11111E11111E', C: '0E11101010110E', D: '1E11111111111E', E: '1F10101E10101F', F: '1F10101E101010', G: '0E11101711110F',
  H: '1111111F111111', I: '0E04040404040E', J: '0702020202120C', K: '11121418141211', L: '1010101010101F', M: '111B1515111111', N: '11111915131111',
  O: '0E11111111110E', P: '1E11111E101010', Q: '0E11111115120D', R: '1E11111E141211', S: '0F10100E01011E', T: '1F040404040404', U: '1111111111110E',
  V: '11111111110A04', W: '1111111515150A', X: '11110A040A1111', Y: '1111110A040404', Z: '1F01020408101F', 0: '0E11131519110E', 1: '040C040404040E',
  2: '0E11010204081F', 3: '1F02040201110E', 4: '02060A121F0202', 5: '1F101E0101110E', 6: '0608101E11110E', 7: '1F010204080808', 8: '0E11110E11110E',
  9: '0E11110F01020C', '-': '0000001F000000', '+': '0004041F040400', '.': '00000000000C0C', ',': '000000000C0408', '?': '0E110102040004', '%': '18190204081303',
  '/': '01010204081010', '!': '04040404040004', ':': '000C0C000C0C00',
};
const DOTTED = { Ä: 'A', Ö: 'O', Ü: 'U' };

/** @param {string} c @returns {{ dots: [number, number][], width: number }} */
function glyph(c) {
  if (c === ' ') return { dots: [], width: 3 };
  const base = /** @type {Record<string, string>} */ (DOTTED)[c] ?? c, hex = (/** @type {Record<string, string>} */ (ROWS)[base] ?? ROWS['?']);
  /** @type {[number, number][]} */ let dots = [];
  for (let y = 0; y < 7; y++) { const row = parseInt(hex.slice(2 * y, 2 * y + 2), 16); for (let x = 0; x < 5; x++) if (row & (16 >> x)) dots.push([x, y]); }
  if (base !== c) dots.push([1, -2], [3, -2]);
  const left = Math.min(...dots.map((d) => d[0]));
  dots = dots.map(([x, y]) => [x - left, y]);
  return { dots, width: Math.max(...dots.map((d) => d[0])) + 1 };
}

/** @param {Element} el @param {string} text upper case; anything already there stays if it says the same */
export function px(el, text) {
  if (el.getAttribute('data-says') === text) return;
  el.setAttribute('data-says', text);
  let x = 0, d = '';
  for (const c of text) { const g = glyph(c); for (const [gx, y] of g.dots) d += `M${x + gx} ${y}h1v1h-1z`; x += g.width + 1; }
  const svg = `<svg class="px" viewBox="0 0 ${Math.max(1, x - 1)} 7" preserveAspectRatio="xMinYMid meet" shape-rendering="crispEdges" role="img"><title></title><path d="${d}"/></svg>`;
  el.innerHTML = text ? svg : '';
  const title = el.querySelector('title');
  if (title) title.textContent = text;
}
