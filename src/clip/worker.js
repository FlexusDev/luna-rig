/**
 * Beside the page: writes a film as the camera delivers it, and afterwards lays the rendered sound under it. The picture is copied as it
 * is, not compressed a second time.
 * The page sends {kind: 'open', name, about}, {kind: 'piece', blob} .., {kind: 'close', name, about}; {kind: 'make', name, wav, shift}.
 * Back: {kind: 'closed', name}, {kind: 'progress', share}, {kind: 'made', name, by}, {kind: 'failed', name, what}.
 */
import {
  AudioSample, AudioSampleSink, AudioSampleSource, BlobSource, EncodedPacketSink, EncodedVideoPacketSource, Input, MATROSKA, MP4, Mp4OutputFormat, Output,
  Quality, StreamTarget, WEBM, canEncodeAudio,
} from '../vendor/mediabunny.min.mjs';
import { FOLDER } from '../audio/shelf.js';
import { HEAD, readHeader } from '../audio/wav.js';
import { Onsets, STEP, match } from './match.js';
import { CLIPS, about, tell } from './store.js';

const say = (/** @type {object} */ m) => postMessage(m);
const folder = async (/** @type {string} */ name) => (await navigator.storage.getDirectory()).getDirectoryHandle(name, { create: true });
const there = async (/** @type {string} */ name) => (await (await folder(CLIPS)).getFileHandle(name)).getFile().catch(() => null);
const writer = async (/** @type {string} */ name) => {
  const file = await /** @type {any} */ (await (await folder(CLIPS)).getFileHandle(name, { create: true })).createSyncAccessHandle();
  file.truncate(0);
  return file;
};
/** @type {{ file: any, at: number } | null} */ let film = null;

/** The rendered sound, read where it is needed. @param {File} file */
async function openWav(file) {
  const h = readHeader(new Uint8Array(await file.slice(0, HEAD).arrayBuffer()));
  if (!h || !h.bytes) throw new Error('no sound');
  const wide = h.channels * 2, frames = Math.floor(h.bytes / wide);
  return {
    rate: h.rate, channels: h.channels, frames,
    /** what lies before the beginning or behind the end is silence @param {number} from @param {number} n frames */
    async read(from, n) {
      const out = new Int16Array(n * h.channels), a = Math.max(0, from), b = Math.min(frames, from + n);
      if (b > a) out.set(new Int16Array(await file.slice(HEAD + a * wide, HEAD + b * wide).arrayBuffer()), (a - from) * h.channels);
      return out;
    },
  };
}
/** @param {Int16Array} pcm @param {number} channels */
function mono(pcm, channels) {
  const out = new Float32Array(pcm.length / channels);
  for (let i = 0; i < out.length; i++) out[i] = channels === 2 ? (pcm[2 * i] + pcm[2 * i + 1]) / 65536 : pcm[i] / 32768;
  return out;
}

/** What the camera's microphone heard, from the film's time 0 on. @param {any} track */
async function hearFilm(track) {
  /** @type {Onsets | null} */ let on = null;
  let frames = 0;
  for await (const s of new AudioSampleSink(track).samples()) {
    on ??= new Onsets(s.sampleRate);
    const missing = Math.round(s.timestamp * s.sampleRate) - frames;
    if (missing > s.sampleRate / 50) { on.add(new Float32Array(missing)); frames += missing; }
    const data = new Float32Array(s.numberOfFrames);
    s.copyTo(data, { format: 'f32-planar', planeIndex: 0 });
    on.add(data);
    frames += s.numberOfFrames;
    s.close();
  }
  return on;
}

