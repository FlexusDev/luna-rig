import { left } from '../core/advice.js';
import { readCalibration } from '../core/calibration.js';
import { bleHere, bleTransport } from '../link/ble.js';
import { Trouble } from '../link/transport.js';
import { midiHere, midiTransport } from '../link/webmidi.js';
import { microphones, micHere, openMic } from '../audio/mic.js';
import { Session } from '../session.js';
import { SIM_RATE, SimRig } from '../sim/rig.js';
import { Heart } from './heart.js';
import { moonOn } from './luna.js';
import { px } from './pixels.js';
import { clock, recorder } from './recorder.js';
import { keyIn } from '../spur/sealed.js';
import { funk } from '../spur/funk.js';
import { camera } from '../clip/film.js';
import { draw } from './spectrum.js';

const $ = (/** @type {string} */ id) => /** @type {HTMLElement} */ (document.getElementById(id));
const button = (/** @type {string} */ id) => /** @type {HTMLButtonElement} */ ($(id));
const canvas = /** @type {HTMLCanvasElement} */ ($('spectrum')), device = /** @type {HTMLSelectElement} */ ($('device'));
for (const el of document.querySelectorAll('[data-px]')) px(el, el.getAttribute('data-px') ?? '');

const less = matchMedia('(prefers-reduced-motion: reduce)'), heart = new Heart({ calm: less.matches });
less.addEventListener('change', () => { heart.calm = less.matches; });
const session = new Session(() => render());
session.heart = heart;
const little = moonOn(/** @type {HTMLCanvasElement} */ ($('little')), heart, false);
const sky = moonOn(/** @type {HTMLCanvasElement} */ ($('sky')), heart, true, ({ count, dark, alone }) => {
  px($('lunaWord'), dark > 0.5 ? 'FUNKLOCH' : alone ? 'SCHLÄFT' : count ? `${COMES[count.next] ?? '?'} IN` : '');
  px($('lunaBars'), dark <= 0.5 && count ? whole(count.bars) : '');
  $('luna').className = dark > 0.5 || alone ? 'lost' : count && count.bars <= 2 ? 'near' : '';
});
/** @type {import('../audio/mic.js').Mic | null} */ let mic = null;
/** @type {SimRig | null} */ let trial = null;
/** @type {((hz: number) => number) | undefined} */ let correction;
let trouble = '', linkTrouble = '', held = false;
// one input at a time: the recorder takes it from the listening, and while it records the listening stays off
const tape = recorder({
  taking: () => { if (mic) stopSound(); },
  changed: () => { if (tape.running) void stayAwake(); else if (!mic && !trial) letSleep(); render(); },
  making: () => radio.making,
});
// the same tab, without a cable: what the FM-1 says over its link, rendered on the phone
const byCode = !!keyIn(location.hash); // opened by the QR code that brings the FUNK file
const film = camera({
  changed: () => { if (film.running) void stayAwake(); else if (!mic && !trial && !tape.running && !radio.running) letSleep(); render(); },
  clock,
  making: () => radio.making,
});
const radio = funk({
  send: (m) => { session.link?.transport.send([m]); return !!session.link; },
  linked: () => !!session.link && !trial,
}, {
  changed: () => { if (radio.running) void stayAwake(); else if (!mic && !trial && !tape.running) letSleep(); render(); },
  listed: () => tape.show(),
  clock,
  awake: () => !!awake && !awake.released,
  film,
});
session.other = (/** @type {Uint8Array} */ m) => radio.take(m);
/** @param {'wired' | 'radio'} which */
function source(which) {
  for (const id of ['wired', 'radio']) $(id).hidden = id !== which;
  $('srcWired').classList.toggle('here', which === 'wired');
  $('srcRadio').classList.toggle('here', which === 'radio');
  if (which === 'radio') { if (!tape.running) tape.close(); void radio.list(); void film.list(); } else film.close();
  render();
}
$('srcWired').onclick = () => source('wired');
$('srcRadio').onclick = () => source('radio');
$('srcWired').classList.add('here');
const whole = (/** @type {number} */ v) => String(Math.round(v));
const said = (/** @type {number} */ v) => v.toFixed(v % 1 && Math.abs(v) < 10 ? 1 : 0).replace('.', ',').replace(/,0$/, '');

