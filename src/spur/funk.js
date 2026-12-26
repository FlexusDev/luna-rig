/** AUFNAHME, source FUNK: the FM-1 says over Bluetooth what happens, the phone renders it (PROTOCOL.md, SPUR). */
import { nameFor } from '../audio/shelf.js';
import { px } from '../ui/pixels.js';
import { crc32, readFunk } from './file.js';
import { Recording } from './recording.js';
import { DONE, STOP, command } from './wire.js';
import { SEALED, keyIn, unseal } from './sealed.js';
import { dropTrack, keepFile, keepKey, keptFile, keptKey, tracks } from './store.js';

const $ = (/** @type {string} */ id) => /** @type {HTMLElement} */ (document.getElementById(id));
const REFUSED = /** @type {Record<string, string>} */ ({
  playing: 'Der FM-1 spielt noch. Erst am FM-1 STOP, dann hier REC.',
  edited: 'Am FM-1 wurden Muster geändert. Track neu wählen, dann REC.',
  saved: 'Der SAVED-Track geht nicht. Einen Track aus dem Set wählen.',
});
const OTHER_SET = 'PASST NICHT: der FM-1 hat andere Songs als die FUNK-Datei. Datei vom selben Stand wählen, dann NEU BERECHNEN.';
const OTHER_CODE = 'PASST NICHT: der FM-1 hat eine andere Firmware als die FUNK-Datei. Datei vom selben Stand wählen, dann NEU BERECHNEN.';
const WRONG = /** @type {Record<string, string>} */ ({
  'other set': OTHER_SET,
  'other code': OTHER_CODE,
  broken: 'Die Spur lässt sich nicht berechnen.',
});

/**
 * What there is to say about a finished render. Nothing only if all of it is there.
 * @param {any} stat of the renderer @param {string} why how the recording ended; '' for NEU BERECHNEN @param {{ full?: boolean, empty?: boolean }} [file]
 */
export function verdict(stat, why, file = {}) {
  if (WRONG[stat.status]) return WRONG[stat.status];
  const out = [];
  if (file.full) out.push('SPEICHER VOLL: die Aufnahme ist abgeschnitten.');
  if (file.empty) out.push('LEER: es wurde nichts berechnet.');
  if (why === 'lost') out.push('LÜCKE: zu lange ohne Funk. Die Aufnahme endet dort.');
  else if (why === 'left') out.push('UNVOLLSTÄNDIG: ohne das Ende, der Rest ist am FM-1 geblieben.');
  else if (stat.status !== 'ended') out.push('UNVOLLSTÄNDIG: das Ende fehlt.');
  if (stat.why === 3) out.push('Am FM-1 wurde etwas geändert, das nicht mitkommt. Die Aufnahme endet dort.');
  if (stat.why === 4) out.push('Der SAVED-Track wurde geladen. Die Aufnahme endet dort.');
  if (stat.differ || stat.loudOff) out.push(`WEICHT AB: an ${Math.max(stat.differ, stat.loudOff)} Stellen nicht wie am FM-1.`);
  if (stat.sheds) out.push('Der FM-1 war zeitweise überlastet: dort fehlte am Gerät eine Stimme, hier nicht.');
  return out.join(' ');
}

/**
 * @param {{ send: (m: Uint8Array) => boolean, linked: () => boolean }} radio send: false if there is no link
 * @param {{ changed: () => void, listed: () => void, clock: (seconds: number) => string, awake: () => boolean,
 *   film: { began: (name: string) => void, heard: (now: number, seconds: number) => void, over: () => void, ready: () => void } }} page
 *   listed: the recordings changed; awake: the screen is being kept on; film: the camera beside it: a recording has begun, reaches so
 *   far, has ended, lies there as a file
 */