/** @param {string} name @param {string} wavName @param {number} shift seconds the sound is to come later than now */
async function make(name, wavName, shift) {
  const know = await about(name);
  if (!know) throw new Error('no film');
  const wavFile = await (await (await folder(FOLDER)).getFileHandle(wavName)).getFile(), wav = await openWav(wavFile);
  const raw = know.laid ? null : await there(`${name}.raw`).catch(() => null), source = raw ?? await there(`${name}.mp4`);
  const input = new Input({ formats: [MP4, WEBM, MATROSKA], source: new BlobSource(source) });
  const video = await input.getPrimaryVideoTrack(), heard = raw && await input.getPrimaryAudioTrack();
  if (!video) throw new Error('no picture');
  let { lead, rate, by } = { lead: know.lead, rate: know.laid ? 1 : know.rate ?? 1, by: know.by };
  const guess = know.guess ?? lead;
  let likeness = know.likeness;
  if (raw) {
    by = 'clock';
    const film = heard ? await hearFilm(heard).catch(() => null) : null;
    if (film) {
      const early = 1.5, from = Math.round((lead - early) * wav.rate), sound = new Onsets(wav.rate), all = Math.round((film.length * STEP + 2 * early) * wav.rate);
      for (let at = 0; at < all; at += wav.rate) sound.add(mono(await wav.read(from + at, Math.min(wav.rate, all - at)), wav.channels));
      const found = match(film, sound, early);
      if (found) { lead = from / wav.rate + found.lead; rate = found.rate; by = 'sound'; likeness = found.likeness; }
    }
  }
  lead -= shift;
  const quality = new Quality({ bitrate: 256_000 }), aac = await canEncodeAudio('aac', { numberOfChannels: wav.channels, sampleRate: wav.rate, quality });

  const file = await writer(`${name}.new`);
  try {
    const output = new Output({ format: new Mp4OutputFormat({ fastStart: false }), target: new StreamTarget(new WritableStream({ write: (/** @type {any} */ c) => { if (file.write(c.data, { at: c.position }) < c.data.length) throw new Error('full'); } })) });
    const picture = new EncodedVideoPacketSource(await video.getCodec());
    output.addVideoTrack(picture, { rotation: await video.getRotation() });
    // (what an encoder puts in front of the sound, Mediabunny measures and takes off)
    const tone = new AudioSampleSource(aac ? { codec: 'aac', quality } : { codec: 'opus', quality, transform: { sampleRate: 48000 } });
    output.addAudioTrack(tone);
    await output.start();
    const packets = new EncodedPacketSink(video), meta = { decoderConfig: await video.getDecoderConfig() };
    const first = await packets.getFirstKeyPacket(), end = await video.computeDuration();
    if (!first) throw new Error('no picture');
    const begin = first.timestamp, start = Math.round((lead + begin * rate) * wav.rate), whole = (end - begin) * rate;
    let laid = 0, told = 0;
    const sound = async (/** @type {number} */ until) => {
      while (laid < Math.min(until, whole) * wav.rate) {
        const n = Math.min(4096, Math.ceil(whole * wav.rate) - laid);
        if (n <= 0) return;
        const s = new AudioSample({ data: await wav.read(start + laid, n), format: 's16', numberOfChannels: wav.channels, sampleRate: wav.rate, timestamp: laid / wav.rate });
        await tone.add(s);
        s.close();
        laid += n;
      }
    };
    for await (const p of packets.packets(first)) {
      const t = (p.timestamp - begin) * rate;
      if (t < 0) continue;
      await sound(t + 0.5);
      await picture.add(p.clone({ timestamp: t, duration: p.duration * rate }), meta);
      if (performance.now() - told > 250) { told = performance.now(); say({ kind: 'progress', share: whole ? t / whole : 0 }); }
    }
    await sound(whole);
    await output.finalize();
    file.flush(); file.close();
    // the new one is whole: now it takes the place of what it was made from
    const dir = await folder(CLIPS), done = /** @type {any} */ (await dir.getFileHandle(`${name}.new`));
    await done.move(`${name}.mp4`);
    await tell(name, { ...know, lead: start / wav.rate, rate: 1, by, laid: true, guess, likeness, seconds: whole });
    if (raw) await dir.removeEntry(`${name}.raw`);
    say({ kind: 'made', name, by });
  } catch (e) {
    try { file.close(); } catch { /* closed already */ }
    await (await folder(CLIPS)).removeEntry(`${name}.new`).catch(() => {});
    throw e;
  }
}

let queue = Promise.resolve();
onmessage = (e) => {
  const m = e.data;
  queue = queue.then(async () => {
    if (m.kind === 'open') { await tell(m.name, m.about); film = { file: await writer(`${m.name}.raw`), at: 0 }; } // told first: a film cut off by a crash is still known
    else if (m.kind === 'piece' && film) {
      const bytes = new Uint8Array(await m.blob.arrayBuffer()), n = film.file.write(bytes, { at: film.at });
      film.at += n;
      film.file.flush();
      if (n < bytes.length) throw new Error('full');
    } else if (m.kind === 'close') {
      film?.file.close(); film = null;
      await tell(m.name, m.about);
      say({ kind: 'closed', name: m.name });
    } else if (m.kind === 'make') await make(m.name, m.wav, m.shift ?? 0);
  }).catch((x) => { say({ kind: 'failed', name: m.name ?? '', what: x instanceof Error ? x.message : String(x), at: m.kind }); });
};
