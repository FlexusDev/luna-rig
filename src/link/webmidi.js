import { Trouble } from './transport.js';

export const midiHere = () => 'requestMIDIAccess' in navigator;
const OURS = /fm-?1/i;

/** @returns {Promise<string[] | null>} the names of what is plugged in; null: not here or not allowed */
export async function midiNames() {
  const access = midiHere() ? await navigator.requestMIDIAccess().catch(() => null) : null;
  return access && [...access.inputs.values()].filter((p) => p.state !== 'disconnected').map((p) => p.name ?? 'ohne Namen');
}

/** USB and whatever else the system lists as MIDI. @returns {import('./transport.js').Transport} */
export function midiTransport() {
  /** @type {MIDIInput | undefined} */ let input;
  /** @type {MIDIOutput | undefined} */ let output;
  return {
    name: 'USB',
    async open(on) {
      if (!midiHere()) throw new Trouble('Dieser Browser kann kein MIDI.');
      const access = await navigator.requestMIDIAccess().catch(() => { throw new Trouble('MIDI nicht erlaubt.'); });
      const pick = (/** @type {any[]} */ ports) => ports.find((p) => OURS.test(p.name ?? '')) ?? (ports.length === 1 ? ports[0] : undefined);
      input = pick([...access.inputs.values()]);
      output = pick([...access.outputs.values()]);
      if (!input || !output) throw new Trouble('Kein FM-1 am USB gefunden.');
      input.onmidimessage = (e) => { if (e.data) on.message(e.data); };
      access.onstatechange = (e) => { if (e.port && e.port.id === output?.id && e.port.state === 'disconnected') { output = undefined; on.closed(); } };
      await Promise.all([input.open(), output.open()]);
    },
    send(messages) { for (const m of messages) output?.send(m); },
    close() { if (input) input.onmidimessage = null; input?.close(); output?.close(); output = undefined; },
  };
}