/** How it sounds, in one word. @param {number} hz */
const wordFor = (hz) => (hz < 250 ? 'DRÖHNT' : hz < 1200 ? 'NÄSELT' : hz < 4000 ? 'SCHREIT' : 'ZISCHT');
const NAMES = { ring: 'RING', lowCut: 'LOW CUT', low: 'LOW', mid: 'MID', high: 'HIGH' };
const COMES = ['', 'BREAK', 'BUILD', 'DROP', 'TRACK'];

/** @param {string} tab */
function show(tab) {
  for (const id of ['rig', 'status', 'tape', 'connect']) $(id).hidden = id !== tab;
  if (tab === 'tape') tape.show(); else { if (!tape.running) tape.close(); film.close(); }
  for (const b of document.querySelectorAll('nav button')) b.classList.toggle('here', /** @type {HTMLElement} */ (b).dataset.tab === tab);
  render();
}

function render() {
  const chip = button('source');
  px(chip, trial ? 'PROBE' : session.canSend ? 'FM-1' : session.link ? '...' : 'OHNE FM-1');
  chip.className = `chip ${trial ? 'trial' : session.canSend ? 'on' : ''}`;
  // beside the word only while there is nothing to be done: a finding gets all the attention
  $('little').hidden = !!session.finding;
  little.show($('luna').hidden && !$('rig').hidden && !session.finding);
  const alarm = alarmText();
  $('alarm').hidden = !alarm;
  $('alarm').textContent = alarm;
  if (!$('rig').hidden) renderRig();
  if (!$('status').hidden) renderStatus();
  if (!$('connect').hidden) renderConnect();
  if (!$('tape').hidden) { tape.render(); radio.render(); film.render(); }
  document.querySelector('nav [data-tab=tape]')?.classList.toggle('rec', tape.running || radio.running);
}

function alarmText() {
  if (tape.alarm()) return tape.alarm();
  if (radio.alarm()) return radio.alarm();
  if (film.alarm()) return film.alarm();
  if (trouble) return trouble;
  if (session.link?.unanswered) return 'FM-1 antwortet nicht. Nichts geändert?';
  if (session.canSend && session.eq.bypass && !held) return 'RIG-EQ IST AUS. VORHER antippen schaltet ihn ein.';
  if (!session.ear || !session.picture) return '';
  if (session.picture.sound === 'clipped') return 'MIKRO ÜBERSTEUERT. Weiter weg oder echtes Mikro.';
  if (session.picture.sound === 'quiet') return 'ZU LEISE. Kommt Ton am Mikro an?';
  if (session.picture.steadyTones.length) return `DAUERTON ${whole(session.picture.steadyTones[0])} Hz. Kabel oder Rückkopplung?`;
  return '';
}

