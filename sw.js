'use strict';
const scope = self.registration.scope;
const base = new URL(scope);
const prefix = 'ATV-Agenda-Veterinaria:' + scope + ':';
const release = '2.0.1';
const cacheName = prefix + release;
// Actualiza la versión y genera las huellas antes de cada despliegue.
const files = /* precache:start */ {
  "index.html": "3b2ebf8f4961896d877e6c5a3c8b171c7893975cdf3d4b618c240ac188212d0e",
  "manifest.webmanifest": "783a6c7354ebf537d4212f61139d4f7109fad2dee116e2ef2102162da04c2386",
  "css/styles.css": "fbe07f69ce1f56b0215576b8545a20c939d94d2aa18c9af3e66a97574c4c52c0",
  "templates/medicamentos.csv": "228e3fee65763ef8ef3a9673180f71fc2050cad90495976f3ad1ac17cdb0c59a",
  "js/agenda.js": "e7f2b1cfaa9abf8f7d9b2f4ed10f047adaab3b517c61a720067de33f3623c379",
  "js/app.js": "fea81ca752eb5f3d32f722752fb6a8c68f2ae424acc8ff3081002306f468f895",
  "js/backup.js": "7adbfa820150456c88a6f83db5cfe143592104829d21bfdfe291468a02f4ce7f",
  "js/clinical-ui.js": "c6e37b6ae3edca1846e06fd2ebe0f64e3c1eeb2f9d2f270cd9f092e3bc1d99de",
  "js/database.js": "94fff3ea9d77c1c1f9745103629a74b3d8596669682e399e3956255552b62906",
  "js/medications.js": "1ed125179603fa7ae9ec4bc05da0cffdbfcb86ede1b8f0d68a7231a1898a3149",
  "js/migrations.js": "20690f3710b037364697b64255ef10f2ae21a617aeefd55f4b65a4f689487a31",
  "js/model.js": "722994c4e49d11ab6d51bc19c2005b0fdc37d7ef2898dd7aa4d211f6d3644775",
  "js/photos.js": "d57d0654c32d3ca8e972ba96dbbd0b251380858f568d0ab21b1725194b1e402b",
  "js/pwa.js": "68bba50913a63ee83de0074241939ee585d751907206cbca2832cbc77580672b",
  "js/settings.js": "93c48f69936a9f2f56f745f42c0db1976925cbc055a52847dbc74ecd9034ae14",
  "js/time.js": "17f0f0f9cd396b94533629854c21c2c4261d1f5b7c4bf72954bdf1482ac1d026",
  "js/ui.js": "ad2f17b191e0f807ba7a772cd8389645620b91ad70f604dc59e6f134208871db",
  "icons/apple-touch-icon.png": "c16e0a523650260e87ddec83bd4de79a58659cd94020bb6a65f059194201dbaf",
  "icons/icon-192.png": "bc1714d3e7f105b70b50157680cbe719e3946a032aff7440705affae8e08a98e",
  "icons/icon-512.png": "74a2730f483ca30c663d5e15ac0c3b9cfd0cb734a41ad70b69c4c62d731ed6e9",
  "icons/icon-maskable.png": "74a2730f483ca30c663d5e15ac0c3b9cfd0cb734a41ad70b69c4c62d731ed6e9"
} /* precache:end */;
const urls = new Map(Object.entries(files).map(([path, hash]) => [new URL(path, scope).href, hash]));
const home = new URL('index.html', scope).href;

async function checkHash(response, expected) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', await response.clone().arrayBuffer()));
  return Array.from(digest, byte => byte.toString(16).padStart(2,'0')).join('') === expected;
}

self.addEventListener('install', event => event.waitUntil((async () => {
  try {
    // Validate the entire release before creating its cache.
    const responses = await Promise.all([...urls].map(async ([url, hash]) => {
      const response = await fetch(url,{cache:'reload',credentials:'same-origin',redirect:'error'});
      if (!response.ok || !(await checkHash(response,hash))) throw new Error('Recursos de versión incompletos');
      return [url,response];
    }));
    const cache = await caches.open(cacheName);
    for (const [url,response] of responses) await cache.put(url,response);
  } catch (error) {
    for (const client of await self.clients.matchAll({includeUncontrolled:true,type:'window'})) {
      if (client.url.startsWith(scope)) client.postMessage({type:'PRECACHE_ERROR'});
    }
    throw error;
  }
})()));

self.addEventListener('activate', event => event.waitUntil((async () => {
  for (const key of await caches.keys()) if (key.startsWith(prefix) && key !== cacheName) await caches.delete(key);
  await self.clients.claim();
})()));

self.addEventListener('message', event => {
  if (event.data?.type === 'CHECK_OFFLINE') {
    event.waitUntil((async () => {
      const cache = await caches.open(cacheName);
      const found = await Promise.all([...urls.keys()].map(url => cache.match(url)));
      event.source.postMessage({type:'OFFLINE_STATUS',ready:found.length > 0 && found.every(Boolean)});
    })());
  }
  if (event.data?.type === 'ACTIVATE_UPDATE') {
    event.waitUntil((async () => {
      const windows = await self.clients.matchAll({type:'window',includeUncontrolled:true});
      if (windows.some(client => client.id !== event.source.id && client.url.startsWith(scope))) {
        event.source.postMessage({type:'UPDATE_BLOCKED'});
      } else await self.skipWaiting();
    })());
  }
});

self.addEventListener('fetch', event => {
  const request = event.request, url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== base.origin || !url.pathname.startsWith(base.pathname)) return;
  const isHome = request.mode === 'navigate' && (url.pathname === base.pathname || url.pathname === new URL(home).pathname);
  const key = isHome ? home : url.href;
  if (!urls.has(key)) return;
  event.respondWith((async () => {
    const cache = await caches.open(cacheName);
    const stored = await cache.match(key);
    if (stored) return stored;
    const response = await fetch(key,{cache:'reload',credentials:'same-origin',redirect:'error'});
    if (!response.ok || !(await checkHash(response,urls.get(key)))) return Response.error();
    await cache.put(key,response.clone());
    return response;
  })());
});
