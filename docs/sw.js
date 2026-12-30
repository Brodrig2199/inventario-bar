// Service worker: permite instalar la app y abrirla sin red (solo la interfaz).
// Los datos SIEMPRE van al servidor (no se cachean peticiones a Apps Script ni a Google).
// Subir VERSION en cada despliegue para forzar la actualización.
const VERSION = 'inv-v31';
const SHELL = [
  './', 'index.html', 'config.js', 'manifest.json', 'css/app.css',
  'js/app.js', 'js/api.js', 'js/auth.js', 'js/poll.js', 'js/ui.js', 'js/avisos.js',
  'js/views/comunes.js', 'js/views/admin.js', 'js/views/evento.js', 'js/views/cajera.js',
  'js/views/productos.js', 'js/views/deposito.js', 'js/views/eventos.js',
  'js/views/asignar.js', 'js/views/admins.js', 'js/views/entregado.js',
  'js/views/cierre.js', 'js/views/reportes.js', 'js/views/movimientos.js', 'js/views/precios.js', 'js/views/jornadas.js', 'js/views/informes.js',
  'js/views/transferencias.js', 'js/views/regalias.js', 'js/views/inicial.js',
  'icons/icon-192.png', 'icons/icon-512.png'
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Red primero (para recibir actualizaciones), caché como respaldo sin conexión.
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  e.respondWith(
    fetch(req)
      .then(res => {
        if (res.ok) {
          const copia = res.clone();
          caches.open(VERSION).then(c => c.put(req, copia));
        }
        return res;
      })
      .catch(() => caches.match(req).then(r => r || caches.match('index.html')))
  );
});

/* ---------- Notificaciones ---------- */
// El toque llega vacío; el texto se pide al servidor con la dirección de avisos de este mismo navegador.
self.window = self;
try { importScripts('config.js'); } catch { /* sin config no se puede leer el texto: se muestra uno genérico */ }

async function leerAvisos() {
  const corte = new AbortController();
  const t = setTimeout(() => corte.abort(), 15000);
  try {
    const sub = await self.registration.pushManager.getSubscription();
    const r = await fetch(self.APP_CONFIG.WEBAPP_URL, {
      method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, signal: corte.signal,
      body: JSON.stringify({ action: 'avisos.leer', data: { endpoint: sub.endpoint } })
    });
    return (await r.json()).data.avisos;
  } catch { return []; } finally { clearTimeout(t); }
}

const mostrar = (a, extra) => self.registration.showNotification(a.titulo, {
  body: a.texto, tag: a.tag, renotify: true, icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', lang: 'es', vibrate: [200, 100, 200], data: { url: a.url }, ...extra
});

// Siempre se muestra algo: los navegadores retiran el permiso si un toque no muestra nada
async function atenderToque() {
  const avisos = await leerAvisos();
  if (avisos.length) { for (const a of avisos) await mostrar(a); return; }
  // Sin texto nuevo: otro toque que llegó junto ya lo recogió; se repone ese aviso en silencio
  const [n] = await self.registration.getNotifications();
  if (n) return mostrar({ titulo: n.title, texto: n.body, tag: n.tag, url: n.data?.url || '' }, { renotify: false, silent: true, vibrate: undefined });
  return mostrar({ titulo: 'Inventario Bar', texto: 'Hay novedades. Toque para verlas.', url: '', tag: 'novedades' });
}

let turno = Promise.resolve(); // de uno en uno, para que dos toques juntos no se pisen
self.addEventListener('push', e => {
  turno = turno.then(atenderToque, atenderToque);
  e.waitUntil(turno);
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = e.notification.data?.url || '';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(cs => {
    if (!cs.length) return self.clients.openWindow('./' + url);
    if (url) cs[0].postMessage({ ir: url });
    return cs[0].focus();
  }));
});
