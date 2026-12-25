import { Decoder, encode } from './blemidi.js';
import { Trouble } from './transport.js';

export const SERVICE = '03b80e5a-ede8-4b33-a751-6ce34ec4c700', CHARACTERISTIC = '7772e5db-3868-4112-a1a9-f2669d106bf3';

export const bleHere = () => 'bluetooth' in navigator;

/** BLE-MIDI over Web Bluetooth. @returns {import('./transport.js').Transport} */
export function bleTransport() {
  /** @type {BluetoothDevice | undefined} */ let device;
  /** @type {BluetoothRemoteGATTCharacteristic | undefined} */ let io;
  // Web Bluetooth allows one operation at a time: writes wait for each other
  let queue = Promise.resolve();
  const write = (/** @type {Uint8Array<ArrayBuffer>} */ packet) => {
    queue = queue.then(() => io?.writeValueWithoutResponse(packet)).catch(() => {}); // a lost link reports itself
  };
  return {
    name: 'BLUETOOTH',
    async open(on) {
      if (!bleHere()) throw new Trouble('Dieser Browser kann kein Bluetooth.');
      try {
        device = await navigator.bluetooth.requestDevice({ filters: [{ services: [SERVICE] }] });
      } catch (e) {
        throw new Trouble(e instanceof DOMException && e.name === 'NotFoundError' ? 'Kein FM-1 gewählt.' : 'Bluetooth ist aus oder nicht erlaubt.');
      }
      try {
        const server = await /** @type {BluetoothRemoteGATTServer} */ (device.gatt).connect();
        const service = await server.getPrimaryService(SERVICE);
        const found = await service.getCharacteristic(CHARACTERISTIC), decoder = new Decoder();
        found.addEventListener('characteristicvaluechanged', () => {
          const v = found.value;
          if (v) for (const m of decoder.decode(new Uint8Array(v.buffer, v.byteOffset, v.byteLength))) on.message(m.data);
        });
        await found.startNotifications();
        io = found;
      } catch {
        device.gatt?.disconnect();
        throw new Trouble('FM-1 gefunden, aber keine Verbindung. BLUETOOTH im FM-1 aus und an.');
      }
      device.addEventListener('gattserverdisconnected', () => { io = undefined; on.closed(); }, { once: true });
    },
    send(messages) { for (const p of encode(messages, performance.now())) write(/** @type {Uint8Array<ArrayBuffer>} */ (p)); },
    close() { device?.gatt?.disconnect(); },
  };
}
