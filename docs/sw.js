// Service worker: permite instalar la app y abrirla sin red (solo la interfaz).
// Los datos SIEMPRE van al servidor (no se cachean peticiones a Apps Script ni a Google).
// Subir VERSION en cada despliegue para forzar la actualización.
const VERSION = 'inv-v21';
const SHELL = [
  './', 'index.html', 'config.js', 'manifest.json', 'css/app.css',
  'js/app.js', 'js/api.js', 'js/auth.js', 'js/poll.js', 'js/ui.js',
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
