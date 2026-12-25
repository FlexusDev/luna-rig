// Keeps the whole app on the phone, so that it starts without a network. A new version takes over at once; the page then loads itself anew (app.js).
const VERSION = 'fd5ba83bdfca';
const FILES = ["icons/icon-180.png","icons/icon-192.png","icons/icon-512.png","index.html","manifest.webmanifest","src/audio/mic.js","src/audio/recorder.js","src/audio/shelf.js","src/audio/tape-worker.js","src/audio/tape-worklet.js","src/audio/wav.js","src/audio/worklet.js","src/core/advice.js","src/core/bands.js","src/core/calibration.js","src/core/ear.js","src/core/evidence.js","src/core/falls.js","src/core/fft.js","src/core/judge.js","src/core/listener.js","src/core/reference.js","src/core/solve.js","src/link/ble.js","src/link/blemidi.js","src/link/protocol.js","src/link/riglink.js","src/link/transport.js","src/link/webmidi.js","src/session.js","src/sim/convolver.js","src/sim/filters.js","src/sim/fm1.js","src/sim/groove.js","src/sim/rig.js","src/sim/rng.js","src/sim/room.js","src/spur/file.js","src/spur/funk.js","src/spur/player.js","src/spur/recording.js","src/spur/sealed.js","src/spur/store.js","src/spur/take.js","src/spur/wire.js","src/spur/worker.js","src/ui/app.js","src/ui/heart.js","src/ui/luna.js","src/ui/moon.js","src/ui/pixels.js","src/ui/recorder.js","src/ui/spectrum.js","style.css"];
const NAME = `luna-rig-${VERSION}`;

self.addEventListener('install', (e) => e.waitUntil(caches.open(NAME).then((c) => c.addAll(['./', ...FILES].map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((names) => Promise.all(names.filter((n) => n.startsWith('luna-rig-') && n !== NAME).map((n) => caches.delete(n)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  if (e.request.method === 'GET') e.respondWith(caches.open(NAME).then((c) => c.match(e.request, { ignoreSearch: true })).then((hit) => hit ?? fetch(e.request)));
});