function renderRig() {
  const { picture, finding, findings, proposal, eq } = session, act = button('act');
  const listening = !!session.ear, early = (picture?.seconds ?? 0) < 12;
  $('rig').className = finding ? (proposal ? 'hit' : 'done') : '';
  act.className = 'act';
  act.disabled = false;
  if (!listening) {
    px($('word'), 'MIKRO AUS'); px($('hz'), 'LUNA'); $('much').textContent = 'Hört, was Anlage und Raum dazutun.';
    act.classList.toggle('calm', !tape.running); px($('actWord'), 'MIKRO AN'); $('actNote').textContent = tape.running ? 'erst die Aufnahme stoppen' : 'Ton bleibt im Telefon';
    act.disabled = tape.running;
  } else if (finding) {
    px($('word'), wordFor(finding.hz)); px($('hz'), `${whole(finding.hz)} HZ`);
    const sure = finding.sure > 0.85 ? 'sehr sicher' : finding.sure > 0.7 ? 'sicher' : 'vielleicht, hör hin';
    const taken = finding.amount - session.rest;
    $('much').textContent = taken > 0.5 ? `noch ${whole(session.rest)} von ${whole(finding.amount)} dB zu viel` : `${whole(finding.amount)} dB zu viel · ${sure}`;
    if (proposal) {
      const { use, total, moves } = proposal;
      if (!session.withFm1 && !session.canSend) { px($('actWord'), 'GEMACHT'); $('actNote').textContent = `dreh: ${NAMES[use]}${use === 'ring' ? ` ${whole(finding.hz)} Hz` : ''} ${use === 'lowCut' ? `${whole(total)} Hz` : `−${said(total)} dB`}`; } else {
        px($('actWord'), use === 'ring' && eq.ringCut > 0.5 && !moves ? 'MEHR' : 'SCHNEIDEN');
        $('actNote').textContent = use === 'lowCut' ? `LOW CUT ${whole(total)} Hz · kostet Kick` : `${NAMES[use]} −${said(total)} dB${moves ? ' · zieht um' : use === 'ring' ? '' : ' · breit'}`;
        act.disabled = !session.canSend;
      }
    } else {
      const done = session.rest < 2.5;
      act.disabled = true;
      px($('actWord'), done ? 'SITZT' : 'GENUG'); $('actNote').textContent = done ? `RING −${said(eq.ringCut)} dB` : 'Rest an der Anlage lösen';
    }
  } else {
    act.disabled = true;
    // most resonances escape the microphone alone, and half of them even the comparison: finding none is no all-clear
    const compared = session.withFm1;
    px($('word'), early ? 'HÖRE ZU' : compared ? 'NICHTS' : 'NUR MIKRO'); px($('hz'), early ? `${whole(Math.max(1, 12 - (picture?.seconds ?? 0)))} S` : compared ? 'KLARES' : 'UNKLAR');
    $('much').textContent = early ? 'Einfach weiterspielen.' : compared ? 'Dröhnt es doch? Ohr zählt.' : 'Ohne FM-1 bleibt viel ungehört.';
    px($('actWord'), early ? '...' : 'HÖRT MIT'); $('actNote').textContent = session.withFm1 || (early && session.canSend) ? 'Mikro gegen FM-1' : 'nur Mikro: oft daneben';
  }
  const others = findings.map((f, i) => ({ f, i })).filter(({ i }) => i !== session.chosen);
  const text = others.map(({ f }) => `${whole(f.hz)} Hz ${whole(left(f, eq, session.withFm1))} dB`);
  if ($('others').dataset.says !== text.join()) {
    $('others').dataset.says = text.join();
    $('others').replaceChildren(...others.map(({ i }, k) => { const b = document.createElement('button'); b.textContent = text[k]; b.onclick = () => session.choose(i); return b; }));
  }
  button('compare').disabled = !session.canSend || (session.isFlat && !held);
  $('compare').classList.toggle('held', held);
  const undo = session.isFlat && !!session.before;
  px($('backWord'), undo ? 'NOCHMAL' : 'ALLES ZURÜCK');
  $('backNote').textContent = undo ? 'Schnitte wieder rein' : session.isFlat ? 'nichts geschnitten' : 'Rig-EQ aus';
  button('back').disabled = (session.isFlat && !undo) || (!!session.link && !session.canSend);
  $('back').classList.toggle('on', !session.isFlat && !held);
}

function renderStatus() {
  const s = session.link?.status ?? {}, has = session.canSend, last = has && (s.next ?? 0) > 0 && (s.bars ?? 127) <= 4;
  /** @param {string} id @param {number | undefined} v @param {string} unit */
  const value = (id, v, unit) => px($(id), has && v !== undefined ? `${whole(v)}${unit}` : '-');
  const bar = (/** @type {string} */ id, /** @type {number} */ share, /** @type {boolean} */ hot) => { $(id).style.width = `${has ? Math.max(0, Math.min(100, share * 100)) : 0}%`; $(id).classList.toggle('hot', hot); };
  $('status').classList.toggle('red', last);
  px($('nextWord'), has && s.next ? `${COMES[s.next] ?? '?'} IN` : 'DANACH'); px($('nextBars'), has && s.next && s.bars !== undefined ? (s.bars >= 127 ? '99+' : whole(s.bars)) : '-');
  value('loudness', s.loudness, ' DB'); bar('loudnessBar', ((s.loudness ?? -60) + 40) / 40, false);
  value('limiter', s.limiter && -s.limiter, ' DB'); bar('limiterBar', (s.limiter ?? 0) / 12, (s.limiter ?? 0) > 6);
  value('cpu', s.cpu, '%'); bar('cpuBar', (s.cpu ?? 0) / 100, (s.cpu ?? 0) > 85);
  const steps = s.battery ?? -1;
  px($('battery'), !has || steps < 0 ? '-' : steps ? '' : 'LEER');
  [...$('batteryBars').children].forEach((u, i) => { u.classList.toggle('on', has && i < steps); u.classList.toggle('hot', has && i < steps && steps === 1); });
  $('statusNote').textContent = has ? '' : 'Kommt vom FM-1. Verbinden unter START.';
}

