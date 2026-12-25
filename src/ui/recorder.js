/** The AUFNAHME tab: one input, one big button, and the recordings on the phone. */
import { microphones, micHere } from '../audio/mic.js';
import { CABLE, mend, openInput, whatIsThere } from '../audio/recorder.js';
import { fileOf, keepForGood, kept, nameFor, remove, rename, renamed, room, shelfHere } from '../audio/shelf.js';
import { midiNames } from '../link/webmidi.js';
import { px } from './pixels.js';

const $ = (/** @type {string} */ id) => /** @type {HTMLElement} */ (document.getElementById(id));
/** What Chrome on Android lets a page hand to another app. */
const SHARE_MOST = 50 * 1024 * 1024;

export const clock = (/** @type {number} */ seconds) => {
  const s = Math.floor(seconds), two = (/** @type {number} */ v) => String(v).padStart(2, '0');
  return `${Math.floor(s / 3600)}.${two(Math.floor(s / 60) % 60)}.${two(s % 60)}`.replace(/^0\./, '').replaceAll('.', ':');
};
const size = (/** @type {number} */ bytes) => (bytes < 1e9 ? `${Math.max(1, Math.round(bytes / 1e6))} MB` : `${(bytes / 1e9).toFixed(1).replace('.', ',')} GB`);
const hours = (/** @type {number} */ s) => (s < 3600 ? `${Math.floor(s / 60)} Minuten` : `${Math.floor(s / 3600)} h ${Math.floor(s / 60) % 60} min`);

/** @param {{ taking: () => void, changed: () => void, making?: () => string }} page taking: the input is about to be opened, let go of it;
 *   making: a file FUNK is still rendering */
