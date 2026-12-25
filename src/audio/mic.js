/**
 * @typedef {{ label: string, rate: number, micRate: number | undefined, builtIn: boolean, filtered: string[], stop: () => void }} Mic
 *   rate: of the samples that come; micRate: of the device, if the browser tells; filtered: what the browser does to the sound
 *   although it was asked not to
 */
export const OFF = /** @type {const} */ ({ echoCancellation: false, noiseSuppression: false, autoGainControl: false });
export const WORDS = { echoCancellation: 'Echofilter', noiseSuppression: 'Rauschfilter', autoGainControl: 'Auto-Pegel', voiceIsolation: 'Stimmenfilter' };
const OUTSIDE = /usb|umik|extern|interface|umc|scarlett|dayton|minidsp|røde|rode|wired|headset|kopfh/i;

export const micHere = () => !!navigator.mediaDevices?.getUserMedia;

/** @returns {Promise<{ id: string, label: string }[]>} labels are empty until the microphone was allowed once */
export async function microphones() {
  const all = await navigator.mediaDevices.enumerateDevices();
  return all.filter((d) => d.kind === 'audioinput' && d.deviceId !== 'communications').map((d) => ({ id: d.deviceId, label: d.label }));
}

/** @param {string | undefined} id @param {(samples: Float32Array) => void} hear @param {() => void} ended @returns {Promise<Mic>} */
export async function openMic(id, hear, ended) {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { ...OFF, channelCount: 1, ...(id ? { deviceId: { exact: id } } : {}) } });
  const [track] = stream.getAudioTracks(), settings = track.getSettings();
  const context = new AudioContext({ latencyHint: 'playback' });
  try {
    await context.audioWorklet.addModule(new URL('./worklet.js', import.meta.url));
    await context.resume();
  } catch (e) {
    track.stop();
    await context.close();
    throw e;
  }
  const tap = new AudioWorkletNode(context, 'tap', { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 1, channelCountMode: 'explicit' });
  tap.port.onmessage = (e) => hear(e.data);
  const mute = new GainNode(context, { gain: 0 }); // a node that leads nowhere is not run everywhere; this one leads out, silently
  context.createMediaStreamSource(stream).connect(tap).connect(mute).connect(context.destination);
  track.addEventListener('ended', ended);
  const label = track.label || 'Mikrofon';
  return {
    label, rate: context.sampleRate, micRate: settings.sampleRate, builtIn: !OUTSIDE.test(label),
    filtered: /** @type {(keyof typeof OFF)[]} */ (Object.keys(OFF)).filter((k) => settings[k] === true).map((k) => WORDS[k]),
    stop() { track.stop(); void context.close(); },
  };
}