function renderConnect() {
  $('mic').classList.toggle('on', !!mic);
  $('deviceLine').hidden = device.options.length === 0;
  px($('micWord'), mic ? 'MIKRO AUS' : 'MIKRO AN');
  $('micNote').textContent = mic ? mic.label : tape.running ? 'erst die Aufnahme stoppen' : 'Ton bleibt im Telefon';
  button('mic').disabled = tape.running;
  const facts = [];
  if (!micHere()) facts.push('Kein Mikro hier: die Seite braucht HTTPS.');
  if (mic) {
    facts.push(`${mic.rate} Hz${mic.micRate && mic.micRate !== mic.rate ? ` (Gerät ${mic.micRate} Hz)` : ''}${correction ? ', kalibriert' : ''}.`);
    if (mic.filtered.length) facts.push(`Achtung: ${mic.filtered.join(', ')} läuft trotzdem.`);
  }
  if (!mic || mic.builtIn) facts.push('Eingebaute Mikros hören unter 60–100 Hz wenig und übersteuern auf der Bühne. Besser ein Messmikro am USB-C.');
  $('micFacts').textContent = facts.join(' ');
  const open = !!session.link && !trial;
  $('bleNote').textContent = open && session.link?.transport.name === 'BLUETOOTH' ? 'trennen' : bleHere() ? 'Bluetooth' : 'geht hier nicht';
  $('usbNote').textContent = open && session.link?.transport.name === 'USB' ? 'trennen' : midiHere() ? 'Kabel, MIDI' : 'geht hier nicht';
  button('ble').disabled = !bleHere(); button('usb').disabled = !midiHere();
  const answer = session.canSend ? 'Verbunden.' : session.link?.deaf ? 'Verbunden, aber der FM-1 antwortet nicht. Am FM-1 MIDI CH auf ALL stellen und Stampf starten.' : 'Verbunden, warte auf Antwort …';
  $('linkFacts').textContent = linkTrouble || (open ? answer : bleHere() || midiHere() ? 'Am FM-1: OPTIONS, BLUETOOTH an.' : 'Dieser Browser kann weder Bluetooth noch MIDI (iPhone). Messen geht, die Werte drehst du am FM-1 selbst.');
  px($('trialWord'), trial ? 'PROBE STOPPEN' : 'PROBELAUF');
  $('trial').classList.toggle('on', !!trial);
}

/** @type {WakeLockSentinel | null} */ let awake = null;
async function stayAwake() {
  if (!(mic || trial || tape.running || radio.running || film.running) || document.visibilityState !== 'visible' || (awake && !awake.released)) return;
  awake = await navigator.wakeLock?.request('screen').catch(() => null) ?? null;
}
document.addEventListener('visibilitychange', stayAwake);
function letSleep() { if (awake) { void awake.release(); awake = null; } }