export function recorder(page) {
  const device = /** @type {HTMLSelectElement} */ ($('tapeDevice'));
  /** @type {import('../audio/recorder.js').Input | null} */ let input = null;
  /** @type {import('../audio/recorder.js').Level | null} */ let level = null;
  /** `name` of the file being written; `since` null until the worker has it @type {{ name: string, since: number | null } | null} */ let take = null;
  let trouble = '', found = '', safe = true, free = /** @type {number | undefined} */ (undefined);
  let armed = -Infinity, clippedAt = -Infinity, heardAt = 0, opening = false, lost = false;

  const bytesPerSecond = () => (input ? input.rate * input.channels * 2 : 48000 * 4);
  const written = () => (level?.bytes ?? 0) / bytesPerSecond();
  /** seconds of sound that should be there and are not */
  const missing = () => (take?.since ? (performance.now() - take.since) / 1000 - written() : 0);

  function close() {
    input?.close();
    input = null; level = null; take = null; armed = -Infinity;
    meter();
    page.changed();
  }
  /** @param {string} [id] */
  async function open(id) {
    if (take || opening) return;
    opening = true;
    page.taking();
    close();
    trouble = ''; lost = false;
    try {
      const got = await openInput(id, {
        level: (l) => { level = l; heardAt = performance.now(); if (l.clipped) clippedAt = heardAt; meter(); },
        stopped: (why) => {
          take = null; armed = -Infinity;
          if (why === 'full') trouble = 'SPEICHER VOLL. Aufnahme beendet und behalten.';
          if (why === 'long') trouble = 'Datei voll (4 GB). Aufnahme beendet: neu starten.';
          if (why === 'failed') trouble = 'Aufnahme geht nicht: kein Platz oder Speicher gesperrt.';
          if (lost) close();
          void list(); page.changed();
        },
        gone: () => {
          if (lost) return; // told twice: by the track and by the list of devices
          lost = true;
          const running = !!take;
          trouble = running ? 'EINGANG WEG! KABEL? Aufnahme beendet, bis hierher gespeichert.' : 'Eingang ist weg.';
          if (running) navigator.vibrate?.([400, 200, 400, 200, 400]);
          // the worker finishes the file first, and says so
          if (running) input?.stop(); else close();
          page.changed();
        },
      });
      input = got; heardAt = performance.now();
      await inputs();
    } catch (e) {
      trouble = !micHere() ? 'Kein Ton: die Seite braucht HTTPS.' : e instanceof DOMException && e.name === 'NotAllowedError' ? 'Mikro nicht erlaubt. In den Browser-Einstellungen freigeben.' : 'Eingang geht nicht auf.';
    }
    opening = false;
    if ($('tape').hidden) close(); // the player has gone elsewhere meanwhile
    page.changed();
  }

  /** the inputs as they are now @returns {Promise<string | undefined>} a cable that is there and not in use */
  async function inputs() {
    const all = await microphones(), cable = all.find((d) => CABLE.test(d.label));
    device.replaceChildren(...all.map((d, i) => new Option(d.label || `Mikro ${i + 1}`, d.id, false, d.id === input?.id)));
    return cable && input && !CABLE.test(input.label) ? cable.id : undefined;
  }
  /** plugged in after TON AN: go over to the cable, but never in the middle of a set */
  async function plugged() {
    if (!input || opening) return;
    const cable = await inputs();
    if (cable && !take) await open(cable);
  }
  async function look() {
    $('tapeSees').hidden = false;
    $('tapeSees').textContent = 'Moment ...';
    if (!input) await open(); // names are only told once an input was allowed
    const midi = await midiNames();
    $('tapeSees').textContent = whatIsThere((await microphones()).map((d) => d.label), midi);
    await plugged();
  }

  async function press() {
    if (!input) return open(device.value || undefined);
    if (!take) {
      trouble = ''; found = '';
      take = { name: nameFor(new Date()), since: null };
      level = null;
      safe = await keepForGood();
      input?.start(take.name);
    } else if (performance.now() - armed < 3000) input.stop(); // a set is not ended by one stray tap
    else armed = performance.now();
    page.changed();
  }

  function meter() {
    for (const [i, id] of ['levelL', 'levelR'].entries()) {
      const db = 20 * Math.log10(Math.max(1e-4, level?.peak[i] ?? 0));
      $(id).style.width = `${level ? Math.max(0, Math.min(100, (db + 48) / 48 * 100)) : 0}%`;
      $(id).classList.toggle('hot', db > -3);
    }
    if (take && take.since === null && level?.bytes) { take.since = performance.now() - written() * 1000; void list(); page.changed(); }
  }

  function alarm() {
    if (trouble) return trouble;
    if (!take) return '';
    if (performance.now() - heardAt > 3000) return 'ES KOMMT KEIN TON AN! Aufnahme und Kabel prüfen.';
    if (performance.now() - clippedAt < 3000) return 'ÜBERSTEUERT! Am FM-1 leiser drehen.';
    if (free !== undefined && free < bytesPerSecond() * 600) return 'SPEICHER FAST VOLL.';
    return '';
  }

  function facts() {
    if (!shelfHere()) return 'Dieser Browser kann hier nicht aufnehmen.';
    if (!input) return 'FM-1 mit USB-C ans Telefon, dann TON AN. Ohne Kabel nimmt das Mikro des Telefons auf.';
    const sides = level?.sides === 'stereo' ? 'STEREO' : level?.sides === 'mono' ? 'MONO: links und rechts gleich' : 'Stereo oder Mono: noch nicht zu hören';
    const out = [`${sides}. ${input.rate} Hz${input.deviceRate && input.deviceRate !== input.rate ? ` (Gerät ${input.deviceRate} Hz)` : ''}.`];
    out.push(input.filtered.length ? `Achtung: ${input.filtered.join(', ')} läuft trotzdem.` : 'Kein Filter gemeldet.');
    if (!CABLE.test(input.label)) out.push('Das sieht nicht nach Kabel (USB) aus.');
    if (take && !safe) out.push('Der Browser darf das bei Platzmangel löschen: nach dem Set sichern.');
    if (missing() > 3) out.push(`Es fehlen etwa ${Math.round(missing())} s Ton.`);
    return out.join(' ');
  }

  function render() {
    const rec = /** @type {HTMLButtonElement} */ ($('rec')), sure = !!take && performance.now() - armed < 3000;
    px($('tapeTime'), clock(written()));
    $('tapeRoom').textContent = free === undefined ? '' : `Platz für etwa ${hours(free / bytesPerSecond())} · ${size(bytesPerSecond() * 3600)} je Stunde`;
    px($('recWord'), take ? 'STOP' : input ? 'REC' : 'TON AN');
    $('recNote').textContent = take ? (sure ? 'nochmal tippen: Ende' : 'nimmt auf') : input ? 'Aufnahme starten' : 'Eingang wählen und prüfen';
    rec.className = `act ${take ? (sure ? 'sure' : 'running') : input ? '' : 'calm'}`;
    rec.disabled = !shelfHere() || !micHere();
    $('tapeFacts').textContent = facts();
    $('tapeFound').textContent = found;
    $('tapeFound').hidden = !found;
    $('tapeDeviceLine').hidden = !input;
    device.disabled = !!take;
    $('tapeOff').hidden = !input || !!take;
    $('tapeLook').hidden = !!take;
    $('sets').classList.toggle('running', !!take);
  }

  /** @param {string} text @param {() => void} tap */
  const small = (text, tap) => { const b = document.createElement('button'); b.textContent = text; b.onclick = tap; return b; };
  const el = (/** @type {string} */ tag, /** @type {string} */ text = '') => { const e = document.createElement(tag); e.textContent = text; return e; };
  let playing = '';
  function quiet() { if (playing) URL.revokeObjectURL(playing); playing = ''; document.querySelector('#sets audio')?.remove(); }

  async function list() {
    if (!shelfHere()) return;
    const all = await kept().catch(() => []);
    free = await room().catch(() => undefined);
    quiet();
    $('sets').replaceChildren(...all.map((set) => {
      const li = el('li'), row = el('div'), running = set.name === take?.name, title = set.name.replace(/^LUNA |\.wav$/g, '');
      const made = set.name === page.making?.();
      li.append(el('b', title), el('span', made ? 'wird berechnet' : running ? 'läuft' : set.unfinished ? 'nicht beendet (anderes Fenster?)' : `${clock(set.seconds)} · ${size(set.size)}`), row);
      if (made || running || set.unfinished) return li;
      const play = small('ANHÖREN', async () => {
        quiet();
        const audio = document.createElement('audio');
        audio.controls = true; audio.src = playing = URL.createObjectURL(await fileOf(set.name));
        li.append(audio);
        void audio.play().catch(() => {});
      });
      const save = small('SPEICHERN', async () => {
        const a = document.createElement('a'), url = URL.createObjectURL(await fileOf(set.name));
        a.href = url; a.download = set.name; a.click();
        setTimeout(() => URL.revokeObjectURL(url), 3600_000); // a long set takes a while to copy
      });
      row.append(play, save);
      const probe = new File([], set.name, { type: 'audio/wav' });
      if (set.size <= SHARE_MOST && navigator.canShare?.({ files: [probe] })) {
        /** @type {File | null} */ let file = null;
        void fileOf(set.name).then((f) => { file = f; }); // ready before the tap: sharing has to start at once
        row.append(small('TEILEN', () => { if (file) void navigator.share({ files: [file] }).catch(() => {}); }));
      }
      row.append(small('NAME', () => {
        const field = document.createElement('input'), form = el('form');
        field.value = set.name.replace(/^LUNA [\d-]+ [\d-]+ ?|\.wav$/g, ''); field.placeholder = 'Wort dazu'; field.maxLength = 40;
        form.append(field, el('button', 'OK'));
        form.onsubmit = async (e) => {
          e.preventDefault();
          await rename(set.name, renamed(set.name, field.value)).catch(() => { trouble = 'Umbenennen ging nicht.'; });
          await list(); page.changed();
        };
        row.replaceChildren(form);
        field.focus();
      }));
      let sure = -Infinity;
      const gone = small('LÖSCHEN', async () => {
        if (performance.now() - sure > 4000) {
          sure = performance.now();
          gone.textContent = 'WIRKLICH?'; gone.className = 'sure';
          setTimeout(() => { gone.textContent = 'LÖSCHEN'; gone.className = ''; }, 4000);
          return;
        }
        quiet();
        await remove(set.name).catch(() => { trouble = 'Löschen ging nicht.'; });
        await list(); page.changed();
      });
      row.append(gone);
      return li;
    }));
    if (!all.length) $('sets').replaceChildren(el('li', 'Noch keine.'));
    render();
  }

  $('rec').onclick = press;
  device.onchange = () => void open(device.value);
  $('tapeOff').onclick = close;
  $('tapeLook').onclick = () => void look();
  navigator.mediaDevices?.addEventListener('devicechange', () => void plugged());
  addEventListener('beforeunload', (e) => { if (take) e.preventDefault(); });
  setInterval(async () => { if (take) { free = await room().catch(() => undefined); page.changed(); } }, 5000);

  return {
    get running() { return !!take; },
    render, alarm, close,
    /** The tab is looked at. */
    show: () => void list(),
    /** At the start of the app. @returns {Promise<boolean>} whether a recording was found that had been cut off */
    async rescue() {
      if (!shelfHere()) return false;
      const names = await mend();
      if (names.length) found = `Unterbrochene Aufnahme gefunden und gerettet: ${names.map((n) => n.replace(/^LUNA |\.wav$/g, '')).join(', ')}. Unten anhören und sichern.`;
      return names.length > 0;
    },
  };
}
