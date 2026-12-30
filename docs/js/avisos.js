// Notificaciones del teléfono (Web Push): activar, probar y mantenerlas ligadas a la sesión actual.
import { call, callPublico } from './api.js';
import { esc, toast, conBoton } from './ui.js';

const CLAVE = 'inv_avisos'; // '1' = la persona las activó en este equipo
const quiere = () => { try { return localStorage.getItem(CLAVE) === '1'; } catch { return false; } };
const guardar = v => { try { v ? localStorage.setItem(CLAVE, '1') : localStorage.removeItem(CLAVE); } catch { /* sin almacenamiento */ } };

const esIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const instalada = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const soporta = 'Notification' in window && 'serviceWorker' in navigator && 'PushManager' in window;

const registro = () => Promise.race([
  navigator.serviceWorker.ready,
  new Promise((_, no) => setTimeout(() => no(new Error('La app no terminó de instalarse. Recargue la página e intente de nuevo.')), 10000))
]);
const aBytes = b64 => Uint8Array.from(atob(b64.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const iguales = (a, b) => !!a && a.byteLength === b.byteLength && new Uint8Array(a).every((x, i) => x === b[i]);

async function suscribir(nueva = false) {
  const reg = await registro();
  const clave = aBytes((await call('avisos.clave')).clave);
  let sub = await reg.pushManager.getSubscription();
  if (sub && (nueva || !iguales(sub.options.applicationServerKey, clave))) { await sub.unsubscribe(); sub = null; }
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: clave });
  await call('avisos.activar', { endpoint: sub.endpoint });
  return sub.endpoint;
}
/** Manda la prueba. Google a veces rechaza una suscripción recién creada: se crea otra y se reintenta. */
async function probarEnvio() {
  for (let intento = 0; ; intento++) {
    const endpoint = await suscribir(intento > 0);
    try { return await call('avisos.probar', { endpoint }); } catch (e) {
      if (e.code !== 'PUSH' || intento >= 3) throw e;
      await new Promise(r => setTimeout(r, 1000 * (intento + 1)));
    }
  }
}
async function endpointActual() {
  if (!soporta) return null;
  const reg = await navigator.serviceWorker.getRegistration();
  return (await reg?.pushManager.getSubscription())?.endpoint || null;
}

/** Al entrar (o cambiar de vista en el demo): este equipo pasa a recibir los avisos de la sesión actual. */
export async function sincronizarAvisos() {
  if (!soporta || !quiere() || Notification.permission !== 'granted') return;
  try { await suscribir(); } catch (e) { console.warn('Avisos:', e.message); }
}
/** Al salir: este equipo deja de recibir (se reactivan solas al volver a entrar). */
export async function pausarAvisos() {
  try { const endpoint = await endpointActual(); if (endpoint) await callPublico('avisos.quitar', { endpoint }); } catch { /* sin conexión */ }
}

/** Pinta en `cont` el estado de las notificaciones de este equipo. */
export function tarjetaAvisos(cont) {
  const caja = html => `<div class="card" style="padding:.8rem 1rem;margin-bottom:1rem">${html}</div>`;
  function pintar() {
    if (!cont.isConnected) return;
    if (esIOS && !instalada) {
      cont.innerHTML = caja(`<strong>🔔 Reciba los avisos en su iPhone</strong>
        <p class="muted" style="margin:.3rem 0 0">Toque <strong>Compartir</strong> → <strong>Agregar a inicio</strong>, abra la app desde ese ícono y active ahí las notificaciones.</p>`);
    } else if (!soporta) {
      cont.innerHTML = caja('<span class="muted">🔕 Este navegador no permite notificaciones. Use Chrome.</span>');
    } else if (Notification.permission === 'denied') {
      cont.innerHTML = caja(`<strong>🔕 Notificaciones bloqueadas</strong>
        <p class="muted" style="margin:.3rem 0 0">Toque el candado junto a la dirección (o los ajustes de la app) → Notificaciones → Permitir, y recargue la página.</p>`);
    } else if (quiere() && Notification.permission === 'granted') {
      cont.innerHTML = `<p class="muted" style="margin:0 0 1rem">🔔 Notificaciones activas en este equipo.
        <button class="btn-link" data-av="probar">Probar</button> <button class="btn-link" data-av="quitar">Desactivar</button></p>`;
    } else {
      cont.innerHTML = caja(`<div style="display:flex;justify-content:space-between;align-items:center;gap:.8rem;flex-wrap:wrap">
        <div><strong>🔔 Reciba los avisos en este equipo</strong><br><small class="muted">Saltan aunque la app esté cerrada.</small></div>
        <button class="btn btn-primary" data-av="activar">Activar notificaciones</button></div>`);
    }
  }
  const acciones = {
    async activar() {
      // El permiso se pide primero: el navegador exige que sea respuesta directa al toque
      if (await Notification.requestPermission() !== 'granted') { pintar(); return toast('Sin ese permiso no se pueden mostrar notificaciones.', 'warn', 6000); }
      await probarEnvio(); // solo queda "activa" si el servicio aceptó la prueba
      guardar(true);
      pintar();
      toast('Listo. Debe llegarle una notificación de prueba.', 'ok', 6000);
    },
    async probar() {
      await probarEnvio();
      toast('Enviada. Debe saltar en unos segundos.', 'ok', 6000);
    },
    async quitar() {
      await pausarAvisos();
      const reg = await navigator.serviceWorker.getRegistration();
      await (await reg?.pushManager.getSubscription())?.unsubscribe();
      guardar(false);
      pintar();
      toast('Este equipo ya no recibirá notificaciones.', 'ok');
    }
  };
  cont.addEventListener('click', e => {
    const b = e.target.closest('[data-av]');
    if (b) conBoton(b, async () => { try { await acciones[b.dataset.av](); } catch (err) { toast(err.message || 'No se pudieron activar.', 'err', 8000); } });
  });
  pintar();
}
