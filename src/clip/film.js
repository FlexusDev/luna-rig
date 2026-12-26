/** AUFNAHME, source FUNK: the phone films beside it, and the FM-1's rendered sound goes under the picture (worker.js). */
import { OFF, micHere } from '../audio/mic.js';
import { kept } from '../audio/shelf.js';
import { px } from '../ui/pixels.js';
import { Clock } from './match.js';
import { clipFile, clips, dropClip, wavFor } from './store.js';

const $ = (/** @type {string} */ id) => /** @type {HTMLElement} */ (document.getElementById(id));
/** H.264 first: every phone and every app plays it. Opus for the microphone, which is only listened to for the place of the sound: AAC comes 47 ms late */
const KINDS = ['video/mp4;codecs=avc1.640028,opus', 'video/mp4;codecs=avc1.42E01E,opus', 'video/webm;codecs=h264,opus', 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp8,opus', 'video/webm'];
/** What Chrome on Android lets a page hand to another app. */
const SHARE_MOST = 50 * 1024 * 1024;

/** @param {{ changed: () => void, clock: (seconds: number) => string, making: () => string }} page making: the recording still being rendered */
export function camera(page) {
  /** @type {MediaStream | null} */ let stream = null;
  /** @type {{ name: string, since: number, lead: number, tape: MediaRecorder } | null} */ let take = null;
  /** @type {Worker | null} */ let worker = null;
  let trouble = '', said = '', opening = false, back = true, wav = '', count = 0, share = -1, closing = 0;
  let clock = new Clock();
  /** films waiting for their sound, or for it to be moved @type {{ name: string, shift: number }[]} */ let waiting = [];

  function work() {
    if (worker) return worker;
    worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data: m }) => {
      if (m.kind === 'progress') share = m.share;
      else if (m.kind === 'closed') { closing--; waiting.push({ name: m.name, shift: 0 }); void next(); }
      else {
        if (m.kind === 'made') said = m.by === 'sound' ? 'Video fertig. Der Ton ist nach dem Mikro ausgerichtet.' : 'Video fertig. Kein Ton am Mikro: bitte prüfen, ob Bild und Ton passen.';
        else if (m.at === 'make') trouble = m.what === 'full' ? 'SPEICHER VOLL: das Video wurde nicht fertig.' : 'Das Video ließ sich nicht fertig machen.';
        else { trouble = 'SPEICHER VOLL: der Film endet hier.'; if (m.at === 'close') closing--; cut(); }
        if (m.kind === 'made' || m.at === 'make') { waiting.shift(); share = -1; }
        void list(); void next();
      }
      page.changed();
    };
    worker.onerror = () => { trouble = 'Das Video ließ sich nicht fertig machen.'; worker?.terminate(); worker = null; waiting = []; share = -1; closing = 0; cut(); page.changed(); };
    return worker;
  }
  /** one after the other, and only when the recording's sound is a whole file */
  async function next() {
    if (share >= 0 || !waiting.length || page.making()) return;
    share = 0;
    const { name, shift } = waiting[0], sound = wavFor(name, (await kept().catch(() => [])).filter((w) => !w.unfinished).map((w) => w.name));
    if (sound) work().postMessage({ kind: 'make', name, wav: sound, shift });
    else { trouble = 'Der Ton zu diesem Film ist gelöscht.'; waiting.shift(); share = -1; void next(); }
    page.changed();
  }

  async function open() {
    if (opening || take) return;
    opening = true; trouble = '';
    stop();
    const video = { facingMode: back ? 'environment' : 'user', width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } };
    try {
      const got = await navigator.mediaDevices.getUserMedia({ video, audio: { ...OFF, channelCount: 1 } })
        .catch(() => navigator.mediaDevices.getUserMedia({ video })); // without its microphone the radio's clock has to do
      stream = got;
      got.getVideoTracks()[0].addEventListener('ended', () => { if (stream !== got) return; trouble = take ? 'KAMERA WEG! Der Film endet hier.' : 'Kamera ist weg.'; cut(); stop(); page.changed(); });
      /** @type {HTMLVideoElement} */ ($('filmSee')).srcObject = got;
    } catch (e) {
      trouble = !micHere() ? 'Keine Kamera: die Seite braucht HTTPS.' : e instanceof DOMException && e.name === 'NotAllowedError' ? 'Kamera nicht erlaubt. In den Browser-Einstellungen freigeben.' : 'Kamera geht nicht auf.';
    }
    opening = false;
    if ($('tape').hidden || $('radio').hidden) stop(); // the player has gone elsewhere meanwhile
    page.changed();
  }
  function stop() {
    for (const t of stream?.getTracks() ?? []) t.stop();
    stream = null;
    /** @type {HTMLVideoElement} */ ($('filmSee')).srcObject = null;
  }

  function roll() {
    if (!stream || take || !wav) return;
    const type = KINDS.find((k) => MediaRecorder.isTypeSupported(k)), name = `${wav} FILM ${++count}`;
    const tape = new MediaRecorder(stream, { ...(type ? { mimeType: type } : {}), videoBitsPerSecond: 8_000_000, audioBitsPerSecond: 128_000 });
    const mine = { name, since: performance.now(), lead: clock.at(performance.now()) ?? 0, tape };
    take = mine; said = ''; trouble = '';
    work().postMessage({ kind: 'open', name, about: { lead: mine.lead, seconds: 0 } });
    tape.onstart = () => { mine.since = performance.now(); mine.lead = clock.at(mine.since) ?? 0; };
    tape.ondataavailable = (e) => { if (e.data.size) work().postMessage({ kind: 'piece', blob: e.data }); };
    tape.onstop = () => {
      const now = performance.now(), seconds = (now - mine.since) / 1000, end = clock.at(now);
      // over minutes the two clocks drift apart by milliseconds; a shorter film cannot tell them apart
      const rate = end !== null && seconds > 120 ? Math.max(0.9997, Math.min(1.0003, (end - mine.lead) / seconds)) : 1;
      closing++;
      work().postMessage({ kind: 'close', name, about: { lead: mine.lead, rate, seconds } });
      if (take === mine) take = null; // (the camera ended it by itself)
      page.changed();
    };
    tape.start(1000);
    page.changed();
  }
  function cut() {
    const { tape } = take ?? {};
    take = null;
    if (tape && tape.state !== 'inactive') tape.stop();
  }

  const el = (/** @type {string} */ tag, /** @type {string} */ text = '') => { const e = document.createElement(tag); e.textContent = text; return e; };
  const small = (/** @type {string} */ text, /** @type {() => void} */ tap) => { const b = document.createElement('button'); b.textContent = text; b.onclick = tap; return b; };
  let playing = '';
  async function list() {
    const all = await clips().catch(() => []);
    if (playing) { URL.revokeObjectURL(playing); playing = ''; }
    $('films').replaceChildren(...all.map((c) => {
      const li = el('li'), row = el('div'), busy = waiting.some((w) => w.name === c.name) || take?.name === c.name;
      li.append(el('b', c.name.replace(/^LUNA /, '')), el('span', busy ? 'in Arbeit' : !c.laid ? 'noch ohne FM-1-Ton'
        : `${page.clock(c.seconds)} · ${Math.max(1, Math.round(c.size / 1e6))} MB${c.by === 'clock' ? ' · Ton nach Funk-Uhr' : ''}`), row);
      if (busy) return li;
      if (!c.laid) row.append(small('VIDEO MACHEN', () => { waiting.push({ name: c.name, shift: 0 }); trouble = ''; void list(); void next(); }));
      else {
        row.append(small('ANSEHEN', async () => {
          if (playing) URL.revokeObjectURL(playing);
          document.querySelector('#films video')?.remove();
          const v = document.createElement('video');
          v.controls = true; v.playsInline = true; v.src = playing = URL.createObjectURL(await clipFile(c.name));
          row.before(v);
          void v.play().catch(() => {});
        }), small('SPEICHERN', async () => {
          const a = document.createElement('a'), url = URL.createObjectURL(await clipFile(c.name));
          a.href = url; a.download = `${c.name}.mp4`; a.click();
          setTimeout(() => URL.revokeObjectURL(url), 3600_000);
        }));
        if (c.size <= SHARE_MOST && navigator.canShare?.({ files: [new File([], 'x.mp4', { type: 'video/mp4' })] })) {
          /** @type {File | null} */ let file = null;
          void clipFile(c.name).then((f) => { file = f; }); // ready before the tap: sharing has to start at once
          row.append(small('TEILEN', () => { if (file) void navigator.share({ files: [file] }).catch(() => {}); }));
        }
      }
      let sure = -Infinity;
      const gone = small('LÖSCHEN', async () => {
        if (performance.now() - sure > 4000) {
          sure = performance.now(); gone.textContent = 'WIRKLICH?'; gone.className = 'sure';
          setTimeout(() => { gone.textContent = 'LÖSCHEN'; gone.className = ''; }, 4000);
          return;
        }
        await dropClip(c.name); await list(); page.changed();
      });
      row.append(gone);
      if (c.laid) {
        const move = el('div');
        for (const ms of [-100, -20, 20, 100]) move.append(small(`${ms < 0 ? '−' : '+'}${Math.abs(ms)} ms`, () => { waiting.push({ name: c.name, shift: ms / 1000 }); trouble = ''; void list(); void next(); }));
        li.append(el('span', 'Ton früher (−) oder später (+):'), move);
      }
      return li;
    }));
  }

  function render() {
    const on = !!stream;
    $('filmBox').hidden = !on;
    $('filmLight').hidden = !take;
    px($('filmOnWord'), on ? 'KAMERA AUS' : 'KAMERA AN');
    $('filmOn').hidden = !!take;
    $('filmFacts').textContent = on ? 'filmt mit, sobald REC läuft' : 'Video mit dem Ton vom FM-1';
    px($('filmWord'), take ? 'FILM STOP' : 'FILM AB');
    $('filmNote').textContent = take ? page.clock((performance.now() - take.since) / 1000) : wav ? 'neuer Film in dieser Aufnahme' : 'startet mit REC';
    $('filmRec').classList.toggle('running', !!take);
    /** @type {HTMLButtonElement} */ ($('filmRec')).disabled = !take && !wav;
    /** @type {HTMLButtonElement} */ ($('filmTurn')).disabled = !!take;
    const bar = /** @type {HTMLProgressElement} */ ($('filmBar'));
    bar.hidden = share < 0; bar.value = Math.max(0, share);
    $('filmSaid').hidden = !said && share < 0;
    $('filmSaid').textContent = share < 0 ? said : 'Der Ton kommt unter das Bild ...';
  }

  $('filmOn').onclick = () => { if (stream) { stop(); page.changed(); } else void open(); };
  $('filmTurn').onclick = () => { back = !back; void open(); };
  $('filmRec').onclick = () => { if (take) cut(); else roll(); page.changed(); };
  addEventListener('beforeunload', (e) => { if (take || closing || waiting.length) e.preventDefault(); });

  return {
    /** the camera is on, or a film is not finished yet */ get running() { return !!stream || !!take || closing > 0 || waiting.length > 0; },
    render, list,
    alarm: () => trouble,
    /** The player looks elsewhere: the camera goes off, but never in the middle of a film. */
    close() { if (!take) stop(); },
    began(/** @type {string} */ name) { wav = name; count = 0; clock = new Clock(); roll(); },
    /** @param {number} now @param {number} seconds */
    heard: (now, seconds) => clock.hear(now, seconds),
    over() { wav = ''; cut(); },
    ready: () => void next(),
  };
}
