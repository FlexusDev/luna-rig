/** One input, its sound going to the worker that writes it down. */
import { OFF, WORDS, microphones } from './mic.js';
import { Sides } from './wav.js';

/** A cable to the FM-1 or another device: preferred over the phone's own microphone. */
export const CABLE = /usb|felucca|fm-?1/i;
const worker = () => new Worker(new URL('./tape-worker.js', import.meta.url), { type: 'module' });

/** @returns {Promise<string[]>} the recordings that were cut off and are whole again */
export const mend = () => new Promise((done) => {
  const w = worker();
  const end = (/** @type {string[]} */ names) => { w.terminate(); done(names); };
  w.onmessage = (e) => end(e.data.names);
  w.onerror = () => end([]);
  w.postMessage({ kind: 'mend' });
});

/**
 * What the phone sees on its cable, in words for the player. Sound and MIDI come over the same cable, so one tells about the other.
 * @param {string[]} inputs names of the audio inputs @param {string[] | null} midi names of the MIDI ports, null: not to be asked
 */
export function whatIsThere(inputs, midi) {
  const cable = inputs.find((n) => CABLE.test(n)), names = `Ton-Eingänge: ${inputs.map((n) => n || 'ohne Namen').join(', ') || 'keine'}. MIDI: ${midi ? midi.join(', ') || 'nichts' : 'nicht erlaubt'}.`;
  if (cable) return `KABEL GUT: „${cable}“ ist da. Oben bei Eingang wählen. ${names}`;
  if (midi?.length) return `KABEL GUT, ABER KEIN TON: das Telefon sieht das Gerät nur als MIDI. ${names}`;
  if (!midi) return `KEIN USB-TON ZU SEHEN. Ob das Kabel gut ist, zeigt erst MIDI: bitte erlauben und nochmal tippen. ${names}`;
  return `NICHTS AM KABEL. Anderes Kabel (Daten, nicht nur Laden) oder OTG-Adapter probieren, OTG in den Einstellungen einschalten. ${names}`;
}

/**
 * @typedef {{ peak: [number, number], clipped: boolean, sides: 'stereo' | 'mono' | null, bytes: number }} Level
 * @typedef {{ level: (l: Level) => void, stopped: (why: 'full' | 'long' | 'asked' | 'failed') => void, gone: () => void }} Hears
 * @typedef {{
 *   id: string, label: string, rate: number, channels: 1 | 2, deviceRate: number | undefined, filtered: string[],
 *   start: (name: string) => void, stop: () => void, close: () => void
 * }} Input  rate, channels: of the file that gets written; deviceRate: of the device, if the browser tells
 */

/** @param {string | undefined} id none: the cable's input if one is listed @param {Hears} on @returns {Promise<Input>} */
export async function openInput(id, on) {
  const voice = { ...OFF, voiceIsolation: false };
  const ask = (/** @type {string | undefined} */ device) => navigator.mediaDevices.getUserMedia({
    audio: { ...voice, channelCount: { ideal: 2 }, sampleRate: { ideal: 48000 }, ...(device ? { deviceId: { exact: device } } : {}) },
  });
  let stream = await ask(id);
  if (!id) {
    // names are only told once an input was allowed
    const cable = (await microphones()).find((d) => CABLE.test(d.label));
    if (cable && cable.id !== stream.getAudioTracks()[0].getSettings().deviceId) {
      stream.getTracks().forEach((t) => t.stop());
      stream = await ask(cable.id);
    }
  }
  const [track] = stream.getAudioTracks(), settings = /** @type {MediaTrackSettings & Record<string, unknown>} */ (track.getSettings());
  const context = new AudioContext({ latencyHint: 'playback', sampleRate: settings.sampleRate === 44100 ? 44100 : 48000 });
  const channels = settings.channelCount === 1 ? 1 : 2;
  const w = worker(), sides = new Sides();
  const close = () => { navigator.mediaDevices.removeEventListener('devicechange', look); track.stop(); w.terminate(); void context.close(); };
  const look = async () => {
    const there = (await microphones()).some((d) => d.id === settings.deviceId);
    if (!there && context.state !== 'closed') on.gone();
  };
  try {
    await context.audioWorklet.addModule(new URL('./tape-worklet.js', import.meta.url));
    await context.resume();
  } catch (e) {
    close();
    throw e;
  }
  const tape = new AudioWorkletNode(context, 'tape', { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 2, channelCountMode: 'explicit' });
  const { port1, port2 } = new MessageChannel();
  tape.port.postMessage(port1, [port1]);
  w.postMessage({ kind: 'input', port: port2 }, [port2]);
  w.onmessage = ({ data: m }) => {
    if (m.kind === 'level') {
      const heard = sides.hear(Math.max(...m.peak), m.apart, m.frames / context.sampleRate);
      on.level({ peak: m.peak, clipped: m.clipped, sides: settings.channelCount === 1 ? 'mono' : heard, bytes: m.bytes });
    } else if (m.kind === 'stopped') on.stopped(m.why);
    else if (m.kind === 'failed') on.stopped('failed');
  };
  w.onerror = () => on.stopped('failed');
  const mute = new GainNode(context, { gain: 0 });
  context.createMediaStreamSource(stream).connect(tape).connect(mute).connect(context.destination);
  // an interrupted phone (a call) suspends the sound: take it up again
  context.onstatechange = () => { if (context.state !== 'running' && context.state !== 'closed') void context.resume().catch(() => {}); };
  // a pulled cable does not always end the track: Android may quietly go over to another microphone
  track.addEventListener('ended', on.gone);
  navigator.mediaDevices.addEventListener('devicechange', look);
  return {
    id: settings.deviceId ?? '', label: (await microphones()).find((d) => d.id === settings.deviceId)?.label || track.label || 'Mikrofon', rate: context.sampleRate, channels, deviceRate: settings.sampleRate,
    filtered: /** @type {(keyof typeof WORDS)[]} */ (Object.keys(WORDS)).filter((k) => settings[k] === true).map((k) => WORDS[k]),
    start: (name) => w.postMessage({ kind: 'start', name, rate: context.sampleRate, channels }),
    stop: () => w.postMessage({ kind: 'stop' }),
    close,
  };
}