function stopSound() {
  mic?.stop(); mic = null;
  if (trial) { trial.stop(); trial = null; session.disconnect(); }
  session.ear = null; session.picture = null; heart.forget(); session.startOver();
  if (!tape.running && !radio.running && !film.running) letSleep();
}
async function startMic() {
  if (tape.running) return;
  tape.close();
  stopSound();
  trouble = '';
  try {
    mic = await openMic(device.value || undefined, (x) => session.hear(x), () => { stopSound(); trouble = 'Mikro ist weg.'; render(); });
    session.listen(mic.rate, correction);
    const list = await microphones(), now = mic.label;
    device.replaceChildren(...list.map((d, i) => new Option(d.label || `Mikro ${i + 1}`, d.id, false, d.label === now)));
  } catch (e) {
    trouble = !micHere() ? 'Kein Mikro: die Seite braucht HTTPS.' : e instanceof DOMException && e.name === 'NotAllowedError' ? 'Mikro nicht erlaubt. In den Browser-Einstellungen freigeben.' : 'Mikro geht nicht auf.';
  }
  await stayAwake();
  render();
}
/** @param {import('../link/transport.js').Transport} transport */
async function link(transport) {
  if (trial) stopSound();
  if (session.link) { const same = session.link.transport.name === transport.name; session.disconnect(); if (same) return; }
  linkTrouble = 'Verbinde …';
  render();
  try { await session.connect(transport); linkTrouble = ''; } catch (e) { linkTrouble = e instanceof Trouble ? e.message : 'Verbindung ging nicht.'; }
  render();
}
async function startTrial() {
  const running = !!trial;
  stopSound();
  if (running) return render();
  const asked = new URLSearchParams(location.search), hz = Number(asked.get('hz') ?? 82);
  trial = new SimRig({ show: true, modes: hz ? [{ hz, t60: 1.4, gain: 9 }] : [] });
  session.listen(SIM_RATE);
  if (asked.get('link') !== 'no') await session.connect(trial.transport());
  trial.play((x) => session.hear(x), Number(asked.get('speed') ?? 1));
  await stayAwake();
  show('rig');
}

for (const b of document.querySelectorAll('nav button')) b.addEventListener('click', () => show(/** @type {HTMLElement} */ (b).dataset.tab ?? 'rig'));
/** @param {boolean} yes */
const luna = (yes) => { $('luna').hidden = !yes; sky.show(yes); render(); };
$('logo').onclick = () => luna(true);
$('luna').onclick = () => luna(false);
$('source').onclick = () => show('connect');
$('act').onclick = () => (session.ear ? session.cut() : startMic());
$('back').onclick = () => (session.isFlat ? session.restore() : session.back());
const hold = (/** @type {boolean} */ on) => { if (held === on || (on && button('compare').disabled)) return; held = on; session.compare(on); render(); };
$('compare').addEventListener('pointerdown', (e) => { $('compare').setPointerCapture(e.pointerId); hold(true); });
for (const end of ['pointerup', 'pointercancel', 'lostpointercapture']) $('compare').addEventListener(end, () => hold(false));
$('compare').addEventListener('keydown', (e) => { if (e.key === ' ' && !e.repeat) hold(true); });
$('compare').addEventListener('keyup', (e) => { if (e.key === ' ') hold(false); });
addEventListener('blur', () => hold(false));
$('compare').addEventListener('contextmenu', (e) => e.preventDefault());
$('mic').onclick = () => { if (mic) { stopSound(); render(); } else void startMic(); };
device.onchange = () => { if (mic) void startMic(); };
$('calibration').onchange = async (e) => {
  const file = /** @type {HTMLInputElement} */ (e.target).files?.[0];
  try { correction = file ? readCalibration(await file.text()) : undefined; trouble = ''; } catch (x) { correction = undefined; trouble = x instanceof Error ? x.message : ''; }
  if (mic) session.listen(mic.rate, correction);
  render();
};
$('ble').onclick = () => link(bleTransport());
$('usb').onclick = () => link(midiTransport());
$('trial').onclick = startTrial;

setInterval(() => { if (!$('rig').hidden) draw(canvas, session.ear?.shown ?? null, session.findings, session.chosen, session.eq); }, 80);
setInterval(render, 1000); // an FM-1 that falls silent sends nothing that would say so
show('rig');
if (byCode) { show('tape'); source('radio'); }
void tape.rescue().then((found) => { if (found) show('tape'); });
if ('serviceWorker' in navigator) {
  const before = !!navigator.serviceWorker.controller; // the first visit has nothing to replace
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (before && !mic && !trial && !tape.running && !radio.running && !film.running && !session.link) location.reload(); });
  void navigator.serviceWorker.register('sw.js').catch(() => {});
}