export function funk(radio, page) {
  /** @type {Recording | null} */ let rec = null;
  /** @type {import('./file.js').Funk | null} */ let funkFile = null;
  /** the file being made, until the worker is done with it */ let name = '';
  /** @type {Worker | null} */ let worker = null;
  let trouble = '', said = '', armed = -Infinity, rendered = 0, total = 0, ending = false, differs = 0;

  function work() {
    if (worker) return worker;
    worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = (e) => {
      const m = e.data;
      if (m.kind === 'progress') {
        rendered = m.stat.seconds;
        differs = Math.max(m.stat.differ, m.stat.loudOff);
        if (WRONG[m.stat.status] && rec && rec.phase !== 'over') { trouble = WRONG[m.stat.status]; rec.stop(); }
      } else if (m.kind === 'done') {
        said = trouble || verdict(m.stat, rec?.why ?? '', m) || 'Fertig. Unten anhören und sichern.';
        total = m.stat.seconds;
        name = ''; rec = null; ending = false;
        void list(); page.listed(); page.film.ready();
      } else {
        trouble = 'Speichern geht nicht: kein Platz oder Speicher gesperrt.';
        rec?.stop(); name = ''; rec = null; ending = false;
        page.film.over();
      }
      page.changed();
    };
    worker.onerror = () => {
      trouble = 'Berechnen abgebrochen. Die Spur unten: NEU BERECHNEN.';
      worker?.terminate(); worker = null;
      rec?.stop(); name = ''; rec = null; ending = false;
      page.film.over();
      page.changed();
    };
    return worker;
  }

  /** @param {Uint8Array} bytes */
  function keep(bytes) {
    if (!name) {
      name = nameFor(new Date()).replace(/\.wav$/, '');
      rendered = 0; differs = 0;
      work().postMessage({ kind: 'start', name, wasm: funkFile?.wasm, pack: funkFile?.pack });
      page.listed();
      page.film.began(name);
    }
    if (rec) page.film.heard(performance.now(), rec.span.seconds);
    work().postMessage({ kind: 'bytes', bytes });
    const box = rec?.span.box;
    if (box && funkFile && (box.code !== funkFile.code || box.crc !== funkFile.crc)) {
      trouble = box.code !== funkFile.code ? OTHER_CODE : OTHER_SET;
      queueMicrotask(() => { rec?.stop(); settle(); });
    }
  }

  /** after the recording is over: the worker finishes the file */
  function settle() {
    if (!rec || rec.phase !== 'over') return;
    page.film.over();
    total = rec.span.seconds;
    if (!name) { // nothing was recorded
      if (rec.why === 'refused') trouble = REFUSED[rec.said] ?? 'Der FM-1 sagt nein.';
      rec = null;
    } else if (!ending) { ending = true; work().postMessage({ kind: 'end' }); }
    page.changed();
  }

  function press() {
    if (!rec) {
      if (name || !funkFile || !radio.linked()) return;
      trouble = ''; said = '';
      rec = new Recording({ send: (m) => { radio.send(m); }, bytes: keep }, performance.now());
      rec.tick(performance.now());
    } else if (rec.phase === 'asking') rec.stop();
    else if (performance.now() - armed < 3000) rec.stop(); // a set is not ended by one stray tap
    else armed = performance.now();
    settle();
    page.changed();
  }

  /** @param {Uint8Array} bytes */
  async function choose(bytes) {
    const read = readFunk(bytes);
    if (typeof read === 'string') { trouble = read; page.changed(); return; }
    funkFile = read;
    trouble = '';
    await keepFile(bytes).catch(() => { trouble = 'Die Datei ließ sich nicht behalten: beim nächsten Start neu wählen.'; });
    showSets();
    page.changed();
  }
  /** the page's own copy, if this phone has the key: taken when it is another than the one here. Without a network the one here stays */
  async function fetchFile() {
    const linked = keyIn(location.hash);
    await fetchWith(linked);
    if (linked) history.replaceState(null, '', location.pathname + location.search); // the key does not stay in the address
  }
  async function fetchWith(/** @type {string} */ linked) {
    const key = linked || await keptKey();
    if (!key) return;
    const answer = await fetch(SEALED, { cache: 'no-cache' }).catch(() => null);
    if (!answer?.ok) { if (!funkFile) trouble = 'Die FUNK-Datei ließ sich nicht laden. Mit Internet neu öffnen.'; return; }
    const bytes = await unseal(new Uint8Array(await answer.arrayBuffer()), key), read = bytes && readFunk(bytes);
    if (!bytes || !read || typeof read === 'string') { if (!funkFile || linked) trouble = 'Der Schlüssel passt nicht zur FUNK-Datei. QR-Code neu scannen.'; return; }
    if (linked) await keepKey(linked).catch(() => {}); // only a key that fits takes the place of the one before
    if (rec || name || (funkFile && funkFile.code === read.code && funkFile.crc === read.crc && crc32(funkFile.wasm) === crc32(read.wasm))) return;
    await choose(bytes);
    if (!trouble) said = 'Die FUNK-Datei ist geladen.';
  }
  function showSets() {
    $('funkSets').replaceChildren(...(funkFile?.sets ?? []).map((s) => {
      const d = el('details'), head = el('summary', `${s.name} · ${s.songs.length} Tracks`);
      d.append(head, el('p', s.songs.join(' · ')));
      return d;
    }));
  }

  const el = (/** @type {string} */ tag, /** @type {string} */ text = '') => { const e = document.createElement(tag); e.textContent = text; return e; };
  async function list() {
    const all = await tracks().catch(() => []);
    $('funkTracks').replaceChildren(...all.map((t) => {
      const li = el('li'), row = el('div'), again = el('button', 'NEU BERECHNEN'), gone = el('button', 'LÖSCHEN');
      li.append(el('span', `Spur ${t.name.replace(/^LUNA /, '')} · ${Math.max(1, Math.round(t.size / 1000))} kB`), row);
      again.onclick = () => {
        if (rec || name || !funkFile) return;
        name = t.name; said = ''; trouble = ''; rendered = 0; total = 0; differs = 0;
        work().postMessage({ kind: 'again', name, wasm: funkFile.wasm, pack: funkFile.pack });
        page.listed(); page.changed();
      };
      let sure = -Infinity;
      gone.onclick = async () => {
        if (t.name === name) return;
        if (performance.now() - sure > 4000) { sure = performance.now(); gone.textContent = 'WIRKLICH?'; gone.className = 'sure'; return; }
        await dropTrack(t.name).catch(() => { trouble = 'Löschen ging nicht.'; });
        await list(); page.changed();
      };
      row.append(again, gone);
      return li;
    }));
  }

  function alarm() {
    if (trouble) return trouble;
    if (!rec || rec.phase === 'over') return '';
    if (!radio.linked()) return 'FUNK WEG! Unter VERBINDEN neu verbinden. Der FM-1 schreibt weiter.';
    if (rec.phase === 'asking') return performance.now() - rec.startedAt > 5000 ? 'Der FM-1 antwortet nicht. Läuft Stampf mit Funk-Aufnahme?' : '';
    return rec.gap ? 'LÜCKE: warte auf den FM-1. Näher ran.' : '';
  }

  function facts() {
    if (rec && rec.phase !== 'over') {
      const out = [`Berechnet bis ${page.clock(rendered)}.`];
      out.push(page.awake() ? 'Bildschirm anlassen, App offen lassen.' : 'ACHTUNG: der Bildschirm kann ausgehen. Selbst anlassen, App offen lassen.');
      if (differs) out.push(`WEICHT AB an ${differs} Stellen.`);
      if (rec.inbox.bad) out.push(`Funkfehler nachgeholt: ${rec.inbox.bad}.`);
      return out.join(' ');
    }
    if (name) return `Rechnet: ${page.clock(rendered)}${total ? ` von ${page.clock(total)}` : ''}`;
    return said || 'Der FM-1 schickt über Funk, was passiert; das Telefon rechnet den Ton neu. Ohne Kabel. MASTER-Regler und Zusatz-Effekte sind nicht dabei.';
  }

  function render() {
    const button = /** @type {HTMLButtonElement} */ ($('funkRec')), phase = rec?.phase, sure = phase === 'running' && performance.now() - armed < 3000;
    px($('funkTime'), page.clock(rec ? rec.span.seconds : name ? rendered : total));
    px($('funkWord'), phase === 'asking' || phase === 'running' ? 'STOP' : 'REC');
    button.disabled = phase === 'stopping' || (!rec && (!!name || !funkFile || !radio.linked()));
    $('funkNote').textContent = phase === 'asking' ? 'frage den FM-1 ...'
      : phase === 'running' ? (sure ? 'nochmal tippen: Ende' : 'nimmt auf')
      : phase === 'stopping' ? 'hole den Rest ...'
      : name ? 'rechnet' : !funkFile ? 'erst den QR-Code scannen' : !radio.linked() ? 'erst FM-1 unter VERBINDEN' : 'am FM-1 STOP, dann hier tippen';
    button.className = `act ${phase === 'running' || phase === 'asking' ? (sure ? 'sure' : 'running') : ''}`;
    const bar = /** @type {HTMLProgressElement} */ ($('funkBar'));
    bar.hidden = !name || !total || !ending && !!rec;
    bar.max = total || 1; bar.value = rendered;
    $('funkGive').hidden = !(phase === 'stopping' && (!radio.linked() || performance.now() - (rec?.heardAt ?? 0) > 4000));
    $('funkFacts').textContent = facts();
    $('funkFileNote').textContent = funkFile ? 'FUNK-Datei ist auf dem Telefon.' : 'Einmal den QR-Code vom Mac scannen, dann holt die App die Datei selbst. Oder luna-funk.lrig hier wählen.';
    /** @type {HTMLInputElement} */ ($('funkFile')).disabled = !!rec || !!name;
  }

  $('funkRec').onclick = press;
  $('funkGive').onclick = () => { rec?.finish('left'); settle(); };
  const file = /** @type {HTMLInputElement} */ ($('funkFile'));
  file.onchange = () => { const f = file.files?.[0]; if (f) void f.arrayBuffer().then((b) => choose(new Uint8Array(b))); };
  addEventListener('beforeunload', (e) => { if (rec || name) e.preventDefault(); });
  setInterval(() => {
    if (!rec || rec.phase === 'over') return;
    if (radio.linked()) rec.tick(performance.now()); else rec.now = performance.now();
    settle();
    page.changed();
  }, 200);
  void keptFile().then((bytes) => {
    const read = bytes && readFunk(bytes);
    if (read && typeof read !== 'string') { funkFile = read; showSets(); }
    page.changed();
  }).then(fetchFile).finally(page.changed);

  return {
    /** a recording or a render is under way */ get running() { return !!rec || !!name; },
    /** the recording's file that is still being made */ get making() { return name ? `${name}.wav` : ''; },
    render, alarm, list,
    /** @param {Uint8Array} m from the FM-1 */
    take: (m) => {
      if (rec) { if (rec.take(m, performance.now())) settle(); return; }
      // the FM-1 still holds a recording nobody here waits for (the page was closed, or gave up): ended and let go
      if (m[0] === 0xbf && m[1] === 103 && m[2]) radio.send(command(m[2] === 1 ? STOP : DONE));
    },
  };
}
