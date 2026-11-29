const CACHE = 'eventos-v3.3.1';
const ASSETS = ['./','index.html','style.css','app.js','xlsx.js','modelo.js','manifest.webmanifest','icons/icon-192.png','icons/icon-512.png','assets/logo-cobreces.webp','assets/logo-wrslot.webp'];
// Instala saltando la caché HTTP para no guardar archivos antiguos.
self.addEventListener('install', e => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS.map(u => new Request(u, { cache: 'reload' })))));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('eventos-') && k !== CACHE) /* la copia de /v2/ usa «eventos2-»: no se toca */.map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
// Red primero (siempre la versión publicada); caché solo sin conexión.
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  if (u.pathname.startsWith(new URL('v2/', self.registration ? self.registration.scope : location.href).pathname)) return; // /v2/ (versión 2.0 congelada) lo gestiona su propio service worker
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then(r => {
    if (r.ok) { const c = r.clone(); caches.open(CACHE).then(k => k.put(e.request, c)); }
    return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || (e.request.mode === 'navigate' ? caches.match('./') : undefined))));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then(cs => cs.length ? cs[0].focus() : self.clients.openWindow('./')));
});
// Aviso push del servidor (3.0: nevadas de la etapa en curso). iOS exige mostrar SIEMPRE una notificación por cada push.
// Misma etiqueta que la notificación local (app.js → evTag) para que el mismo evento no salga dos veces.
// at === 0: nevada (o aviso) de comienzo de etapa; el resto, nevada durante la etapa.
self.addEventListener('push', e => {
  let d = {}; try { d = e.data ? e.data.json() : {}; } catch {}
  const ids = Array.isArray(d.ids) ? d.ids : [], tag = d.code && ids.length ? 'ev-' + d.code + '-' + ids.at(-1) : 'eventos-push';
  const inicio = d.at === 0;
  const icon = d.kind === 'clima' ? '❄ ' : '⚠ ';
  const pad = n => String(n).padStart(2, '0'), sec = Math.floor((d.at || 0) / 1000);
  const hms = pad(Math.floor(sec / 3600)) + ':' + pad(Math.floor(sec / 60) % 60) + ':' + pad(sec % 60);
  const short = d.title ? String(d.title).replace(/^Etapa \d+ \([^)]+\):\s*/, '').replace(/ al comienzo$/, '') : 'Nieve';
  const title = inicio ? '❄ Comienzo' + (d.etapa ? ' etapa ' + d.etapa : '') + ' · ' + short : icon + (d.title || 'Nevada');
  const body = inicio && d.etapa ? 'Etapa ' + d.etapa + ' · al comienzo' : d.etapa ? 'Etapa ' + d.etapa + ' · ' + hms : 'Tiempo de rally ' + hms;
  const vib = inicio ? [200, 120, 200] : [400, 150, 400, 150, 800];
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async cs => {
    const open = cs.filter(c => c.visibilityState === 'visible');
    cs.forEach(c => c.postMessage({ type: 'push', ids, code: d.code })); // la app abierta lanza el sonido local (timbre o alarma)
    const prev = await self.registration.getNotifications({ tag });
    const quiet = open.length > 0 || prev.length > 0; // ya avisado (app abierta o notificación local): se reemplaza sin volver a sonar
    return self.registration.showNotification(title, { body, tag, icon: 'icons/icon-192.png', badge: 'icons/icon-192.png',
      renotify: !quiet, silent: quiet, requireInteraction: true, vibrate: vib, data: { code: d.code, ids, inicio } });
  }));
});
// iOS/Chrome pueden renovar la suscripción: la app la vuelve a registrar al abrirse (resubscribe en app.js).
